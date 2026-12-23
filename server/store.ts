import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export interface StoredUser {
  uid: string;
  fullName: string;
  mobileNumber: string; // normalized +91XXXXXXXXXX
  email: string;
  preferredLanguage: 'en' | 'te' | 'hi';
  pinSalt: string;
  pinHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredPage {
  pageNumber: number;
  text: string;
}

export interface StoredAgreement {
  id: string;
  ownerId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  pageCount: number;
  extractionMethod: 'pdf-text' | 'docx' | 'txt' | 'gemini-ocr';
  verificationStatus: 'GREEN' | 'YELLOW' | 'RED' | 'PENDING';
  analysisStatus: 'NOT_STARTED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  documentType?: string;
  agreementTitle?: string;
  expiryDate?: string;
  verificationSummary?: string;
  verificationDetails?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface StoredAnalysis {
  ownerId: string;
  agreementId: string;
  overview: string;
  parties: unknown[];
  importantDates: unknown[];
  sections: Record<string, unknown>;
  clauses: unknown[];
  blindSpots: unknown[];
  negotiationQuestions: unknown[];
  limitations: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredConversation {
  id: string;
  ownerId: string;
  agreementId: string;
  agreementTitle: string;
  title: string;
  messageCount: number;
  lastPreview: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredChatMessage {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: unknown[];
  noEvidenceFound?: boolean;
  createdAt: string;
}

export interface StoredDeadline {
  id: string;
  ownerId: string;
  agreementId: string;
  agreementTitle: string;
  title: string;
  date: string;
  category: 'start' | 'end' | 'renewal' | 'payment' | 'notice' | 'custom';
  description: string;
  sourceRef: string;
  reminderEnabled: boolean;
  reminderDaysBefore: number;
  reminderNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredFeedback {
  id: string;
  ownerId: string;
  userName: string;
  userEmail?: string;
  agreementId?: string;
  agreementTitle?: string;
  context: 'analysis' | 'chat' | 'eli15' | 'simulator' | 'negotiation' | 'general';
  rating: number;
  helpful: boolean;
  reportedIncorrect: boolean;
  comment: string;
  status: 'new' | 'reviewed' | 'resolved';
  createdAt: string;
}

interface StoreShape {
  users: Record<string, StoredUser>;
  agreements: Record<string, StoredAgreement>;
  pages: Record<string, StoredPage[]>;
  analyses: Record<string, StoredAnalysis>;
  conversations: Record<string, StoredConversation>;
  messages: Record<string, StoredChatMessage[]>;
  deadlines: Record<string, StoredDeadline>;
  feedback: Record<string, StoredFeedback>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'legalease-store.json');

function emptyStore(): StoreShape {
  return {
    users: {},
    agreements: {},
    pages: {},
    analyses: {},
    conversations: {},
    messages: {},
    deadlines: {},
    feedback: {},
  };
}

let memoryStore: StoreShape | null = null;

function loadStore(): StoreShape {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8')) as Partial<StoreShape>;
      memoryStore = {
        users: raw.users ?? {},
        agreements: raw.agreements ?? {},
        pages: raw.pages ?? {},
        analyses: raw.analyses ?? {},
        conversations: raw.conversations ?? {},
        messages: raw.messages ?? {},
        deadlines: raw.deadlines ?? {},
        feedback: raw.feedback ?? {},
      };
      return memoryStore;
    }
  } catch (err) {
    console.warn('[Store] Failed reading store file, starting fresh:', err);
  }
  memoryStore = emptyStore();
  return memoryStore;
}

export function getStore(): StoreShape {
  return loadStore();
}

export function saveStore(): void {
  const store = loadStore();
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${STORE_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmpFile, STORE_FILE);
  } catch (err) {
    console.error('[Store] Failed persisting store:', err);
  }
}

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}`;
}

export function normalizeMobile(input: string): string | null {
  const compact = String(input || '').replace(/[\s\-()]/g, '');
  if (/^[6-9]\d{9}$/.test(compact)) return `+91${compact}`;
  if (/^91[6-9]\d{9}$/.test(compact)) return `+${compact}`;
  if (/^\+91[6-9]\d{9}$/.test(compact)) return compact;
  return null;
}

export function isAdminMobile(mobileNumber: string): boolean {
  const configured = process.env.ADMIN_MOBILE ? normalizeMobile(process.env.ADMIN_MOBILE) : null;
  if (!configured) return false;
  return mobileNumber === configured;
}

export function toPublicUser(user: StoredUser) {
  return {
    uid: user.uid,
    fullName: user.fullName,
    mobileNumber: user.mobileNumber,
    email: user.email || '',
    preferredLanguage: user.preferredLanguage,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
