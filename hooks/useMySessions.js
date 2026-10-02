import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { fetchMySessions } from '../lib/sessions';

// Refreshes the current identity's sessions on focus and ignores late responses after leaving the screen.
export function useMySessions(uid) {
  const [sessions,setSessions] = useState([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState(null);
  const [attempt,setAttempt] = useState(0);
  const generation = useRef(0);
  useFocusEffect(useCallback(() => {
    const current = ++generation.current;
    setLoading(true); setError(null);
    fetchMySessions(uid).then((data) => { if (current === generation.current) setSessions(data); })
      .catch((cause) => { if (current === generation.current) setError(cause); })
      .finally(() => { if (current === generation.current) setLoading(false); });
    return () => { generation.current++; };
  },[uid,attempt]));
  return { sessions,loading,error,retry: () => setAttempt((value) => value + 1) };
}
