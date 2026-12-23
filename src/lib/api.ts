import { auth } from './firebase';
import type {
  AgreementAnalysis,
  CitationItem,
  Eli15Result,
  ExtractedPage,
  LanguageCode,
  LegalDictionaryEntry,
  NegotiationQuestionItem,
  SimulationResult,
  VerificationDetails,
} from './types';

async function getAuthHeader(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to continue.');
  }
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

async function parseResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (data as { error?: string })?.error || `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function fetchHealth() {
  const res = await fetch('/api/health');
  return parseResponse<{
    ok: boolean;
    geminiConfigured: boolean;
    smsOtpConfigured: boolean;
    emailReminderDeliveryConfigured: boolean;
  }>(res);
}

export async function extractUploadedDocument(file: File) {
  const headers = await getAuthHeader();
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch('/api/documents/extract', {
    method: 'POST',
    headers,
    body: formData,
  });
  return parseResponse<{
    fileName: string;
    fileType: string;
    fileSize: number;
    pageCount: number;
    extractionMethod: 'pdf-text' | 'docx' | 'txt' | 'gemini-ocr';
    notes: string | null;
    pages: ExtractedPage[];
  }>(res);
}

export async function verifyDocumentWithAI(fileName: string, pages: ExtractedPage[]) {
  const headers = await getAuthHeader();
  const res = await fetch('/api/documents/verify', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, pages }),
  });
  return parseResponse<VerificationDetails>(res);
}

export async function analyzeDocumentWithAI(
  fileName: string,
  extractionMethod: string,
  pages: ExtractedPage[],
) {
  const headers = await getAuthHeader();
  const res = await fetch('/api/documents/analyze', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, extractionMethod, pages }),
  });
  return parseResponse<Omit<AgreementAnalysis, 'ownerId' | 'agreementId'>>(res);
}

export async function fetchEli15(
  clauseText: string,
  language: LanguageCode,
  clauseTitle?: string,
) {
  const headers = await getAuthHeader();
  const res = await fetch('/api/documents/eli15', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ clauseText, language, clauseTitle }),
  });
  return parseResponse<Eli15Result>(res);
}

export async function runWhatIfWithAI(scenario: string, pages: ExtractedPage[]) {
  const headers = await getAuthHeader();
  const res = await fetch('/api/documents/simulate', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario, pages }),
  });
  return parseResponse<SimulationResult>(res);
}

export async function fetchNegotiationQuestions(pages: ExtractedPage[], focusArea?: string) {
  const headers = await getAuthHeader();
  const res = await fetch('/api/documents/negotiate', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ pages, focusArea }),
  });
  return parseResponse<{
    questions: NegotiationQuestionItem[];
    clarificationPoints: string[];
  }>(res);
}

export async function askAgreementChat(
  question: string,
  pages: ExtractedPage[],
  history: { role: 'user' | 'assistant'; content: string }[],
) {
  const headers = await getAuthHeader();
  const res = await fetch('/api/documents/chat', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, pages, history }),
  });
  return parseResponse<{
    answer: string;
    noEvidenceFound: boolean;
    citations: CitationItem[];
  }>(res);
}

export async function lookupTermWithAI(term: string) {
  const headers = await getAuthHeader();
  const res = await fetch('/api/dictionary/lookup', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ term }),
  });
  return parseResponse<LegalDictionaryEntry>(res);
}
