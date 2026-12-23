import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import { z } from 'zod';
import {
  hashPin,
  requireAuth,
  signSessionToken,
  verifyPin,
  type AuthenticatedRequest,
} from './server/auth.js';
import {
  getStore,
  isAdminMobile,
  makeId,
  normalizeMobile,
  saveStore,
  toPublicUser,
} from './server/store.js';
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

// Simple in-memory login attempt throttle to deter PIN guessing
const loginAttempts = new Map<string, { count: number; lockedUntil: number }>();

function checkLoginThrottle(key: string): string | null {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) return null;
  if (entry.lockedUntil > now) {
    const secs = Math.ceil((entry.lockedUntil - now) / 1000);
    return `Too many failed attempts. Please wait ${secs}s before trying again.`;
  }
  if (entry.lockedUntil && entry.lockedUntil <= now) {
    loginAttempts.delete(key);
  }
  return null;
}

function recordLoginFailure(key: string) {
  const entry = loginAttempts.get(key) || { count: 0, lockedUntil: 0 };
  entry.count += 1;
  if (entry.count >= 5) {
    entry.lockedUntil = Date.now() + 60 * 1000;
    entry.count = 0;
  }
  loginAttempts.set(key, entry);
}

// Allowed file upload configuration (memory storage — original documents are never retained on server disk)
const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt', '.jpg', '.jpeg', '.png']);
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'image/jpeg',
  'image/png',
  'application/octet-stream',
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

// ── HEALTH ────────────────────────────────────────────────────

app.get('/api/health', (_req, res) => {
  const key = process.env.GEMINI_API_KEY;
  res.json({
    ok: true,
    geminiConfigured: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
    smsOtpConfigured: false,
    emailReminderDeliveryConfigured: false,
  });
});

// ── AUTHENTICATION (PHONE NUMBER + PERSONAL PIN) ─────────────

app.post('/api/auth/register', (req, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    mobileNumber: z.string().trim().min(10).max(20),
    pin: z.string().min(4).max(32),
    email: z.string().trim().max(200).optional().default(''),
    preferredLanguage: z.enum(['en', 'te', 'hi']).default('en'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Please fill all required fields accurately (Full Name, valid Indian mobile number, and PIN of at least 4 characters).',
    });
    return;
  }

  if (!/^[a-zA-Z\u0900-\u097F\u0C00-\u0C7F .'-]+$/.test(parsed.data.fullName)) {
    res.status(400).json({
      error: 'Name should contain letters, spaces, dots, hyphens, or apostrophes only.',
    });
    return;
  }

  const normalized = normalizeMobile(parsed.data.mobileNumber);
  if (!normalized) {
    res.status(400).json({
      error: 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
    });
    return;
  }

  if (parsed.data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parsed.data.email)) {
    res.status(400).json({ error: 'Please enter a valid email address or leave it blank.' });
    return;
  }

  const store = getStore();
  const existing = Object.values(store.users).find((u) => u.mobileNumber === normalized);
  if (existing) {
    res.status(409).json({
      error: 'An account with this mobile number already exists. Please switch to Login.',
    });
    return;
  }

  const now = new Date().toISOString();
  const uid = makeId('usr');
  const { salt, hash } = hashPin(parsed.data.pin);
  const newUser = {
    uid,
    fullName: parsed.data.fullName,
    mobileNumber: normalized,
    email: parsed.data.email || '',
    preferredLanguage: parsed.data.preferredLanguage,
    pinSalt: salt,
    pinHash: hash,
    createdAt: now,
    updatedAt: now,
  };

  store.users[uid] = newUser;
  saveStore();

  const token = signSessionToken(newUser);
  res.status(201).json({
    token,
    user: toPublicUser(newUser),
    isAdmin: isAdminMobile(newUser.mobileNumber),
  });
});

