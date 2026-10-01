import {
  doc, getDoc, setDoc, runTransaction, updateDoc, deleteDoc, collection, query, where, getDocs, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';

// Builds the deterministic friendship doc id for a pair of uids — sorted so either order produces the same id,
// which is what lets a duplicate request just hit the same doc instead of creating a second parallel one.
function friendshipId(uidA, uidB) {
  return [uidA, uidB].sort().join('_');
}

// Fetches every friendship doc (pending or accepted, either direction) this uid is a member of, in one query.
// Callers split pending/accepted and requester/invitee client-side rather than filtering server-side, since that
// would need a composite index for no real benefit at friend-list scale.
export async function listMyFriendships(uid) {
  const q = query(collection(db, 'friendships'), where('members', 'array-contains', uid));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

// Sends a friend request, no-op if any relationship (pending or accepted) already exists between this pair.
export async function sendFriendRequest(myUid, otherUid) {
  const id = friendshipId(myUid, otherUid);
  const ref = doc(db, 'friendships', id);
  return runTransaction(db, async (tx) => {
    const existing = await tx.get(ref);
    if (existing.exists()) return false;
    tx.set(ref, { members: [myUid, otherUid].sort(), requestedBy: myUid, status: 'pending', createdAt: serverTimestamp() });
    return true;
  });
}

// Accepts (only the invitee may call this — enforced by security rules) or declines (deletes) a pending request.
export async function respondToFriendRequest(friendshipDocId, accept) {
  const ref = doc(db, 'friendships', friendshipDocId);
  if (accept) {
    await updateDoc(ref, { status: 'accepted' });
  } else {
    await deleteDoc(ref);
  }
}

// Removes an accepted friendship (unfriend) — deleting frees the deterministic id for a future re-request.
export async function removeFriendship(friendshipDocId) {
  await deleteDoc(doc(db, 'friendships', friendshipDocId));
}
