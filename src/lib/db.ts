import { apiRequest, updateUserProfileApi } from './api';
import type {
  AgreementAnalysis,
  AgreementRecord,
  ChatMessageRecord,
  CitationItem,
  ConversationRecord,
  DeadlineRecord,
  ExtractedPage,
  FeedbackRecord,
  LanguageCode,
  VerificationDetails,
} from './types';

// ── USER PROFILE ─────────────────────────────────────────────

export async function saveUserProfile(params: {
  uid: string;
  fullName: string;
  mobileNumber: string;
  email?: string;
  preferredLanguage: LanguageCode;
  isNew?: boolean;
}): Promise<void> {
  await updateUserProfileApi({
    fullName: params.fullName,
    mobileNumber: params.mobileNumber,
    email: params.email,
    preferredLanguage: params.preferredLanguage,
  });
}

// ── AGREEMENTS ───────────────────────────────────────────────

export async function listUserAgreements(_ownerId: string): Promise<AgreementRecord[]> {
  const res = await apiRequest<{ agreements: AgreementRecord[] }>('/api/agreements');
  return res.agreements;
}

export async function createAgreementWithPages(params: {
  ownerId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  pageCount: number;
  extractionMethod: 'pdf-text' | 'docx' | 'txt' | 'gemini-ocr';
  pages: ExtractedPage[];
  verification?: VerificationDetails;
}): Promise<string> {
  const res = await apiRequest<{ id: string }>('/api/agreements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: params.fileName,
      fileType: params.fileType,
      fileSize: params.fileSize,
      pageCount: params.pageCount,
      extractionMethod: params.extractionMethod,
      pages: params.pages,
      verification: params.verification,
    }),
  });
  return res.id;
}

export async function updateAgreementAnalysisStatus(
  agreementId: string,
  status: 'NOT_STARTED' | 'PROCESSING' | 'COMPLETED' | 'FAILED',
  expiryDate?: string,
): Promise<void> {
  await apiRequest(`/api/agreements/${encodeURIComponent(agreementId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      analysisStatus: status,
      ...(expiryDate ? { expiryDate } : {}),
    }),
  });
}

export async function getAgreementPages(
  _ownerId: string,
  agreementId: string,
): Promise<ExtractedPage[]> {
  const res = await apiRequest<{ pages: ExtractedPage[] }>(
    `/api/agreements/${encodeURIComponent(agreementId)}/pages`,
  );
  return res.pages;
}

export async function saveAgreementAnalysis(
  _ownerId: string,
  agreementId: string,
  analysis: Omit<AgreementAnalysis, 'ownerId' | 'agreementId'>,
): Promise<void> {
  await apiRequest(`/api/agreements/${encodeURIComponent(agreementId)}/analysis`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(analysis),
  });
}

export async function getAgreementAnalysis(
  agreementId: string,
): Promise<AgreementAnalysis | null> {
  const res = await apiRequest<{ analysis: AgreementAnalysis | null }>(
    `/api/agreements/${encodeURIComponent(agreementId)}/analysis`,
  );
  return res.analysis;
}

export async function deleteAgreementCascade(
  _ownerId: string,
  agreementId: string,
): Promise<void> {
  await apiRequest(`/api/agreements/${encodeURIComponent(agreementId)}`, {
    method: 'DELETE',
  });
}

// ── CONVERSATIONS & MESSAGES ─────────────────────────────────

export async function listUserConversations(_ownerId: string): Promise<ConversationRecord[]> {
  const res = await apiRequest<{ conversations: ConversationRecord[] }>('/api/conversations');
  return res.conversations;
}

export async function createConversation(params: {
  ownerId: string;
  agreementId: string;
  agreementTitle: string;
  title?: string;
}): Promise<string> {
  const res = await apiRequest<{ id: string }>('/api/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      agreementId: params.agreementId,
      agreementTitle: params.agreementTitle,
      title: params.title,
    }),
  });
  return res.id;
}

export async function listConversationMessages(
  _ownerId: string,
  conversationId: string,
): Promise<ChatMessageRecord[]> {
  const res = await apiRequest<{ messages: ChatMessageRecord[] }>(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
  );
  return res.messages;
}

export async function appendChatMessage(params: {
  ownerId: string;
  conversationId: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: CitationItem[];
  noEvidenceFound?: boolean;
  newMessageCount: number;
  titleUpdate?: string;
}): Promise<string> {
  const res = await apiRequest<{ id: string }>(
    `/api/conversations/${encodeURIComponent(params.conversationId)}/messages`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: params.role,
        content: params.content,
        citations: params.citations,
        noEvidenceFound: params.noEvidenceFound,
        titleUpdate: params.titleUpdate,
      }),
    },
  );
  return res.id;
}

export async function clearConversationMessages(
  _ownerId: string,
  conversationId: string,
): Promise<void> {
  await apiRequest(`/api/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: 'DELETE',
  });
}

