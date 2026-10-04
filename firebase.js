import { Platform } from 'react-native';
import { initializeApp } from 'firebase/app';
import { getAuth, initializeAuth, getReactNativePersistence, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

// True once real Firebase credentials have been filled into .env (see .env.example); false on a fresh, unconfigured clone.
export const isFirebaseConfigured = !!firebaseConfig.apiKey && !!firebaseConfig.projectId && !!firebaseConfig.appId;

const app = isFirebaseConfigured ? initializeApp(firebaseConfig) : null;

// On native, auth has no persistence unless explicitly given AsyncStorage — without this, every app restart
// (force-quit/reopen, not just a dev reload) silently creates a brand-new anonymous identity, orphaning
// whatever seat/account/friends were tied to the previous session. Web already persists via the browser's own
// IndexedDB through plain getAuth(), so only native needs the explicit persistence layer. initializeAuth throws
// if called twice on the same app instance (e.g. Fast Refresh re-running this module) — fall back to getAuth()
// in that case to just grab the already-initialized instance instead of crashing.
function createAuth() {
  if (!app) return null;
  if (Platform.OS === 'web') return getAuth(app);
  try {
    return initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  } catch (e) {
    return getAuth(app);
  }
}

export const auth = createAuth();
export const db = isFirebaseConfigured ? getFirestore(app) : null;
export const functions = isFirebaseConfigured ? getFunctions(app, 'us-central1') : null;
export const storage = isFirebaseConfigured ? getStorage(app) : null;

// Explicit demo projects can use local emulators without ever redirecting a production project's traffic.
if (app && firebaseConfig.projectId.startsWith('demo-') && process.env.EXPO_PUBLIC_USE_EMULATORS === 'true') {
  const host = process.env.EXPO_PUBLIC_EMULATOR_HOST || '127.0.0.1';
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectStorageEmulator(storage, host, 9199);
  connectFunctionsEmulator(functions, host, 5001);
}