app.post('/api/auth/login', (req, res) => {
  const schema = z.object({
    mobileNumber: z.string().trim().min(10).max(20),
    pin: z.string().min(4).max(32),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your valid Indian mobile number and personal PIN.' });
    return;
  }

  const normalized = normalizeMobile(parsed.data.mobileNumber);
  if (!normalized) {
    res.status(400).json({
      error: 'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
    });
    return;
  }

  const throttleKey = `${req.ip || 'ip'}:${normalized}`;
  const throttled = checkLoginThrottle(throttleKey);
  if (throttled) {
    res.status(429).json({ error: throttled });
    return;
  }

  const store = getStore();
  const user = Object.values(store.users).find((u) => u.mobileNumber === normalized);
  if (!user || !verifyPin(parsed.data.pin, user.pinSalt, user.pinHash)) {
    recordLoginFailure(throttleKey);
    res.status(401).json({
      error: 'Incorrect mobile number or PIN. New here? Switch to Create Account.',
    });
    return;
  }

  loginAttempts.delete(throttleKey);
  const token = signSessionToken(user);
  res.json({
    token,
    user: toPublicUser(user),
    isAdmin: isAdminMobile(user.mobileNumber),
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const user = store.users[req.authUser!.uid];
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  res.json({
    user: toPublicUser(user),
    isAdmin: isAdminMobile(user.mobileNumber),
  });
});

app.put('/api/auth/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    fullName: z.string().trim().min(2).max(120),
    mobileNumber: z.string().trim().min(10).max(20),
    email: z.string().trim().max(200).optional().default(''),
    preferredLanguage: z.enum(['en', 'te', 'hi']).default('en'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile details.' });
    return;
  }
  const normalized = normalizeMobile(parsed.data.mobileNumber);
  if (!normalized) {
    res.status(400).json({ error: 'Invalid Indian mobile number format.' });
    return;
  }
  if (parsed.data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parsed.data.email)) {
    res.status(400).json({ error: 'Invalid email address format.' });
    return;
  }

  const store = getStore();
  const uid = req.authUser!.uid;
  const user = store.users[uid];
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }

  const conflict = Object.values(store.users).find(
    (u) => u.uid !== uid && u.mobileNumber === normalized,
  );
  if (conflict) {
    res.status(409).json({ error: 'That mobile number is already used by another account.' });
    return;
  }

  user.fullName = parsed.data.fullName;
  user.mobileNumber = normalized;
  user.email = parsed.data.email || '';
  user.preferredLanguage = parsed.data.preferredLanguage;
  user.updatedAt = new Date().toISOString();
  saveStore();

  res.json({ user: toPublicUser(user), isAdmin: isAdminMobile(user.mobileNumber) });
});

// ── AGREEMENTS CRUD ──────────────────────────────────────────

app.get('/api/agreements', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const store = getStore();
  const items = Object.values(store.agreements)
    .filter((a) => a.ownerId === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ agreements: items });
});

app.post('/api/agreements', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    fileName: z.string().min(1).max(260),
    fileType: z.string().min(1).max(80),
    fileSize: z.number().min(0).max(20000000),
    pageCount: z.number().int().min(0).max(500),
    extractionMethod: z.enum(['pdf-text', 'docx', 'txt', 'gemini-ocr']),
    pages: PagesArraySchema,
    verification: z.record(z.string(), z.unknown()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid agreement payload.' });
    return;
  }
  const uid = req.authUser!.uid;
  const id = makeId('agr');
  const now = new Date().toISOString();
  const v = parsed.data.verification as
    | {
        status?: 'GREEN' | 'YELLOW' | 'RED';
        documentType?: string;
        agreementTitle?: string;
        reason?: string;
      }
    | undefined;

  const store = getStore();
  const agreement = {
    id,
    ownerId: uid,
    fileName: parsed.data.fileName,
    fileType: parsed.data.fileType,
    fileSize: parsed.data.fileSize,
    pageCount: parsed.data.pageCount,
    extractionMethod: parsed.data.extractionMethod,
    verificationStatus: v?.status || ('PENDING' as const),
    analysisStatus: 'NOT_STARTED' as const,
    documentType: v?.documentType ? String(v.documentType).slice(0, 160) : undefined,
    agreementTitle: v?.agreementTitle ? String(v.agreementTitle).slice(0, 260) : undefined,
    verificationSummary: v?.reason ? String(v.reason).slice(0, 2000) : undefined,
    verificationDetails: parsed.data.verification,
    createdAt: now,
    updatedAt: now,
  };
  store.agreements[id] = agreement;
  store.pages[id] = parsed.data.pages;
  saveStore();

  res.status(201).json({ id, agreement });
});

