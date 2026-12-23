export type AppRoute =
  | 'dashboard'
  | 'upload'
  | 'agreements'
  | 'analysis'
  | 'chat'
  | 'deadlines'
  | 'dictionary'
  | 'feedback'
  | 'profile';

export type LanguageCode = 'en' | 'te' | 'hi';

export interface UserProfile {
  uid: string;
  fullName: string;
  mobileNumber: string;
  email?: string;
  preferredLanguage: LanguageCode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface VerificationDetails {
  status: 'GREEN' | 'YELLOW' | 'RED';
  appearsToBeLegalDocument: boolean;
  documentType: string;
  agreementTitle: string;
  parties: string[];
  importantDates: string[];
  readableContentAvailable: boolean;
  missingOrIncompleteInfo: string[];
  insufficientEvidence: boolean;
  reason: string;
  disclaimer: string;
}

export interface AgreementRecord {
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
  verificationDetails?: VerificationDetails;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClauseItem {
  id: string;
  title: string;
  category: string;
  originalText: string;
  simpleExplanation: string;
  pageNumber: number | null;
  sectionReference: string;
  potentialConcerns: string;
  supportingReference: string;
  quoteVerified?: boolean;
}

export interface ImportantDateItem {
  title: string;
  date: string;
  category: 'start' | 'end' | 'renewal' | 'payment' | 'notice' | 'custom';
  description: string;
  sourceRef: string;
}

export interface BlindSpotItem {
  title: string;
  classification: 'genuinely_missing' | 'not_extractable' | 'worth_considering';
  explanation: string;
  whyItMatters: string;
  documentReference: string;
  suggestedQuestion: string;
}

export interface NegotiationQuestionItem {
  topic: string;
  question: string;
  reason: string;
  clauseReference: string;
}

export interface AgreementAnalysis {
  ownerId: string;
  agreementId: string;
  overview: string;
  parties: { name: string; role: string; details: string }[];
  importantDates: ImportantDateItem[];
  sections: {
    rightsAndResponsibilities: string[];
    paymentConditions: string[];
    importantObligations: string[];
    terminationConditions: string[];
    renewalConditions: string[];
    confidentialityClauses: string[];
    penaltyClauses: string[];
    disputeResolution: string[];
    potentiallyRiskyClauses: string[];
    unclearOrIncompleteClauses: string[];
  };
  clauses: ClauseItem[];
  blindSpots: BlindSpotItem[];
  negotiationQuestions: NegotiationQuestionItem[];
  limitations: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CitationItem {
  pageNumber: number | null;
  sectionOrParagraph: string;
  quote: string;
  verified?: boolean;
}

export interface ConversationRecord {
  id: string;
  ownerId: string;
  agreementId: string;
  agreementTitle: string;
  title: string;
  messageCount: number;
  lastPreview?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessageRecord {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationItem[];
  noEvidenceFound?: boolean;
  createdAt?: unknown;
}

export interface DeadlineRecord {
  id: string;
  ownerId: string;
  agreementId: string;
  agreementTitle: string;
  title: string;
  date: string;
  category: 'start' | 'end' | 'renewal' | 'payment' | 'notice' | 'custom';
  description?: string;
  sourceRef?: string;
  reminderEnabled: boolean;
  reminderDaysBefore: number;
  reminderNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FeedbackRecord {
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
  comment?: string;
  status: 'new' | 'reviewed' | 'resolved';
  createdAt?: unknown;
}

export interface Eli15Result {
  originalLegalLanguage: string;
  simpleMeaning: string;
  realLifeExample: string;
  whatThisMeansForYou: string;
  importantThingsToNotice: string[];
}

export interface SimulationResult {
  addressedInContract: boolean;
  summary: string;
  howConditionsApply: string;
  possibleConsequences: string[];
  writtenContractTerms: string[];
  assumptionsOrPracticalNotes: string[];
  citations: CitationItem[];
  disclaimer: string;
}

export interface LegalDictionaryEntry {
  term: string;
  simpleDefinition: string;
  everydayExample: string;
  teluguExplanation: string;
  hindiExplanation: string;
}

export interface ToastNotice {
  id: string;
  kind: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message?: string;
}
