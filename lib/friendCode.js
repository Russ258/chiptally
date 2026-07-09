import { doc, getDoc, setDoc, collection, query, where, limit, getDocs } from 'firebase/firestore';
import { db } from '../firebase';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // excludes ambiguous 0/O/1/I, same as game codes

// Generates a random 4-character uppercase code from an ambiguity-free alphabet.
function generateRandomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return code;
}

// Generates a random friend code and retries until it finds one not already used by another user.
async function generateUniqueFriendCode() {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = generateRandomCode();
    const q = query(collection(db, 'users'), where('friendCode', '==', code), limit(1));
    const snap = await getDocs(q);
    if (snap.empty) return code;
  }
  throw new Error('Could not generate a unique friend code, please try again.');
}

// Returns the user's existing friend code, generating and storing one on first use.
export async function ensureFriendCode(uid) {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  const existing = snap.data()?.friendCode;
  if (existing) return existing;

  const code = await generateUniqueFriendCode();
  await setDoc(ref, { friendCode: code }, { merge: true });
  return code;
}

// Looks up a user by their friend code. Returns the uid, or null if no such code exists.
export async function findUidByFriendCode(code) {
  const q = query(collection(db, 'users'), where('friendCode', '==', code.trim().toUpperCase()), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return snap.docs[0].id;
}
