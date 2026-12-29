import {
  collection, deleteDoc, deleteField, doc, getDocFromServer, getDocsFromServer, query, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { deleteObject, ref } from 'firebase/storage';
import { db, storage } from '../firebase';
import { listMyFriendships } from './friendships';
import { fetchMySessions } from './sessions';
import { leaveGroup } from './social';

// Firestore accepts at most 500 writes in one batch.
const BATCH_SIZE = 400;

// Removes a person's private data from their own phone; the caller deletes the sign-in afterwards. Shared games keep
// their chip records so other players' totals still balance. Every step can safely run again, and the list of games
// goes last, so an interrupted deletion can simply be retried.
export async function deleteAccountData(user) {
  const { uid } = user;
  const [sessions, hosted] = await Promise.all([
    fetchMySessions(uid),
    getDocsFromServer(query(collection(db, 'games'), where('hostUid', '==', uid))),
  ]);
  if (hosted.docs.some((game) => game.data().status !== 'complete')
    || sessions.some((session) => session.status !== 'complete' && session.totalBuyIn > 0)) {
    throw new Error('Finish your open games before deleting your account. Your table still needs its chip records.');
  }

  await Promise.all(sessions.map(({ gameCode }) => updateDoc(doc(db, 'games', gameCode, 'players', uid), {
    displayName: 'Deleted player', photoURL: null, accountUid: deleteField(), accountDeleted: true,
  })));
  await Promise.all((await listMyFriendships(uid)).map(({ id }) => deleteDoc(doc(db, 'friendships', id))));
  const groups = await getDocsFromServer(query(collection(db, 'groups'), where('members', 'array-contains', uid)));
  for (const group of groups.docs) await leaveGroup(group.id, uid);
  for (const field of ['senderUid', 'recipientUid']) {
    const invitations = await getDocsFromServer(query(collection(db, 'invitations'), where(field, '==', uid)));
    await Promise.all(invitations.docs.map((invitation) => deleteDoc(invitation.ref)));
  }
  if (user.photoURL) {
    await deleteObject(ref(storage, `profile-photos/${uid}`)).catch((error) => {
      if (error.code !== 'storage/object-not-found') throw error;
    });
  }

  const userRef = doc(db, 'users', uid);
  const [account, results, links] = await Promise.all([
    getDocFromServer(userRef),
    getDocsFromServer(collection(userRef, 'sessionResults')),
    getDocsFromServer(collection(userRef, 'sessionLinks')),
  ]);
  const friendCode = account.data()?.friendCode;
  if (friendCode) await deleteDoc(doc(db, 'friendCodes', friendCode));
  // Saved results can only go together with, or after, the lifetime total they add up to.
  const refs = [userRef, doc(db, 'publicProfiles', uid), ...results.docs.map((d) => d.ref), ...links.docs.map((d) => d.ref)];
  for (let i = 0; i < refs.length; i += BATCH_SIZE) {
    const batch = writeBatch(db);
    refs.slice(i, i + BATCH_SIZE).forEach((target) => batch.delete(target));
    await batch.commit();
  }
}