app.get('/api/agreements/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const agr = store.agreements[req.params.id];
  if (!agr || agr.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Agreement not found.' });
    return;
  }
  res.json({ agreement: agr });
});

app.patch('/api/agreements/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const agr = store.agreements[req.params.id];
  if (!agr || agr.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Agreement not found.' });
    return;
  }
  const schema = z.object({
    analysisStatus: z.enum(['NOT_STARTED', 'PROCESSING', 'COMPLETED', 'FAILED']).optional(),
    expiryDate: z.string().max(40).optional(),
    verificationStatus: z.enum(['GREEN', 'YELLOW', 'RED', 'PENDING']).optional(),
    documentType: z.string().max(160).optional(),
    agreementTitle: z.string().max(260).optional(),
    verificationSummary: z.string().max(2000).optional(),
    verificationDetails: z.record(z.string(), z.unknown()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid agreement update payload.' });
    return;
  }
  Object.assign(agr, parsed.data, { updatedAt: new Date().toISOString() });
  saveStore();
  res.json({ agreement: agr });
});

app.delete('/api/agreements/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const id = req.params.id;
  const agr = store.agreements[id];
  if (!agr || agr.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Agreement not found.' });
    return;
  }
  delete store.agreements[id];
  delete store.pages[id];
  delete store.analyses[id];
  for (const [dlId, dl] of Object.entries(store.deadlines)) {
    if (dl.ownerId === req.authUser!.uid && dl.agreementId === id) {
      delete store.deadlines[dlId];
    }
  }
  saveStore();
  res.json({ ok: true });
});

app.get('/api/agreements/:id/pages', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const agr = store.agreements[req.params.id];
  if (!agr || agr.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Agreement not found.' });
    return;
  }
  res.json({ pages: store.pages[req.params.id] || [] });
});

app.get('/api/agreements/:id/analysis', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const agr = store.agreements[req.params.id];
  if (!agr || agr.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Agreement not found.' });
    return;
  }
  res.json({ analysis: store.analyses[req.params.id] || null });
});

app.put('/api/agreements/:id/analysis', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const id = req.params.id;
  const agr = store.agreements[id];
  if (!agr || agr.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Agreement not found.' });
    return;
  }
  const now = new Date().toISOString();
  const existing = store.analyses[id];
  const body = req.body as Record<string, unknown>;
  store.analyses[id] = {
    ownerId: req.authUser!.uid,
    agreementId: id,
    overview: String(body.overview || '').slice(0, 8000),
    parties: Array.isArray(body.parties) ? body.parties.slice(0, 40) : [],
    importantDates: Array.isArray(body.importantDates) ? body.importantDates.slice(0, 60) : [],
    sections:
      body.sections && typeof body.sections === 'object'
        ? (body.sections as Record<string, unknown>)
        : {},
    clauses: Array.isArray(body.clauses) ? body.clauses.slice(0, 80) : [],
    blindSpots: Array.isArray(body.blindSpots) ? body.blindSpots.slice(0, 60) : [],
    negotiationQuestions: Array.isArray(body.negotiationQuestions)
      ? body.negotiationQuestions.slice(0, 60)
      : [],
    limitations: String(body.limitations || '').slice(0, 3000),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };
  saveStore();
  res.json({ analysis: store.analyses[id] });
});

// ── CONVERSATIONS & MESSAGES ─────────────────────────────────

app.get('/api/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const store = getStore();
  const items = Object.values(store.conversations)
    .filter((c) => c.ownerId === uid)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ conversations: items });
});

