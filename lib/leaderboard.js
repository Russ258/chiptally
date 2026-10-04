import { doc, getDoc, runTransaction, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { listMyFriendships } from './friendships';
import { validateChipAmount } from './amounts';

// Records one player's result for one completed session, exactly once. Called unconditionally for every uid
// (anonymous sessions included) — gating this on having a real account would permanently lose history for anyone
// who upgrades mid-way through their poker-tracking life, since nothing would have been written for their earlier
// games. The idempotency check (via the deterministic gameCode-keyed doc) makes this safe to call on every mount.
export async function recordSessionResult(gameCode, uid) {
  const resultRef = doc(db, 'users', uid, 'sessionResults', gameCode);
  await runTransaction(db, async (tx) => {
    const [gameSnap, playerSnap, existing] = await Promise.all([
      tx.get(doc(db, 'games', gameCode)), tx.get(doc(db, 'games', gameCode, 'players', uid)), tx.get(resultRef),
    ]);
    if (!gameSnap.exists() || !playerSnap.exists()) throw new Error('Game or player not found.');
    const game = gameSnap.data();
    if (game.status !== 'complete' || game.pot !== 0 || game.currentStreet || game.currentTurnSeatIndex != null) {
      throw new Error('Results can only be saved after the session has ended.');
    }
    const { totalBuyIn, stack: finalStack } = playerSnap.data();
    validateChipAmount(totalBuyIn, { allowZero: true, label: 'Buy-in' });
    validateChipAmount(finalStack, { allowZero: true, label: 'Final stack' });
    const net = finalStack - totalBuyIn;
    const previous = existing.exists() ? existing.data() : null;
    if (previous && previous.net === net && previous.totalBuyIn === totalBuyIn && previous.finalStack === finalStack) return;
    // Repair any legacy prematurely recorded result by applying only the difference to the lifetime total.
    const previousNet = previous?.net || 0;
    tx.set(resultRef, { net, totalBuyIn, finalStack, gameCode, endedAt: game.endedAt || game.updatedAt || serverTimestamp() });
    tx.set(doc(db, 'users', uid), { totalNet: increment(net - previousNet), lastResultGameCode: gameCode }, { merge: true });
  });
}

// Builds the friends leaderboard: your own totals plus every accepted friend's, ranked by lifetime net descending.
export async function fetchFriendsLeaderboard(uid) {
  const friendships = await listMyFriendships(uid);
  const friendUids = friendships
    .filter((f) => f.status === 'accepted')
    .map((f) => f.members.find((m) => m !== uid));

  const uids = [uid, ...friendUids];
  const entries = await Promise.all(
    uids.map(async (id) => {
      const snap = await getDoc(doc(db, 'users', id));
      const data = snap.data() || {};
      return {
        uid: id,
        displayName: data.displayName || 'Unknown',
        photoURL: data.photoURL || null,
        totalNet: data.totalNet || 0,
        isMe: id === uid,
      };
    })
  );

  return entries.sort((a, b) => b.totalNet - a.totalNet);
}
