import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ADMIN_EMAIL = 'avantipala@gmail.com';

let persistenceConfigured = false;

export async function ensureAuthPersistence(): Promise<void> {
  if (persistenceConfigured) return;
  try {
    await setPersistence(auth, browserLocalPersistence);
    persistenceConfigured = true;
  } catch {
    try {
      await setPersistence(auth, browserSessionPersistence);
      persistenceConfigured = true;
    } catch {
      // Leave Firebase default persistence if browser blocks web storage APIs
    }
  }
}

export function formatFirebaseAuthError(error: unknown): {
  code: string;
  message: string;
  suggestRedirect: boolean;
} {
  const code = (error as { code?: string })?.code || '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/unauthorized-domain':
      return {
        code,
        message: `This domain (${hostname}) is not authorized for Google Sign-In in Firebase Console yet. Add "${hostname}" under Authentication > Settings > Authorized domains and retry.`,
        suggestRedirect: false,
      };
    case 'auth/popup-blocked':
      return {
        code,
        message: 'Your browser blocked the Google Sign-In pop-up. Allow pop-ups for this site or use redirect sign-in below.',
        suggestRedirect: true,
      };
    case 'auth/popup-closed-by-user':
      return {
        code,
        message: 'The Google Sign-In window was closed before finishing. Click Continue with Google to try again.',
        suggestRedirect: false,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        message: 'A previous sign-in request was cancelled. Please try clicking Continue with Google once.',
        suggestRedirect: false,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        message: 'Google Sign-In is not enabled in Firebase Authentication. Enable the Google provider in Firebase Console.',
        suggestRedirect: false,
      };
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
      return {
        code,
        message: 'This browser environment restricts pop-up sign-in or storage. Try opening this app in a standard browser tab or using redirect sign-in.',
        suggestRedirect: true,
      };
    case 'auth/network-request-failed':
      return {
        code,
        message: 'Network error while reaching Google Sign-In. Check your internet connection or ad-blocker and try again.',
        suggestRedirect: false,
      };
    case 'auth/internal-error':
      return {
        code,
        message: 'Google Sign-In encountered a temporary browser error. Try again or use redirect sign-in below.',
        suggestRedirect: true,
      };
    default:
      return {
        code,
        message:
          error instanceof Error && error.message
            ? error.message
            : 'Unable to complete Google Sign-In. Please try again.',
        suggestRedirect: false,
      };
  }
}

export function isRunningInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const message = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: message,
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // Permission denied on test/connection confirms Firestore endpoint is reachable
    return true;
  }
}

testConnection();
