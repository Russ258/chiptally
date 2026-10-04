import { useRef, useState, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';

// Subscribes to a game's document and players with explicit loading, server-confirmation, error, and retry states.
export function useLiveGame(gameCode) {
  const [game, setGame] = useState(null);
  const [players, setPlayers] = useState([]);
  const [gameConfirmed, setGameConfirmed] = useState(false);
  const [playersConfirmed, setPlayersConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const cachedCode=useRef(null);
  useFocusEffect(useCallback(() => {
    if(cachedCode.current!==gameCode) {setGame(null);setPlayers([]);cachedCode.current=gameCode;}
    setGameConfirmed(false);
    setPlayersConfirmed(false);
    setLoading(true);
    setError(null);
    let receivedGame = false;
    let receivedPlayers = false;
    // Shows listener failures instead of silently displaying a stale table or empty result.
    const fail = (cause) => { setError(cause); setLoading(false); setGameConfirmed(false); setPlayersConfirmed(false); };
    const unsubscribeGame = onSnapshot(doc(db, 'games', gameCode), { includeMetadataChanges: true }, (snapshot) => {
      receivedGame = true;
      if (!snapshot.exists()) {
        if (!snapshot.metadata.fromCache) fail(new Error('No game exists with that code.'));
        return;
      }
      setGame({ id: snapshot.id, ...snapshot.data() });
      setGameConfirmed(!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites);
      if (receivedPlayers) setLoading(false);
    }, fail);
    const unsubscribePlayers = onSnapshot(collection(db, 'games', gameCode, 'players'), { includeMetadataChanges: true }, (snapshot) => {
      receivedPlayers = true;
      setPlayers(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
      setPlayersConfirmed(!snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites);
      if (receivedGame) setLoading(false);
    }, fail);
    return () => { unsubscribeGame(); unsubscribePlayers(); };
  }, [gameCode, attempt]));
  return { game, players, gameConfirmed, playersConfirmed, loading, error, retry };
}
