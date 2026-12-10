import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getRedirectResult,
  inMemoryPersistence,
  initializeAuth,
  onIdTokenChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = initializeAuth(app, {
  persistence: [browserSessionPersistence, inMemoryPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});

const REDIRECT_PENDING_KEY = 'popaholics_google_redirect_pending';
let explicitAuthSessionActive = false;

function createGoogleAccountPickerProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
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
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function consumeGoogleRedirectPendingFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const pending = window.sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1';
    if (pending) {
      window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
      explicitAuthSessionActive = true;
    }
    return pending;
  } catch {
    return false;
  }
}

export function isExplicitAuthSessionActive(): boolean {
  return explicitAuthSessionActive;
}

export async function signInWithGooglePopup(): Promise<User> {
  explicitAuthSessionActive = true;
  try {
    const credential = await signInWithPopup(auth, createGoogleAccountPickerProvider());
    return credential.user;
  } catch (err) {
    if (!auth.currentUser) {
      explicitAuthSessionActive = false;
    }
    throw err;
  }
}

export async function signInWithGoogleRedirect(): Promise<void> {
  try {
    window.sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
  } catch {
    // ignore storage errors
  }
  explicitAuthSessionActive = true;
  await signInWithRedirect(auth, createGoogleAccountPickerProvider());
}

export async function resolveGoogleRedirectResult(): Promise<User | null> {
  const result = await getRedirectResult(auth);
  if (result?.user) {
    explicitAuthSessionActive = true;
  }
  return result?.user ?? null;
}

export async function signOutGoogle(): Promise<void> {
  explicitAuthSessionActive = false;
  try {
    window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
  } catch {
    // ignore storage errors
  }
  await signOut(auth);
}

export { onIdTokenChanged };
export type { User };
