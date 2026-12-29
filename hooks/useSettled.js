import { useEffect, useState } from 'react';

// Longer than the gap in a double-tap, short enough that nobody waits for their turn.
const SETTLE_MS = 600;

// False from the very render in which `key` changes until it has held still, so controls that swap in under a
// finger ignore the second half of a double-tap.
export function useSettled(key) {
  const [settledKey, setSettledKey] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettledKey(key), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [key]);
  return settledKey === key;
}