app.post('/api/conversations', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    agreementId: z.string().min(1).max(128),
    agreementTitle: z.string().min(1).max(260),
    title: z.string().max(180).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid conversation request.' });
    return;
  }
  const store = getStore();
  const agr = store.agreements[parsed.data.agreementId];
  if (!agr || agr.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Agreement not found.' });
    return;
  }
  const id = makeId('conv');
  const now = new Date().toISOString();
  const conv = {
    id,
    ownerId: req.authUser!.uid,
    agreementId: parsed.data.agreementId,
    agreementTitle: parsed.data.agreementTitle,
    title: parsed.data.title || `Questions about ${parsed.data.agreementTitle}`.slice(0, 180),
    messageCount: 0,
    lastPreview: 'Started new conversation',
    createdAt: now,
    updatedAt: now,
  };
  store.conversations[id] = conv;
  store.messages[id] = [];
  saveStore();
  res.status(201).json({ id, conversation: conv });
});

app.delete('/api/conversations/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const id = req.params.id;
  const conv = store.conversations[id];
  if (!conv || conv.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  delete store.conversations[id];
  delete store.messages[id];
  saveStore();
  res.json({ ok: true });
});

app.get('/api/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const conv = store.conversations[req.params.id];
  if (!conv || conv.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ messages: store.messages[req.params.id] || [] });
});

app.post('/api/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const id = req.params.id;
  const conv = store.conversations[id];
  if (!conv || conv.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  const schema = z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().min(1).max(20000),
    citations: z.array(z.unknown()).max(20).optional(),
    noEvidenceFound: z.boolean().optional(),
    titleUpdate: z.string().max(180).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid message payload.' });
    return;
  }
  const msgId = makeId('msg');
  const now = new Date().toISOString();
  const msg = {
    id: msgId,
    ownerId: req.authUser!.uid,
    role: parsed.data.role,
    content: parsed.data.content,
    ...(parsed.data.citations ? { citations: parsed.data.citations } : {}),
    ...(typeof parsed.data.noEvidenceFound === 'boolean'
      ? { noEvidenceFound: parsed.data.noEvidenceFound }
      : {}),
    createdAt: now,
  };
  if (!store.messages[id]) store.messages[id] = [];
  store.messages[id].push(msg);
  conv.messageCount = store.messages[id].length;
  conv.lastPreview = parsed.data.content.replace(/\s+/g, ' ').slice(0, 220);
  if (parsed.data.titleUpdate) conv.title = parsed.data.titleUpdate;
  conv.updatedAt = now;
  saveStore();
  res.status(201).json({ id: msgId, message: msg });
});

app.delete('/api/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const id = req.params.id;
  const conv = store.conversations[id];
  if (!conv || conv.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  store.messages[id] = [];
  conv.messageCount = 0;
  conv.lastPreview = 'Conversation cleared';
  conv.updatedAt = new Date().toISOString();
  saveStore();
  res.json({ ok: true });
});

// ── DEADLINES CRUD ───────────────────────────────────────────

app.get('/api/deadlines', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const store = getStore();
  const items = Object.values(store.deadlines).filter((d) => d.ownerId === uid);
  res.json({ deadlines: items });
});

app.post('/api/deadlines', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    agreementId: z.string().min(1).max(128),
    agreementTitle: z.string().min(1).max(260),
    title: z.string().min(1).max(200),
    date: z.string().min(4).max(40),
    category: z.enum(['start', 'end', 'renewal', 'payment', 'notice', 'custom']),
    description: z.string().max(1000).optional().default(''),
    sourceRef: z.string().max(300).optional().default(''),
    reminderEnabled: z.boolean().default(true),
    reminderDaysBefore: z.number().min(0).max(365).default(7),
    reminderNote: z.string().max(300).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid deadline details.' });
    return;
  }
  const store = getStore();
  const agr = store.agreements[parsed.data.agreementId];
  if (!agr || agr.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Linked agreement not found.' });
    return;
  }
  const id = makeId('dl');
  const now = new Date().toISOString();
  const dl = {
    id,
    ownerId: req.authUser!.uid,
    agreementId: parsed.data.agreementId,
    agreementTitle: parsed.data.agreementTitle,
    title: parsed.data.title,
    date: parsed.data.date,
    category: parsed.data.category,
    description: parsed.data.description,
    sourceRef: parsed.data.sourceRef,
    reminderEnabled: parsed.data.reminderEnabled,
    reminderDaysBefore: Math.round(parsed.data.reminderDaysBefore),
    reminderNote: parsed.data.reminderNote,
    createdAt: now,
    updatedAt: now,
  };
  store.deadlines[id] = dl;
  saveStore();
  res.status(201).json({ id, deadline: dl });
});

