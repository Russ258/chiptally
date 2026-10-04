import { doc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
import { validateChipAmount } from './amounts';
import { buildPlayerDoc } from './players';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Generates an ambiguity-free four-character game code.
function generateRandomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return code;
}

// Atomically reserves a game code and creates both the game and its host membership.
export async function createGameWithCode(uid, settings, hostPlayer) {
  if (!Number.isInteger(settings.seatCount) || settings.seatCount < 2 || settings.seatCount > 9) throw new Error('Choose 2–9 seats.');
  for (const key of ['smallBlind','bigBlind','defaultBuyIn']) validateChipAmount(settings[key]);
  if (settings.bigBlind <= settings.smallBlind) throw new Error('Big blind must exceed small blind.');
  if (settings.straddleEnabled) {
    validateChipAmount(settings.straddleAmount);
    if (settings.straddleAmount < settings.bigBlind * 2) throw new Error('Straddle must be at least twice the big blind.');
  }
  if (!Array.isArray(settings.chipDenominations) || !settings.chipDenominations.length) throw new Error('Choose at least one chip denomination.');
  settings.chipDenominations.forEach((value) => validateChipAmount(value));
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = generateRandomCode();
    const reserved = await runTransaction(db, async (tx) => {
      const gameRef = doc(db, 'games', code);
      if ((await tx.get(gameRef)).exists()) return false;
      tx.set(gameRef, { ...settings, hostUid: uid, rosterVersion: 0, stateVersion: 0 });
      tx.set(doc(db, 'games', code, 'players', uid), { ...hostPlayer, accountUid: uid });
      return true;
    });
    if (reserved) return code;
  }
  throw new Error('Could not reserve a game code — try again.');
}

// Creates or restores the caller's membership without overwriting their stored chips or joining a finished game as a new player.
export async function joinGameByCode(gameCode, uid, displayName, photoURL) {
  const code = gameCode.trim().toUpperCase();
  if (!/^[A-Z2-9]{4}$/.test(code)) throw new Error('Enter a four-character game code.');
  if (!displayName.trim()) throw new Error('Enter your name.');
  return runTransaction(db, async (tx) => {
    const [gameSnap, playerSnap] = await Promise.all([tx.get(doc(db,'games',code)),tx.get(doc(db,'games',code,'players',uid))]);
    if (!gameSnap.exists()) throw new Error('No game exists with that code.');
    const game = gameSnap.data();
    if (game.status === 'complete') {
      if (!playerSnap.exists()) throw new Error('This game has already ended.');
      return 'complete';
    }
    const ref = doc(db,'games',code,'players',uid);
    if (!playerSnap.exists()) tx.set(ref,buildPlayerDoc(displayName.trim(),{photoURL:photoURL || null,accountUid:uid}));
    else if (playerSnap.data().displayName !== displayName.trim()) tx.update(ref,{displayName:displayName.trim()});
    return game.status;
  });
}
