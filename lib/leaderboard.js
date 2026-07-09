import { doc, getDoc, runTransaction, increment, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { listMyFriendships } from './friendships';

// Records one player's result for one completed session, exactly once. Called unconditionally for every uid
// (anonymous sessions included) — gating this on having a real account would permanently lose history for anyone
// who upgrades mid-way through their poker-tracking life, since nothing would have been written for their earlier
// games. The idempotency check (via the deterministic gameCode-keyed doc) makes this safe to call on every mount.
export async function recordSessionResult(gameCode, uid, { net, totalBuyIn, finalStack }) {
  const resultRef = doc(db, 'users', uid, 'sessionResults', gameCode);
  await runTransaction(db, async (tx) => {
    const existing = await tx.get(resultRef);
    if (existing.exists()) return;
    tx.set(resultRef, { net, totalBuyIn, finalStack, gameCode, endedAt: serverTimestamp() });
    tx.set(doc(db, 'users', uid), { totalNet: increment(net) }, { merge: true });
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
