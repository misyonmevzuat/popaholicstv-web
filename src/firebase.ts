import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize Firebase App strictly for Admin Google Sign-In (NO Firestore SDK imported).
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_AUTH_SETTINGS_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`;

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

const REDIRECT_PENDING_KEY = 'popaholics_google_redirect_pending';
const EXPLICIT_SESSION_KEY = 'popaholics_google_admin_session';

export function isEmbeddedInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isExplicitAuthSessionActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(EXPLICIT_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function markExplicitAuthSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(EXPLICIT_SESSION_KEY, '1');
  } catch {
    // ignore storage restrictions
  }
}

export function clearExplicitAuthSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(EXPLICIT_SESSION_KEY);
    window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
  } catch {
    // ignore storage restrictions
  }
}

export function consumeGoogleRedirectPendingFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const pending = window.sessionStorage.getItem(REDIRECT_PENDING_KEY) === '1';
    if (pending) {
      window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    }
    return pending;
  } catch {
    return false;
  }
}

export async function signInWithGooglePopup(): Promise<User> {
  const credential = await signInWithPopup(auth, googleProvider);
  markExplicitAuthSession();
  return credential.user;
}

export async function signInWithGoogleRedirect(): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
      window.sessionStorage.setItem(EXPLICIT_SESSION_KEY, '1');
    } catch {
      // ignore storage restrictions
    }
  }
  await signInWithRedirect(auth, googleProvider);
}

export async function resolveGoogleRedirectResult(): Promise<User | null> {
  const result = await getRedirectResult(auth);
  if (result?.user) {
    markExplicitAuthSession();
    return result.user;
  }
  return null;
}

export async function signOutGoogle(): Promise<void> {
  clearExplicitAuthSession();
  await signOut(auth);
}

export { onIdTokenChanged };
export type { User };
