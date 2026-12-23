import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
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
  UserProfile,
  VerificationDetails,
} from './types';
import { clampStr, safeId } from './validation';

// ── USER PROFILE ─────────────────────────────────────────────

export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveUserProfile(params: {
  uid: string;
  fullName: string;
  mobileNumber: string;
  email?: string;
  preferredLanguage: LanguageCode;
  isNew?: boolean;
}): Promise<void> {
  const path = `users/${params.uid}`;
  try {
    const ref = doc(db, 'users', params.uid);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid: params.uid,
        fullName: clampStr(params.fullName.trim(), 120),
        mobileNumber: params.mobileNumber,
        ...(params.email ? { email: clampStr(params.email.trim(), 200) } : {}),
        preferredLanguage: params.preferredLanguage,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        fullName: clampStr(params.fullName.trim(), 120),
        mobileNumber: params.mobileNumber,
        ...(params.email ? { email: clampStr(params.email.trim(), 200) } : { email: '' }),
        preferredLanguage: params.preferredLanguage,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ── AGREEMENTS ───────────────────────────────────────────────

export async function listUserAgreements(ownerId: string): Promise<AgreementRecord[]> {
  const path = 'agreements';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', ownerId),
      limit(50),
    );
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AgreementRecord, 'id'>) }));
    // Client sort avoids requiring composite index on Enterprise immediately
    items.sort((a, b) => {
      const at = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
      const bt = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
      return bt - at;
    });
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getAgreement(agreementId: string): Promise<AgreementRecord | null> {
  const path = `agreements/${agreementId}`;
  try {
    const snap = await getDoc(doc(db, 'agreements', agreementId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<AgreementRecord, 'id'>) };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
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
  const agreementId = safeId('agr');
  const path = `agreements/${agreementId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: params.ownerId,
      fileName: clampStr(params.fileName, 260),
      fileType: clampStr(params.fileType, 80),
      fileSize: Math.min(params.fileSize, 20000000),
      pageCount: Math.min(params.pageCount, 500),
      extractionMethod: params.extractionMethod,
      verificationStatus: params.verification ? params.verification.status : 'PENDING',
      analysisStatus: 'NOT_STARTED',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.verification) {
      payload.documentType = clampStr(params.verification.documentType, 160);
      payload.agreementTitle = clampStr(params.verification.agreementTitle, 260);
      payload.verificationSummary = clampStr(params.verification.reason, 2000);
      payload.verificationDetails = params.verification;
    }

    await setDoc(doc(db, 'agreements', agreementId), payload);

    // Save extracted pages in chunks so master doc remains compact
    const batch = writeBatch(db);
    for (const p of params.pages.slice(0, 60)) {
      const pageId = `page-${String(p.pageNumber).padStart(3, '0')}`;
      batch.set(doc(db, 'agreements', agreementId, 'pages', pageId), {
        ownerId: params.ownerId,
        pageNumber: p.pageNumber,
        text: clampStr(p.text, 120000),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return agreementId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateAgreementVerification(
  agreementId: string,
  verification: VerificationDetails,
): Promise<void> {
  const path = `agreements/${agreementId}`;
  try {
    await updateDoc(doc(db, 'agreements', agreementId), {
      verificationStatus: verification.status,
      documentType: clampStr(verification.documentType, 160),
      agreementTitle: clampStr(verification.agreementTitle, 260),
      verificationSummary: clampStr(verification.reason, 2000),
      verificationDetails: verification,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateAgreementAnalysisStatus(
  agreementId: string,
  status: 'NOT_STARTED' | 'PROCESSING' | 'COMPLETED' | 'FAILED',
  expiryDate?: string,
): Promise<void> {
  const path = `agreements/${agreementId}`;
  try {
    const patch: Record<string, unknown> = {
      analysisStatus: status,
      updatedAt: serverTimestamp(),
    };
    if (expiryDate) {
      patch.expiryDate = clampStr(expiryDate, 40);
    }
    await updateDoc(doc(db, 'agreements', agreementId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function getAgreementPages(
  ownerId: string,
  agreementId: string,
): Promise<ExtractedPage[]> {
  const path = `agreements/${agreementId}/pages`;
  try {
    const q = query(
      collection(db, 'agreements', agreementId, 'pages'),
      where('ownerId', '==', ownerId),
      limit(100),
    );
    const snap = await getDocs(q);
    const pages = snap.docs.map((d) => ({
      pageNumber: Number(d.data().pageNumber),
      text: String(d.data().text || ''),
    }));
    pages.sort((a, b) => a.pageNumber - b.pageNumber);
    return pages;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAgreementAnalysis(
  ownerId: string,
  agreementId: string,
  analysis: Omit<AgreementAnalysis, 'ownerId' | 'agreementId'>,
): Promise<void> {
  const path = `agreements/${agreementId}/analyses/main`;
  try {
    const ref = doc(db, 'agreements', agreementId, 'analyses', 'main');
    const existing = await getDoc(ref);
    const payload = {
      ownerId,
      agreementId,
      overview: clampStr(analysis.overview, 8000),
      parties: (analysis.parties || []).slice(0, 40),
      importantDates: (analysis.importantDates || []).slice(0, 60),
      sections: analysis.sections || {},
      clauses: (analysis.clauses || []).slice(0, 80),
      blindSpots: (analysis.blindSpots || []).slice(0, 60),
      negotiationQuestions: (analysis.negotiationQuestions || []).slice(0, 60),
      limitations: clampStr(analysis.limitations, 3000),
      updatedAt: serverTimestamp(),
      ...(existing.exists() ? {} : { createdAt: serverTimestamp() }),
    };
    if (existing.exists()) {
      await updateDoc(ref, {
        overview: payload.overview,
        parties: payload.parties,
        importantDates: payload.importantDates,
        sections: payload.sections,
        clauses: payload.clauses,
        blindSpots: payload.blindSpots,
        negotiationQuestions: payload.negotiationQuestions,
        limitations: payload.limitations,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function getAgreementAnalysis(
  agreementId: string,
): Promise<AgreementAnalysis | null> {
  const path = `agreements/${agreementId}/analyses/main`;
  try {
    const snap = await getDoc(doc(db, 'agreements', agreementId, 'analyses', 'main'));
    return snap.exists() ? (snap.data() as AgreementAnalysis) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function deleteAgreementCascade(
  ownerId: string,
  agreementId: string,
): Promise<void> {
  const path = `agreements/${agreementId}`;
  try {
    // Delete pages subcollection
    const pagesSnap = await getDocs(
      query(collection(db, 'agreements', agreementId, 'pages'), where('ownerId', '==', ownerId), limit(100)),
    );
    const batch = writeBatch(db);
    pagesSnap.docs.forEach((d) => batch.delete(d.ref));

    // Delete analysis subcollection
    const analysisRef = doc(db, 'agreements', agreementId, 'analyses', 'main');
    const analysisSnap = await getDoc(analysisRef);
    if (analysisSnap.exists()) {
      batch.delete(analysisRef);
    }

    // Delete associated deadlines
    const dlSnap = await getDocs(
      query(
        collection(db, 'deadlines'),
        where('ownerId', '==', ownerId),
        where('agreementId', '==', agreementId),
        limit(50),
      ),
    );
    dlSnap.docs.forEach((d) => batch.delete(d.ref));

    batch.delete(doc(db, 'agreements', agreementId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ── CONVERSATIONS & MESSAGES ─────────────────────────────────

export async function listUserConversations(ownerId: string): Promise<ConversationRecord[]> {
  const path = 'conversations';
  try {
    const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ConversationRecord, 'id'>),
    }));
    items.sort((a, b) => {
      const at = (a.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
      const bt = (b.updatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
      return bt - at;
    });
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createConversation(params: {
  ownerId: string;
  agreementId: string;
  agreementTitle: string;
  title?: string;
}): Promise<string> {
  const convId = safeId('conv');
  const path = `conversations/${convId}`;
  try {
    await setDoc(doc(db, 'conversations', convId), {
      ownerId: params.ownerId,
      agreementId: params.agreementId,
      agreementTitle: clampStr(params.agreementTitle, 260),
      title: clampStr(params.title || `Questions about ${params.agreementTitle}`, 180),
      messageCount: 0,
      lastPreview: 'Started new conversation',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return convId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listConversationMessages(
  ownerId: string,
  conversationId: string,
): Promise<ChatMessageRecord[]> {
  const path = `conversations/${conversationId}/messages`;
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      where('ownerId', '==', ownerId),
      orderBy('createdAt', 'asc'),
      limit(150),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ChatMessageRecord, 'id'>),
    }));
  } catch {
    // Fallback without orderBy if index is building
    try {
      const fallbackQ = query(
        collection(db, 'conversations', conversationId, 'messages'),
        where('ownerId', '==', ownerId),
        limit(150),
      );
      const snap = await getDocs(fallbackQ);
      const msgs = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ChatMessageRecord, 'id'>),
      }));
      msgs.sort((a, b) => {
        const at = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
        const bt = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
        return at - bt;
      });
      return msgs;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }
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
  const msgId = safeId('msg');
  const path = `conversations/${params.conversationId}/messages/${msgId}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: params.ownerId,
      role: params.role,
      content: clampStr(params.content, 20000),
      createdAt: serverTimestamp(),
    };
    if (params.citations) payload.citations = params.citations.slice(0, 20);
    if (typeof params.noEvidenceFound === 'boolean') {
      payload.noEvidenceFound = params.noEvidenceFound;
    }
    await setDoc(doc(db, 'conversations', params.conversationId, 'messages', msgId), payload);

    const convPatch: Record<string, unknown> = {
      messageCount: params.newMessageCount,
      lastPreview: clampStr(params.content.replace(/\s+/g, ' '), 220),
      updatedAt: serverTimestamp(),
    };
    if (params.titleUpdate) {
      convPatch.title = clampStr(params.titleUpdate, 180);
    }
    await updateDoc(doc(db, 'conversations', params.conversationId), convPatch);
    return msgId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function clearConversationMessages(
  ownerId: string,
  conversationId: string,
): Promise<void> {
  const path = `conversations/${conversationId}/messages`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'conversations', conversationId, 'messages'),
        where('ownerId', '==', ownerId),
        limit(200),
      ),
    );
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.update(doc(db, 'conversations', conversationId), {
      messageCount: 0,
      lastPreview: 'Conversation cleared',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function deleteConversation(ownerId: string, conversationId: string): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'conversations', conversationId, 'messages'),
        where('ownerId', '==', ownerId),
        limit(200),
      ),
    );
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'conversations', conversationId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// ── DEADLINES ────────────────────────────────────────────────

