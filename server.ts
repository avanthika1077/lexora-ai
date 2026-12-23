import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { z } from 'zod';
import { requireAuth, type AuthenticatedRequest } from './server/auth.js';
import {
  extractDocxPages,
  extractPdfTextPages,
  extractTxtPages,
  type ExtractionMethod,
} from './server/extract.js';
import {
  analyzeLegalDocument,
  answerAgreementQuestion,
  explainLikeIm15,
  generateNegotiationQuestions,
  lookupLegalTerm,
  runGeminiOcr,
  runWhatIfSimulator,
  verifyLegalDocument,
} from './server/gemini.js';
import { retrieveRelevantChunks, type ExtractedPage } from './server/rag.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '10mb' }));

// Ensure Firebase Auth popups retain window.opener communication across deployed origins
app.use((_req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

// Allowed file upload configuration (memory storage — original documents are never retained on server disk)
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.jpg', '.jpeg', '.png']);
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'image/jpeg',
  'image/png',
  'application/octet-stream', // fallback when browser omits mime for valid extension
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
      cb(new Error('Unsupported file type. Upload PDF, DOCX, TXT, JPG, or PNG files only.'));
      return;
    }
    cb(null, true);
  },
});

const PageSchema = z.object({
  pageNumber: z.number().int().min(1).max(500),
  text: z.string().max(150000),
});

const PagesArraySchema = z.array(PageSchema).min(1).max(200);

function handleApiError(res: express.Response, err: unknown, fallback: string) {
  const errorObj = err as { statusCode?: number; status?: number; message?: string };
  const rawMsg = errorObj?.message || fallback;
  let statusCode = errorObj?.statusCode || errorObj?.status || 500;
  let message = rawMsg;

  if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(rawMsg)) {
    statusCode = 502;
    message = 'Gemini API rejected the configured key. Please verify GEMINI_API_KEY in Settings > Secrets.';
  } else if (/RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
    statusCode = 429;
    message = 'Gemini API quota or rate limit reached. Please wait briefly and try again.';
  } else if (/SyntaxError|JSON/i.test(rawMsg) && statusCode === 500) {
    statusCode = 502;
    message = `${fallback}. The AI response could not be parsed cleanly—please retry.`;
  }

  console.error(`[API Error] ${fallback}:`, rawMsg);
  res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({ error: message });
}

// Health check (exposes configuration flags only, never secret values)
app.get('/api/health', (_req, res) => {
  const key = process.env.GEMINI_API_KEY;
  res.json({
    ok: true,
    geminiConfigured: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
    smsOtpConfigured: false,
    emailReminderDeliveryConfigured: false,
  });
});

// 1. Document Extraction (+ automatic Gemini Multimodal OCR for scanned PDFs / images)
app.post('/api/documents/extract', requireAuth, (req: AuthenticatedRequest, res) => {
  upload.single('file')(req, res, async (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: uploadErr.message || 'File upload failed.' });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file received. Please select a document to upload.' });
      return;
    }

    try {
      const ext = path.extname(file.originalname || '').toLowerCase();
      let pages: ExtractedPage[] = [];
      let extractionMethod: ExtractionMethod = 'txt';
      let notes: string | undefined;

      if (ext === '.txt') {
        const result = extractTxtPages(file.buffer);
        pages = result.pages;
        extractionMethod = result.extractionMethod;
        notes = result.notes;
      } else if (ext === '.docx') {
        const result = await extractDocxPages(file.buffer);
        pages = result.pages;
        extractionMethod = result.extractionMethod;
        notes = result.notes;
      } else if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
        const mimeType = ext === '.png' ? 'image/png' : 'image/jpeg';
        pages = await runGeminiOcr(file.buffer.toString('base64'), mimeType);
        extractionMethod = 'gemini-ocr';
        notes = 'Text extracted from image using Gemini multimodal OCR. Please double-check fine print or stamps.';
      } else if (ext === '.pdf') {
        let textPages: ExtractedPage[] = [];
        try {
          textPages = await extractPdfTextPages(file.buffer);
        } catch (pdfErr) {
          console.warn('pdfjs text extraction failed, falling back to Gemini OCR:', pdfErr);
        }
        const totalChars = textPages.reduce((sum, p) => sum + p.text.trim().length, 0);
        const avgChars = textPages.length > 0 ? totalChars / textPages.length : 0;

        if (totalChars >= 60 && avgChars >= 45) {
          pages = textPages.filter((p) => p.text.trim().length > 0);
          extractionMethod = 'pdf-text';
        } else {
          // Scanned PDF fallback: Gemini multimodal OCR
          pages = await runGeminiOcr(file.buffer.toString('base64'), 'application/pdf');
          extractionMethod = 'gemini-ocr';
          notes = 'This PDF appeared to be scanned or image-based, so text was extracted using Gemini OCR.';
        }
      }

      if (!pages || pages.length === 0) {
        res.status(422).json({
          error:
            'No readable text could be extracted from this file. Please upload a clearer scan, PDF, DOCX, or TXT file.',
        });
        return;
      }

      res.json({
        fileName: path.basename(file.originalname).slice(0, 260),
        fileType: file.mimetype || ext.replace('.', ''),
        fileSize: file.size,
        pageCount: pages.length,
        extractionMethod,
        notes: notes || null,
        pages,
      });
    } catch (err) {
      handleApiError(res, err, 'Failed to extract document text');
    }
  });
});

