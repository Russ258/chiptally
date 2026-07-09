import React, { createContext, useContext, useState, useEffect } from 'react';
import { onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { auth } from '../firebase';

const AuthContext = createContext();

// Provides the current anonymous Firebase Auth user to the app, signing in automatically if no session exists yet.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      if (u) {
        setUser(u);
        setLoading(false);
      } else {
        signInAnonymously(auth).catch(() => setLoading(false));
      }
    });
    return unsub;
  }, []);

  // Re-reads the current user from Firebase after a profile change (updateProfile/linkWithCredential don't
  // trigger onAuthStateChanged), and hands back a fresh object reference so components re-render with the update.
  const refreshUser = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    setUser({ ...auth.currentUser });
  };

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

// Reads the current auth user/loading state from AuthContext.
export const useAuth = () => useContext(AuthContext);
