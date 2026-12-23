import { useCallback, useEffect, useState } from 'react';
import { getRedirectResult, onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Loader2, Upload } from 'lucide-react';
import {
  ADMIN_EMAIL,
  auth,
  db,
  ensureAuthPersistence,
  formatFirebaseAuthError,
} from './lib/firebase';
import { fetchHealth } from './lib/api';
import {
  getUserProfile,
  listUserAgreements,
  listUserConversations,
  listUserDeadlines,
  listUserFeedback,
} from './lib/db';
import type {
  AgreementRecord,
  AppRoute,
  ConversationRecord,
  DeadlineRecord,
  FeedbackRecord,
  ToastNotice,
  UserProfile,
} from './lib/types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastBar } from './components/ToastBar';
import { AuthScreen } from './components/AuthScreen';
import { SidebarLayout } from './components/SidebarLayout';
import { DashboardView } from './components/DashboardView';
import { UploadView } from './components/UploadView';
import { AgreementsView } from './components/AgreementsView';
import { AnalysisWorkspaceView } from './components/AnalysisWorkspaceView';
import { ChatView } from './components/ChatView';
import { DeadlinesView } from './components/DeadlinesView';
import { DictionaryView } from './components/DictionaryView';
import { FeedbackView } from './components/FeedbackView';
import { ProfileView } from './components/ProfileView';

const ROUTE_TITLES: Record<AppRoute, string> = {
  dashboard: 'Dashboard',
  upload: 'Upload Document',
  agreements: 'My Agreements',
  analysis: 'Agreement Analysis',
  chat: 'AI Legal Assistant',
  deadlines: 'Deadline Tracker',
  dictionary: 'Legal Dictionary',
  feedback: 'Feedback',
  profile: 'Profile',
};

function extractErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error) return String(parsed.error);
  } catch {
    // Plain error
  }
  return raw;
}

function LegalEaseApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [redirectAuthError, setRedirectAuthError] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);

  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [dataLoading, setDataLoading] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);

  const [agreements, setAgreements] = useState<AgreementRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [deadlines, setDeadlines] = useState<DeadlineRecord[]>([]);
  const [feedbackList, setFeedbackList] = useState<FeedbackRecord[]>([]);

  // Active navigation targets
  const [activeAgreement, setActiveAgreement] = useState<AgreementRecord | null>(null);
  const [chatTargetAgreementId, setChatTargetAgreementId] = useState<string | null>(null);
  const [chatTargetConvId, setChatTargetConvId] = useState<string | null>(null);
  const [feedbackTargetAgreementId, setFeedbackTargetAgreementId] = useState<string | null>(null);
  const [feedbackTargetContext, setFeedbackTargetContext] =
    useState<FeedbackRecord['context']>('general');

  // Toast notifications
  const [toasts, setToasts] = useState<ToastNotice[]>([]);

  const notify = useCallback(
    (kind: ToastNotice['kind'], title: string, message?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, message }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    [],
  );

  // Check backend health once on mount
  useEffect(() => {
    fetchHealth()
      .then((h) => setGeminiConfigured(h.geminiConfigured))
      .catch(() => setGeminiConfigured(null));
  }, []);

  const loadUserContext = useCallback(async (user: User) => {
    setProfileLoading(true);
    setProfileError('');
    try {
      const profile = await getUserProfile(user.uid);
      setUserProfile(profile);

      // Check admin status
      let adminFlag = Boolean(user.emailVerified && user.email === ADMIN_EMAIL);
      if (!adminFlag) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          adminFlag = adminSnap.exists();
        } catch {
          adminFlag = false;
        }
      }
      setIsAdmin(adminFlag);
    } catch (err) {
      const msg = extractErrorMessage(err);
      console.error('Failed loading user profile:', msg);
      setProfileError(msg);
      setUserProfile(null);
    } finally {
      setProfileLoading(false);
      setAuthReady(true);
    }
  }, []);

  // Auth listener + persistence + redirect result handling
  useEffect(() => {
    let active = true;
    ensureAuthPersistence().catch(() => {});

    getRedirectResult(auth)
      .then((res) => {
        if (active && res?.user) {
          setRedirectAuthError('');
          notify('success', 'Signed in securely', 'Welcome to LegalEase AI.');
        }
      })
      .catch((err) => {
        if (!active) return;
        const formatted = formatFirebaseAuthError(err);
        if (formatted.code) {
          setRedirectAuthError(formatted.message);
        }
      });

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      setFirebaseUser(user);
      if (!user) {
        setUserProfile(null);
        setProfileError('');
        setIsAdmin(false);
        setAgreements([]);
        setConversations([]);
        setDeadlines([]);
        setFeedbackList([]);
        setAuthReady(true);
        return;
      }
      await loadUserContext(user);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [loadUserContext, notify]);

  const refreshAllData = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setDataLoading(true);
    try {
      const [agr, conv, dl, fb] = await Promise.all([
        listUserAgreements(uid),
        listUserConversations(uid),
        listUserDeadlines(uid),
        listUserFeedback(uid),
      ]);
      setAgreements(agr);
      setConversations(conv);
      setDeadlines(dl);
      setFeedbackList(fb);
    } catch (err) {
      notify(
        'error',
        'Could not sync workspace data',
        err instanceof Error ? err.message : 'Please check your connection.',
      );
    } finally {
      setDataLoading(false);
    }
  }, [notify]);

  const refreshConversations = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      const conv = await listUserConversations(uid);
      setConversations(conv);
    } catch {
      // handled silently
    }
  }, []);

  const refreshFeedback = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      const fb = await listUserFeedback(uid);
      setFeedbackList(fb);
    } catch {
      // handled silently
    }
  }, []);

  useEffect(() => {
    if (authReady && firebaseUser && userProfile) {
      refreshAllData();
    }
  }, [authReady, firebaseUser, userProfile, refreshAllData]);

  const handleLogout = async () => {
    await signOut(auth);
    setRoute('dashboard');
    setActiveAgreement(null);
    setProfileError('');
    setRedirectAuthError('');
    notify('info', 'Signed out', 'Your session has ended safely.');
  };

  // Boot loading state
  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex items-center justify-center">
        <div className="text-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[#6250D6] mx-auto" />
          <p className="text-sm font-medium text-[#0F1D3A]">Loading LegalEase AI...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated or needs profile registration completion
  if (!firebaseUser || !userProfile) {
    return (
      <>
        <AuthScreen
          pendingGoogleUser={
            firebaseUser
              ? {
                  uid: firebaseUser.uid,
                  displayName: firebaseUser.displayName || '',
                  email: firebaseUser.email || '',
                }
              : null
          }
          initialAuthError={redirectAuthError}
          profileError={profileError}
          onRetryProfileLoad={firebaseUser ? () => loadUserContext(firebaseUser) : undefined}
          onProfileCompleted={(profile) => {
            setProfileError('');
            setUserProfile(profile);
          }}
          onNotify={notify}
        />
        <ToastBar
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const headerAction =
    route !== 'upload' ? (
      <button
        type="button"
        onClick={() => setRoute('upload')}
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#6250D6] text-white text-xs font-semibold hover:bg-[#4F3EC2] transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        <Upload className="w-3.5 h-3.5" />
        Upload Agreement
      </button>
    ) : undefined;

  return (
    <>
      <SidebarLayout
        activeRoute={route}
        onNavigate={(nextRoute) => {
          setRoute(nextRoute);
          if (nextRoute !== 'chat') {
            setChatTargetConvId(null);
          }
        }}
        userProfile={userProfile}
        isAdmin={isAdmin}
        onLogout={handleLogout}
        headerTitle={
          route === 'analysis' && activeAgreement
            ? activeAgreement.agreementTitle || activeAgreement.fileName
            : ROUTE_TITLES[route]
        }
        headerAction={headerAction}
      >
        {route === 'dashboard' && (
          <DashboardView
            userProfile={userProfile}
            agreements={agreements}
            conversations={conversations}
            deadlines={deadlines}
            feedbackList={feedbackList}
            loading={dataLoading}
            geminiConfigured={geminiConfigured}
            onNavigate={setRoute}
            onOpenAgreement={(agr) => {
              setActiveAgreement(agr);
              setRoute('analysis');
            }}
            onOpenConversation={(conv) => {
              setChatTargetAgreementId(conv.agreementId);
              setChatTargetConvId(conv.id);
              setRoute('chat');
            }}
          />
        )}

        {route === 'upload' && (
          <UploadView
            ownerId={userProfile.uid}
            onRefreshData={refreshAllData}
            onNotify={notify}
            onAgreementReady={(agr, openAnalysis) => {
              setActiveAgreement(agr);
              if (openAnalysis) setRoute('analysis');
            }}
          />
        )}

        {route === 'agreements' && (
          <AgreementsView
            ownerId={userProfile.uid}
            agreements={agreements}
            loading={dataLoading}
            onNavigate={setRoute}
            onRefreshData={refreshAllData}
            onNotify={notify}
            onViewAnalysis={(agr) => {
              setActiveAgreement(agr);
              setRoute('analysis');
            }}
            onContinueChat={(agr) => {
              setChatTargetAgreementId(agr.id);
              setChatTargetConvId(null);
              setRoute('chat');
            }}
          />
        )}

        {route === 'analysis' && activeAgreement && (
          <AnalysisWorkspaceView
            ownerId={userProfile.uid}
            agreement={activeAgreement}
            defaultLanguage={userProfile.preferredLanguage}
            onBack={() => setRoute('agreements')}
            onRefreshData={refreshAllData}
            onNotify={notify}
            onOpenChat={(agr) => {
              setChatTargetAgreementId(agr.id);
              setChatTargetConvId(null);
              setRoute('chat');
            }}
            onOpenFeedback={(agr, ctx) => {
              setFeedbackTargetAgreementId(agr.id);
              setFeedbackTargetContext(ctx);
              setRoute('feedback');
            }}
          />
        )}

        {route === 'chat' && (
          <ChatView
            ownerId={userProfile.uid}
            agreements={agreements}
            conversations={conversations}
            initialAgreementId={chatTargetAgreementId}
            initialConversationId={chatTargetConvId}
            onRefreshConversations={refreshConversations}
            onNotify={notify}
            onReportAnswer={(agr) => {
              setFeedbackTargetAgreementId(agr?.id || null);
              setFeedbackTargetContext('chat');
              setRoute('feedback');
            }}
          />
        )}

        {route === 'deadlines' && (
          <DeadlinesView
            ownerId={userProfile.uid}
            agreements={agreements}
            deadlines={deadlines}
            onRefreshData={refreshAllData}
            onNotify={notify}
          />
        )}

        {route === 'dictionary' && <DictionaryView onNotify={notify} />}

        {route === 'feedback' && (
          <FeedbackView
            userProfile={userProfile}
            isAdmin={isAdmin}
            agreements={agreements}
            feedbackList={feedbackList}
            initialAgreementId={feedbackTargetAgreementId}
            initialContext={feedbackTargetContext}
            onRefreshFeedback={refreshFeedback}
            onNotify={notify}
          />
        )}

        {route === 'profile' && (
          <ProfileView
            userProfile={userProfile}
            isAdmin={isAdmin}
            onProfileUpdated={setUserProfile}
            onNotify={notify}
          />
        )}
      </SidebarLayout>

      <ToastBar
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LegalEaseApp />
    </ErrorBoundary>
  );
}