// 2. AI Document Verification
app.post('/api/documents/verify', requireAuth, async (req, res) => {
  const schema = z.object({
    fileName: z.string().min(1).max(260),
    pages: PagesArraySchema,
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid verification payload.' });
    return;
  }
  try {
    const result = await verifyLegalDocument(parsed.data.fileName, parsed.data.pages);
    res.json(result);
  } catch (err) {
    handleApiError(res, err, 'Document verification failed');
  }
});

// 3. Full Legal Document Analysis
app.post('/api/documents/analyze', requireAuth, async (req, res) => {
  const schema = z.object({
    fileName: z.string().min(1).max(260),
    extractionMethod: z.string().min(1).max(40),
    pages: PagesArraySchema,
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid analysis payload.' });
    return;
  }
  try {
    const result = await analyzeLegalDocument(
      parsed.data.fileName,
      parsed.data.pages,
      parsed.data.extractionMethod,
    );
    res.json(result);
  } catch (err) {
    handleApiError(res, err, 'Legal document analysis failed');
  }
});

// 4. Explain Like I'm 15 (English / Telugu / Hindi)
app.post('/api/documents/eli15', requireAuth, async (req, res) => {
  const schema = z.object({
    clauseText: z.string().min(5).max(8000),
    clauseTitle: z.string().max(240).optional(),
    language: z.enum(['en', 'te', 'hi']).default('en'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid clause text to simplify.' });
    return;
  }
  try {
    const result = await explainLikeIm15(
      parsed.data.clauseText,
      parsed.data.language,
      parsed.data.clauseTitle,
    );
    res.json(result);
  } catch (err) {
    handleApiError(res, err, 'Explain Like I’m 15 failed');
  }
});

// 5. What If Simulator (RAG + Gemini)
app.post('/api/documents/simulate', requireAuth, async (req, res) => {
  const schema = z.object({
    scenario: z.string().min(5).max(1500),
    pages: PagesArraySchema,
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please describe your hypothetical situation (at least 5 characters).' });
    return;
  }
  try {
    const relevantChunks = retrieveRelevantChunks(parsed.data.pages, parsed.data.scenario, 8);
    const result = await runWhatIfSimulator(
      parsed.data.scenario,
      relevantChunks,
      parsed.data.pages,
    );
    res.json(result);
  } catch (err) {
    handleApiError(res, err, 'What If simulation failed');
  }
});

// 6. Negotiation Assistant
app.post('/api/documents/negotiate', requireAuth, async (req, res) => {
  const schema = z.object({
    focusArea: z.string().max(300).optional(),
    pages: PagesArraySchema,
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid negotiation request.' });
    return;
  }
  try {
    const result = await generateNegotiationQuestions(parsed.data.pages, parsed.data.focusArea);
    res.json(result);
  } catch (err) {
    handleApiError(res, err, 'Negotiation assistant failed');
  }
});

// 7. Ask My Agreement RAG Chat
app.post('/api/documents/chat', requireAuth, async (req, res) => {
  const schema = z.object({
    question: z.string().min(2).max(2000),
    pages: PagesArraySchema,
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          content: z.string().max(8000),
        }),
      )
      .max(20)
      .default([]),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid question.' });
    return;
  }
  try {
    const relevantChunks = retrieveRelevantChunks(parsed.data.pages, parsed.data.question, 8);
    const result = await answerAgreementQuestion(
      parsed.data.question,
      relevantChunks,
      parsed.data.history,
      parsed.data.pages,
    );
    res.json(result);
  } catch (err) {
    handleApiError(res, err, 'Ask My Agreement request failed');
  }
});

// 8. Legal Term Dictionary Lookup (English / Telugu / Hindi)
app.post('/api/dictionary/lookup', requireAuth, async (req, res) => {
  const schema = z.object({
    term: z.string().min(2).max(160),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a legal term to look up.' });
    return;
  }
  try {
    const result = await lookupLegalTerm(parsed.data.term.trim());
    res.json(result);
  } catch (err) {
    handleApiError(res, err, 'Dictionary lookup failed');
  }
});

// Unknown API routes return JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LegalEase AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
