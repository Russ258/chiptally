import React, { createContext, useContext, useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from './AuthContext';
import { db } from '../firebase';
import { refreshHostingAccess } from '../lib/hostingAccess';

const HostingContext = createContext();

// Watches only the current account's trusted hosting grant and discards access immediately on account changes.
export function HostingProvider({ children }) {
  const { user } = useAuth();
  const [state, setState] = useState({ uid: null, active: false, loading: true, error: null });
  useEffect(() => {
    if (!user || user.isAnonymous) {
      setState({ uid: user?.uid, active: false, loading: false, error: null });
      return;
    }
    setState({ uid: user.uid, active: false, loading: true, error: null });
    return onSnapshot(doc(db, 'hostingAccess', user.uid), snapshot => {
      const data = snapshot.data();
      setState({ uid: user.uid, active: data?.active === true && data?.source === 'revenuecat', loading: false, error: null });
    }, error => setState({ uid: user.uid, active: false, loading: false, error }));
  }, [user?.uid, user?.isAnonymous]);
  const current = state.uid === user?.uid ? state : { active: false, loading: !user?.isAnonymous, error: null };
  return <HostingContext.Provider value={{ ...current, refresh: refreshHostingAccess }}>{children}</HostingContext.Provider>;
}

// Reads the account-scoped hosting status without gating any free player features.
export function useHosting() {
  return useContext(HostingContext);
}
