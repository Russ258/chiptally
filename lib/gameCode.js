import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // excludes ambiguous 0/O/1/I

// Generates a random 4-character uppercase game code from an ambiguity-free alphabet.
function generateRandomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return code;
}

// Generates a random game code and retries until it finds one not already used by an existing game.
export async function generateUniqueGameCode() {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = generateRandomCode();
    const snap = await getDoc(doc(db, 'games', code));
    if (!snap.exists()) return code;
  }
  throw new Error('Could not generate a unique game code, please try again.');
}
