import { updateProfile, linkWithCredential, EmailAuthProvider, signInWithEmailAndPassword, signOut, reauthenticateWithCredential } from 'firebase/auth';
import { doc, setDoc, writeBatch } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { callLaunchService } from './social';

// Uploads a locally-picked photo to Storage at a per-user path and returns its public download URL.
// The object name is exactly the uid (no file extension) — the Storage rule's {uid} wildcard matches a whole
// path segment, so appending ".jpg" here would make it fail the `request.auth.uid == uid` check.
export async function uploadAvatar(uid, localUri) {
  const response = await fetch(localUri);
  const blob = await response.blob();
  const photoRef = ref(storage, `profile-photos/${uid}`);
  await uploadBytes(photoRef, blob, { contentType: blob.type || 'image/jpeg' });
  return getDownloadURL(photoRef);
}

// Saves display name/photo to the current user's Auth profile and mirrors them to a Firestore users/{uid} doc,
// so a friends/leaderboard feature can later look up a player's profile outside the context of a shared game.
export async function saveProfile({ displayName, photoURL }) {
  const uid = auth.currentUser.uid;
  // No photo selection means keep the existing Auth photo; some Auth endpoints reject an explicit null photoURL.
  const updates = { displayName };
  if (typeof photoURL === 'string') updates.photoURL = photoURL;
  await updateProfile(auth.currentUser, updates);
  await syncPublicProfile(auth.currentUser);
}

// Upgrades the current anonymous session in place to a permanent email/password account, preserving its uid.
// Throws Firebase's typed errors (e.g. auth/email-already-in-use) for the caller to branch on. Marks the user's
// Firestore doc with hasAccount:true — this (not mere users/{uid} doc existence) is what gates friends/leaderboard,
// since saveProfile() can create that doc for anonymous users too.
export async function linkAnonymousAccount(email, password) {
  const credential = EmailAuthProvider.credential(email, password);
  const result = await linkWithCredential(auth.currentUser, credential);
  await syncPublicProfile(result.user);
  return result;
}

// Signs in to an existing permanent account, switching away from the current session's uid.
export async function signInWithEmail(email, password) {
  const { unregisterCurrentPushDevice } = await import('./notifications');
  await unregisterCurrentPushDevice();
  const result = await signInWithEmailAndPassword(auth, email, password);
  await syncPublicProfile(result.user);
  return result;
}

// Signs out of a permanent account. Only ever call this for a non-anonymous user — signing out an anonymous
// session discards that identity for good, since the next launch mints a brand-new anonymous uid.
export async function signOutUser() {
  const { unregisterCurrentPushDevice } = await import('./notifications');
  await unregisterCurrentPushDevice();
  return signOut(auth);
}

// Mirrors only public identity fields separately from private lifetime financial data.
export async function syncPublicProfile(user) {
  const fields = { displayName: user.displayName || '', photoURL: user.photoURL || null, hasAccount: !user.isAnonymous };
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', user.uid), fields, { merge: true });
  batch.set(doc(db, 'publicProfiles', user.uid), fields);
  await batch.commit();
}

// Reconfirms the password and deletes account data through the trusted backend while retaining anonymous shared table records.
export async function deleteCurrentAccount(password) {
  const user=auth.currentUser;
  if(!user || user.isAnonymous)throw new Error('Sign in to the account you want to delete.');
  if(!password)throw new Error('Enter your current password.');
  await reauthenticateWithCredential(user,EmailAuthProvider.credential(user.email,password));
  await user.getIdToken(true);
  await callLaunchService('deleteChipTallyAccount',{});
  await AsyncStorage.multiRemove([`chiptally:sessions:${user.uid}`,'chiptally:pushRegistration']);
  await signOut(auth);
}