export async function deleteConversation(_ownerId: string, conversationId: string): Promise<void> {
  await apiRequest(`/api/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'DELETE',
  });
}

// ── DEADLINES ────────────────────────────────────────────────

export async function listUserDeadlines(_ownerId: string): Promise<DeadlineRecord[]> {
  const res = await apiRequest<{ deadlines: DeadlineRecord[] }>('/api/deadlines');
  return res.deadlines;
}

export async function saveDeadline(params: {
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
}): Promise<string> {
  const res = await apiRequest<{ id: string }>('/api/deadlines', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      agreementId: params.agreementId,
      agreementTitle: params.agreementTitle,
      title: params.title,
      date: params.date,
      category: params.category,
      description: params.description || '',
      sourceRef: params.sourceRef || '',
      reminderEnabled: params.reminderEnabled,
      reminderDaysBefore: params.reminderDaysBefore,
      reminderNote: params.reminderNote || '',
    }),
  });
  return res.id;
}

export async function updateDeadline(
  deadlineId: string,
  patch: Partial<
    Pick<
      DeadlineRecord,
      'title' | 'date' | 'category' | 'description' | 'reminderEnabled' | 'reminderDaysBefore' | 'reminderNote'
    >
  >,
): Promise<void> {
  await apiRequest(`/api/deadlines/${encodeURIComponent(deadlineId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function deleteDeadline(deadlineId: string): Promise<void> {
  await apiRequest(`/api/deadlines/${encodeURIComponent(deadlineId)}`, {
    method: 'DELETE',
  });
}

// ── FEEDBACK ─────────────────────────────────────────────────

export async function submitFeedback(params: {
  ownerId: string;
  userName: string;
  userEmail?: string;
  agreementId?: string;
  agreementTitle?: string;
  context: FeedbackRecord['context'];
  rating: number;
  helpful: boolean;
  reportedIncorrect: boolean;
  comment?: string;
}): Promise<string> {
  const res = await apiRequest<{ id: string }>('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userName: params.userName,
      userEmail: params.userEmail,
      agreementId: params.agreementId,
      agreementTitle: params.agreementTitle,
      context: params.context,
      rating: params.rating,
      helpful: params.helpful,
      reportedIncorrect: params.reportedIncorrect,
      comment: params.comment || '',
    }),
  });
  return res.id;
}

export async function listUserFeedback(_ownerId: string): Promise<FeedbackRecord[]> {
  const res = await apiRequest<{ feedback: FeedbackRecord[] }>('/api/feedback');
  return res.feedback;
}

export async function listAllFeedbackAdmin(): Promise<FeedbackRecord[]> {
  const res = await apiRequest<{ feedback: FeedbackRecord[] }>('/api/admin/feedback');
  return res.feedback;
}

export async function updateFeedbackStatusAdmin(
  feedbackId: string,
  status: 'new' | 'reviewed' | 'resolved',
): Promise<void> {
  await apiRequest(`/api/admin/feedback/${encodeURIComponent(feedbackId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function deleteFeedbackRecord(feedbackId: string): Promise<void> {
  await apiRequest(`/api/feedback/${encodeURIComponent(feedbackId)}`, {
    method: 'DELETE',
  });
}
