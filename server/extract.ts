import mammoth from 'mammoth';
import type { ExtractedPage } from './rag.js';

export type ExtractionMethod = 'pdf-text' | 'docx' | 'txt' | 'gemini-ocr';

export interface ExtractionOutput {
  pages: ExtractedPage[];
  extractionMethod: ExtractionMethod;
  pageCount: number;
  notes?: string;
}

function splitTextIntoReadablePages(fullText: string, maxCharsPerPage = 3200): ExtractedPage[] {
  const cleaned = fullText.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  // Respect explicit form-feed page breaks if present
  if (cleaned.includes('\f')) {
    return cleaned
      .split('\f')
      .map((text, i) => ({ pageNumber: i + 1, text: text.trim() }))
      .filter((p) => p.text.length > 0);
  }

  const paragraphs = cleaned
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const pages: ExtractedPage[] = [];
  let buffer = '';

  for (const para of paragraphs) {
    if (buffer.length > 0 && buffer.length + para.length + 2 > maxCharsPerPage) {
      pages.push({ pageNumber: pages.length + 1, text: buffer.trim() });
      buffer = para;
    } else {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }
  if (buffer.trim()) {
    pages.push({ pageNumber: pages.length + 1, text: buffer.trim() });
  }
  return pages;
}

export async function extractPdfTextPages(buffer: Buffer): Promise<ExtractedPage[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(buffer);
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true,
  });
  const pdfDoc = await loadingTask.promise;
  const pages: ExtractedPage[] = [];

  for (let i = 1; i <= Math.min(pdfDoc.numPages, 60); i++) {
    const page = await pdfDoc.getPage(i);
    const textContent = await page.getTextContent();
    let lastY: number | null = null;
    let lines: string[] = [];
    let currentLine = '';

    for (const item of textContent.items) {
      if (!('str' in item)) continue;
      const y = Array.isArray(item.transform) ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        // Larger vertical gap => paragraph break
        if (Math.abs(y - lastY) > 16) lines.push('');
        currentLine = item.str;
      } else {
        currentLine += (currentLine && item.str && !currentLine.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
      }
      if (y !== null) lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());

    const pageText = lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

    pages.push({ pageNumber: i, text: pageText });
  }
  await loadingTask.destroy();
  return pages;
}

export async function extractDocxPages(buffer: Buffer): Promise<ExtractionOutput> {
  const result = await mammoth.extractRawText({ buffer });
  const pages = splitTextIntoReadablePages(result.value, 3200);
  return {
    pages,
    extractionMethod: 'docx',
    pageCount: pages.length,
    notes: 'DOCX does not contain fixed print pagination; sections are grouped into logical reading pages.',
  };
}

export function extractTxtPages(buffer: Buffer): ExtractionOutput {
  const text = buffer.toString('utf-8');
  const pages = splitTextIntoReadablePages(text, 3200);
  return {
    pages,
    extractionMethod: 'txt',
    pageCount: pages.length,
    notes: 'Plain text documents do not contain native page numbers; text is grouped into logical reading pages.',
  };
}
