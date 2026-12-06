import { getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export function getFirebaseAdminApp(): App {
  const existing = getApps();
  if (existing.length > 0) {
    return existing[0]!;
  }
  return initializeApp({
    projectId: firebaseConfig.projectId,
  });
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  displayName: string;
}

/**
 * Verifies a Firebase ID token (JWT) issued by Google Sign-In / Firebase Auth.
 * Returns null if the token is not a valid Firebase JWT (allowing local scrypt tokens to remain supported).
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseIdentity | null> {
  // Fast-path: Firebase ID tokens are 3-segment JWTs; local TITAN session tokens are 64-char hex strings.
  if (idToken.split('.').length !== 3) {
    return null;
  }
  try {
    const app = getFirebaseAdminApp();
    const decoded = await getAuth(app).verifyIdToken(idToken);
    if (!decoded.uid || !decoded.email) {
      return null;
    }
    return {
      uid: decoded.uid,
      email: decoded.email.toLowerCase(),
      displayName: typeof decoded.name === 'string' && decoded.name.trim() ? decoded.name.trim() : decoded.email,
    };
  } catch {
    return null;
  }
}
