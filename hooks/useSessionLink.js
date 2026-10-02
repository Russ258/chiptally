import { useEffect } from 'react';
import { rememberSession } from '../lib/sessions';

// Persists membership-backed session references once per mounted game so it can be resumed or found in history.
export function useSessionLink(uid, gameCode, isMember) {
  useEffect(() => { if (uid && gameCode && isMember) rememberSession(uid,gameCode); }, [uid,gameCode,isMember]);
}
