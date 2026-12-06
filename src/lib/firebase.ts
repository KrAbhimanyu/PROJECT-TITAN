import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, type Auth } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;

export function getFirebaseClientApp(): FirebaseApp {
  if (!appInstance) {
    appInstance = getApps().length > 0 ? getApps()[0]! : initializeApp(firebaseConfig);
  }
  return appInstance;
}

export function getFirebaseClientAuth(): Auth {
  if (!authInstance) {
    authInstance = getAuth(getFirebaseClientApp());
  }
  return authInstance;
}

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function signInWithGooglePopup(): Promise<{
  idToken: string;
  email: string;
  displayName: string;
  uid: string;
}> {
  const auth = getFirebaseClientAuth();
  const cred = await signInWithPopup(auth, googleProvider);
  const idToken = await cred.user.getIdToken();
  return {
    idToken,
    email: cred.user.email ?? '',
    displayName: cred.user.displayName ?? cred.user.email ?? 'Workspace User',
    uid: cred.user.uid,
  };
}

export async function signOutFirebaseClient(): Promise<void> {
  const auth = getFirebaseClientAuth();
  await signOut(auth);
}
