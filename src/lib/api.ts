import { getSessionToken } from './session';
import type {
  AgreementAnalysis,
  CitationItem,
  Eli15Result,
  ExtractedPage,
  LanguageCode,
  LegalDictionaryEntry,
  NegotiationQuestionItem,
  SimulationResult,
  UserProfile,
  VerificationDetails,
} from './types';

function getAuthHeader(): Record<string, string> {
  const token = getSessionToken();
  if (!token) {
    throw new Error('Please sign in with your mobile number to continue.');
  }
  return { Authorization: `Bearer ${token}` };
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  authenticated = true,
): Promise<T> {
  const headers: Record<string, string> = {
    ...(authenticated ? getAuthHeader() : {}),
    ...((options.headers as Record<string, string>) || {}),
  };
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (data as { error?: string })?.error || `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function fetchHealth() {
  return apiRequest<{
    ok: boolean;
    geminiConfigured: boolean;
    smsOtpConfigured: boolean;
    emailReminderDeliveryConfigured: boolean;
  }>('/api/health', {}, false);
}

// ── AUTH API ─────────────────────────────────────────────────

export async function registerWithMobile(payload: {
  fullName: string;
  mobileNumber: string;
  pin: string;
  email?: string;
  preferredLanguage: LanguageCode;
}) {
  return apiRequest<{ token: string; user: UserProfile; isAdmin: boolean }>(
    '/api/auth/register',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    false,
  );
}

export async function loginWithMobile(payload: { mobileNumber: string; pin: string }) {
  return apiRequest<{ token: string; user: UserProfile; isAdmin: boolean }>(
    '/api/auth/login',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    false,
  );
}

export async function updateUserProfileApi(payload: {
  fullName: string;
  mobileNumber: string;
  email?: string;
  preferredLanguage: LanguageCode;
}) {
  return apiRequest<{ user: UserProfile; isAdmin: boolean }>('/api/auth/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

// ── DOCUMENT AI API ──────────────────────────────────────────

export async function extractUploadedDocument(file: File) {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<{
    fileName: string;
    fileType: string;
    fileSize: number;
    pageCount: number;
    extractionMethod: 'pdf-text' | 'docx' | 'txt' | 'gemini-ocr';
    notes: string | null;
    pages: ExtractedPage[];
  }>('/api/documents/extract', {
    method: 'POST',
    body: formData,
  });
}

export async function verifyDocumentWithAI(fileName: string, pages: ExtractedPage[]) {
  return apiRequest<VerificationDetails>('/api/documents/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, pages }),
  });
}

export async function analyzeDocumentWithAI(
  fileName: string,
  extractionMethod: string,
  pages: ExtractedPage[],
) {
  return apiRequest<Omit<AgreementAnalysis, 'ownerId' | 'agreementId'>>('/api/documents/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName, extractionMethod, pages }),
  });
}

export async function fetchEli15(
  clauseText: string,
  language: LanguageCode,
  clauseTitle?: string,
) {
  return apiRequest<Eli15Result>('/api/documents/eli15', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clauseText, language, clauseTitle }),
  });
}

export async function runWhatIfWithAI(scenario: string, pages: ExtractedPage[]) {
  return apiRequest<SimulationResult>('/api/documents/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scenario, pages }),
  });
}

export async function fetchNegotiationQuestions(pages: ExtractedPage[], focusArea?: string) {
  return apiRequest<{
    questions: NegotiationQuestionItem[];
    clarificationPoints: string[];
  }>('/api/documents/negotiate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pages, focusArea }),
  });
}

export async function askAgreementChat(
  question: string,
  pages: ExtractedPage[],
  history: { role: 'user' | 'assistant'; content: string }[],
) {
  return apiRequest<{
    answer: string;
    noEvidenceFound: boolean;
    citations: CitationItem[];
  }>('/api/documents/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, pages, history }),
  });
}

export async function lookupTermWithAI(term: string) {
  return apiRequest<LegalDictionaryEntry>('/api/dictionary/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ term }),
  });
}
