import React, { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { auth } from '../firebase';
import { syncPublicProfile } from '../lib/profile';

const AuthContext = createContext();

// Provides the current anonymous Firebase Auth user to the app, signing in automatically if no session exists yet.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // Set when anonymous sign-in fails (offline at launch, Firebase outage, anonymous auth disabled on the
  // project). Previously that path just flipped loading off and left user null, and every screen that reads
  // user.uid unconditionally — GameTableScreen, LobbyScreen — crashed straight into the ErrorBoundary with a
  // TypeError instead of saying what went wrong. Main() renders a retry screen off this instead.
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      if (u) {
        setUser(u);
        syncPublicProfile(u).catch((e) => console.warn('[chiptally] profile sync failed', e));
        setAuthError(null);
        setLoading(false);
      } else {
        signInAnonymously(auth).catch((e) => {
          setAuthError(e);
          setLoading(false);
        });
      }
    });
    return unsub;
  }, []);

  // Retries anonymous sign-in after a failure, for the retry button on the sign-in error screen.
  const retrySignIn = async () => {
    setAuthError(null);
    setLoading(true);
    try {
      await signInAnonymously(auth);
    } catch (e) {
      setAuthError(e);
      setLoading(false);
    }
  };

  // Re-reads the current user from Firebase after a profile change (updateProfile/linkWithCredential don't
  // trigger onAuthStateChanged), and hands back a fresh object reference so components re-render with the update.
  const refreshUser = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    setUser({ ...auth.currentUser });
  };

  return (
    <AuthContext.Provider value={{ user, loading, authError, retrySignIn, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

// Reads the current auth user/loading state from AuthContext.
export const useAuth = () => useContext(AuthContext);
