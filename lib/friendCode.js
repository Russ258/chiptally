import { doc, getDoc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Generates an ambiguity-free four-character friend code.
function generateRandomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return code;
}

// Reserves a user's existing or newly generated friend code atomically so simultaneous users cannot share it.
export async function ensureFriendCode(uid) {
  const userRef = doc(db,'users',uid);
  for (let attempt=0; attempt<20; attempt++) {
    const candidate = generateRandomCode();
    const code = await runTransaction(db,async (tx) => {
      const userSnap = await tx.get(userRef);
      const existing = userSnap.data()?.friendCode;
      const chosen = attempt === 0 && existing ? existing : candidate;
      const codeRef = doc(db,'friendCodes',chosen);
      const reservation = await tx.get(codeRef);
      if (reservation.exists() && reservation.data().uid !== uid) return null;
      tx.set(codeRef,{uid});
      tx.set(userRef,{friendCode:chosen},{merge:true});
      return chosen;
    });
    if (code) return code;
  }
  throw new Error('Could not reserve a friend code — try again.');
}

// Looks up a public code reservation without exposing the user's private lifetime financial data.
export async function findUidByFriendCode(code) {
  const normalized=code.trim().toUpperCase();
  if (!/^[A-Z2-9]{4}$/.test(normalized)) throw new Error('Enter a four-character friend code.');
  const snap=await getDoc(doc(db,'friendCodes',normalized));
  return snap.exists() ? snap.data().uid : null;
}