app.patch('/api/deadlines/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const dl = store.deadlines[req.params.id];
  if (!dl || dl.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Deadline not found.' });
    return;
  }
  const schema = z.object({
    title: z.string().min(1).max(200).optional(),
    date: z.string().min(4).max(40).optional(),
    category: z.enum(['start', 'end', 'renewal', 'payment', 'notice', 'custom']).optional(),
    description: z.string().max(1000).optional(),
    reminderEnabled: z.boolean().optional(),
    reminderDaysBefore: z.number().min(0).max(365).optional(),
    reminderNote: z.string().max(300).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid deadline update.' });
    return;
  }
  Object.assign(dl, parsed.data, { updatedAt: new Date().toISOString() });
  saveStore();
  res.json({ deadline: dl });
});

app.delete('/api/deadlines/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const dl = store.deadlines[req.params.id];
  if (!dl || dl.ownerId !== req.authUser!.uid) {
    res.status(404).json({ error: 'Deadline not found.' });
    return;
  }
  delete store.deadlines[req.params.id];
  saveStore();
  res.json({ ok: true });
});

// ── FEEDBACK ─────────────────────────────────────────────────

app.get('/api/feedback', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.authUser!.uid;
  const store = getStore();
  const items = Object.values(store.feedback)
    .filter((f) => f.ownerId === uid)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ feedback: items });
});

app.post('/api/feedback', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    userName: z.string().min(1).max(120),
    userEmail: z.string().max(200).optional(),
    agreementId: z.string().max(128).optional(),
    agreementTitle: z.string().max(260).optional(),
    context: z.enum(['analysis', 'chat', 'eli15', 'simulator', 'negotiation', 'general']),
    rating: z.number().min(1).max(5),
    helpful: z.boolean(),
    reportedIncorrect: z.boolean(),
    comment: z.string().max(2000).optional().default(''),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid feedback submission.' });
    return;
  }
  const id = makeId('fb');
  const now = new Date().toISOString();
  const store = getStore();
  const fb = {
    id,
    ownerId: req.authUser!.uid,
    userName: parsed.data.userName,
    userEmail: parsed.data.userEmail,
    agreementId: parsed.data.agreementId,
    agreementTitle: parsed.data.agreementTitle,
    context: parsed.data.context,
    rating: Math.round(parsed.data.rating),
    helpful: parsed.data.helpful,
    reportedIncorrect: parsed.data.reportedIncorrect,
    comment: parsed.data.comment,
    status: 'new' as const,
    createdAt: now,
  };
  store.feedback[id] = fb;
  saveStore();
  res.status(201).json({ id, feedback: fb });
});

app.delete('/api/feedback/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const store = getStore();
  const fb = store.feedback[req.params.id];
  if (!fb || (fb.ownerId !== req.authUser!.uid && !req.authUser!.isAdmin)) {
    res.status(404).json({ error: 'Feedback entry not found.' });
    return;
  }
  delete store.feedback[req.params.id];
  saveStore();
  res.json({ ok: true });
});

app.get('/api/admin/feedback', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!req.authUser!.isAdmin) {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  const store = getStore();
  const items = Object.values(store.feedback).sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );
  res.json({ feedback: items });
});

app.patch('/api/admin/feedback/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  if (!req.authUser!.isAdmin) {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  const store = getStore();
  const fb = store.feedback[req.params.id];
  if (!fb) {
    res.status(404).json({ error: 'Feedback entry not found.' });
    return;
  }
  const schema = z.object({ status: z.enum(['new', 'reviewed', 'resolved']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status value.' });
    return;
  }
  fb.status = parsed.data.status;
  saveStore();
  res.json({ feedback: fb });
});

// ── DOCUMENT EXTRACTION & GEMINI AI ROUTES ───────────────────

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
