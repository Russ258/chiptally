import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, getDoc, getDocs, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

// Remembers a joined game for this identity locally and across devices without blocking entry if storage is unavailable.
export async function rememberSession(uid, gameCode) {
  const key = `chiptally:sessions:${uid}`;
  try {
    const stored = JSON.parse(await AsyncStorage.getItem(key) || '[]');
    await AsyncStorage.setItem(key, JSON.stringify([gameCode, ...stored.filter((code) => code !== gameCode)].slice(0, 30)));
  } catch (error) { console.warn('[chiptally] local session reference could not save', error); }
  try {
    await setDoc(doc(db, 'users', uid, 'sessionLinks', gameCode), { gameCode, visitedAt: serverTimestamp() });
  } catch (error) { console.warn('[chiptally] session reference could not sync', error); }
}

// Loads saved and locally remembered sessions, checking membership and current status before offering a return route.
export async function fetchMySessions(uid) {
  const [links, results, local] = await Promise.all([
    getDocs(collection(db,'users',uid,'sessionLinks')),
    getDocs(collection(db,'users',uid,'sessionResults')),
    AsyncStorage.getItem(`chiptally:sessions:${uid}`).catch(() => null),
  ]);
  const saved = new Map(results.docs.map((entry) => [entry.id, entry.data()]));
  const visits = new Map(links.docs.map((entry) => [entry.id, entry.data().visitedAt]));
  let localCodes = [];
  try { localCodes = JSON.parse(local || '[]'); } catch { /* Ignore an invalid local cache and use cloud references. */ }
  const codes = [...new Set([...visits.keys(), ...saved.keys(), ...localCodes])].filter((code) => /^[A-Z2-9]{4}$/.test(code));
  const sessions = await Promise.all(codes.map(async (code) => {
    const [gameSnap, playerSnap] = await Promise.all([getDoc(doc(db,'games',code)),getDoc(doc(db,'games',code,'players',uid))]);
    if (!gameSnap.exists() || !playerSnap.exists()) return null;
    const game = gameSnap.data();
    const player = playerSnap.data();
    return { gameCode: code, status: game.status, onBreak: !!game.onBreak, hands: game.currentHandNumber || 0,
      groupId: game.groupId || null, smallBlind: game.smallBlind, bigBlind: game.bigBlind, createdAt: game.createdAt,
      endedAt: game.endedAt || saved.get(code)?.endedAt, visitedAt: visits.get(code),
      totalBuyIn: player.totalBuyIn, finalStack: player.stack, net: player.stack - player.totalBuyIn,
      isSeated: player.seatIndex != null, isHost: game.hostUid === uid, resultSaved: saved.has(code) };
  }));
  return sortSessions(sessions.filter(Boolean));
}

// Sorts sessions by their latest meaningful activity, keeping completed-session dates stable across revisits.
export function sortSessions(sessions) {
  return [...sessions].sort((a,b) => sessionTime(b) - sessionTime(a));
}

// Converts a session's Firestore timestamp to a sortable date with a safe fallback for legacy games.
export function sessionTime(session) {
  const timestamp = session.status === 'complete' ? session.endedAt || session.createdAt : session.visitedAt || session.createdAt;
  return timestamp?.toMillis?.() || 0;
}

// Selects the safe screen for a known member returning to a saved session.
export function sessionRoute(session) {
  return session.status === 'complete' ? 'Settlement' : session.status === 'lobby' ? 'Lobby' : 'GameTable';
}

// Formats a signed session result with its sign before the absolute chip amount.
export function formatSessionNet(amount) { return `${amount < 0 ? '−' : '+'}${Math.abs(amount)}`; }

// Finds the friend's final net only in saved completed games where both people bought in.
export async function fetchSharedSessions(friendUid, sessions) {
  const rows = await Promise.all(sessions.filter(session => session.status === 'complete' && session.totalBuyIn > 0).map(async session => {
    const snapshot = await getDoc(doc(db, 'games', session.gameCode, 'players', friendUid));
    if (!snapshot.exists() || !(snapshot.data().totalBuyIn > 0)) return null;
    const player = snapshot.data();
    return { ...session, friendNet: player.stack - player.totalBuyIn };
  }));
  return rows.filter(Boolean);
}