export async function listUserDeadlines(ownerId: string): Promise<DeadlineRecord[]> {
  const path = 'deadlines';
  try {
    const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<DeadlineRecord, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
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
  const id = safeId('dl');
  const path = `deadlines/${id}`;
  try {
    await setDoc(doc(db, 'deadlines', id), {
      ownerId: params.ownerId,
      agreementId: params.agreementId,
      agreementTitle: clampStr(params.agreementTitle, 260),
      title: clampStr(params.title, 200),
      date: clampStr(params.date, 40),
      category: params.category,
      description: clampStr(params.description || '', 1000),
      sourceRef: clampStr(params.sourceRef || '', 300),
      reminderEnabled: params.reminderEnabled,
      reminderDaysBefore: Math.max(0, Math.min(365, Math.round(params.reminderDaysBefore))),
      reminderNote: clampStr(params.reminderNote || '', 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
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
  const path = `deadlines/${deadlineId}`;
  try {
    await updateDoc(doc(db, 'deadlines', deadlineId), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteDeadline(deadlineId: string): Promise<void> {
  const path = `deadlines/${deadlineId}`;
  try {
    await deleteDoc(doc(db, 'deadlines', deadlineId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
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
  const id = safeId('fb');
  const path = `feedback/${id}`;
  try {
    await setDoc(doc(db, 'feedback', id), {
      ownerId: params.ownerId,
      userName: clampStr(params.userName, 120),
      ...(params.userEmail ? { userEmail: clampStr(params.userEmail, 200) } : {}),
      ...(params.agreementId ? { agreementId: clampStr(params.agreementId, 128) } : {}),
      ...(params.agreementTitle ? { agreementTitle: clampStr(params.agreementTitle, 260) } : {}),
      context: params.context,
      rating: Math.max(1, Math.min(5, Math.round(params.rating))),
      helpful: params.helpful,
      reportedIncorrect: params.reportedIncorrect,
      comment: clampStr(params.comment || '', 2000),
      status: 'new',
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listUserFeedback(ownerId: string): Promise<FeedbackRecord[]> {
  const path = 'feedback';
  try {
    const q = query(collection(db, path), where('ownerId', '==', ownerId), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<FeedbackRecord, 'id'>),
    }));
    items.sort((a, b) => {
      const at = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
      const bt = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
      return bt - at;
    });
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listAllFeedbackAdmin(): Promise<FeedbackRecord[]> {
  const path = 'feedback';
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<FeedbackRecord, 'id'>),
    }));
    items.sort((a, b) => {
      const at = (a.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
      const bt = (b.createdAt as { toMillis?: () => number } | undefined)?.toMillis?.() || 0;
      return bt - at;
    });
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateFeedbackStatusAdmin(
  feedbackId: string,
  status: 'new' | 'reviewed' | 'resolved',
): Promise<void> {
  const path = `feedback/${feedbackId}`;
  try {
    await updateDoc(doc(db, 'feedback', feedbackId), { status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFeedbackRecord(feedbackId: string): Promise<void> {
  const path = `feedback/${feedbackId}`;
  try {
    await deleteDoc(doc(db, 'feedback', feedbackId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
