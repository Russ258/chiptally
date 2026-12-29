jest.mock('firebase/firestore', () => require('../test/memoryFirestore').memoryFirestore);
jest.mock('../firebase', () => ({ db: {}, auth: { currentUser: { uid: 'a' } } }));
import { seedDocuments, readDocument, allDocuments, loseNextReply, denyNextConflict } from '../test/memoryFirestore';
import { auth } from '../firebase';
import { startHand, submitAction, advanceStreet, awardPot, undoLastAction, leaveGame, claimSeat, addGuestPlayer,
  swapSeats, rebuy, requestRebuy, approveRebuy, denyRebuy, endSession, setBreak, setPaymentMark } from './firestoreTransactions';
import { recordSessionResult } from './leaderboard';
import { captureGameState, checkChipConservation } from './pokerLogic';

const gamePath = 'games/TEST';

// Seeds seated players and their seat locks for a normal cash-game fixture.
function setup(stacks = [100, 100], overrides = {}) {
  auth.currentUser = { uid: 'a' };
  const documents = { [gamePath]: { hostUid: 'a', status: 'lobby', seatCount: Math.max(2, stacks.length), smallBlind: 1, bigBlind: 2,
    currentHandNumber: 0, currentTurnSeatIndex: null, currentStreet: null, currentBetToMatch: 0,
    lastAggressorSeatIndex: null, dealerSeatIndex: null, pot: 0, ...overrides } };
  stacks.forEach((stack, seatIndex) => {
    const id = String.fromCharCode(97 + seatIndex);
    documents[`${gamePath}/players/${id}`] = { displayName: id, seatIndex, stack, totalBuyIn: stack,
      handContribution: 0, currentStreetBet: 0, isActive: true, isFolded: false, isAllIn: false, hasActedThisStreet: false };
    documents[`${gamePath}/seats/${seatIndex}`] = { uid: id };
  });
  seedDocuments(documents);
}

// Returns the current game document.
function game() { return readDocument(gamePath); }

// Returns the current state of one player.
function player(id) { return { id, ...readDocument(`${gamePath}/players/${id}`) }; }

// Checks that every chip remains in a stack or the pot, including departed players' frozen balances.
function expectConserved() {
  const players = Object.entries(allDocuments()).filter(([path]) => path.startsWith(`${gamePath}/players/`)).map(([, data]) => data);
  expect(checkChipConservation(game(), players)).toBe(true);
}

beforeEach(() => setup());

describe('hand and roster transaction regressions', () => {
  // A duplicated Deal tap must not discard the blinds already in the first hand's pot.
  test('rejects a repeated and concurrent deal without losing chips', async () => {
    const state = captureGameState(game());
    const outcomes = await Promise.allSettled([startHand('TEST', ['a', 'b'], state), startHand('TEST', ['a', 'b'], state)]);
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(game().currentHandNumber).toBe(1);
    expectConserved();
    await expect(startHand('TEST', ['a', 'b'])).rejects.toThrow('hand is in progress');
  });
  // Players who post their whole stacks as blinds must still be able to run out the board.
  test('closes opening betting when both blinds are all-in', async () => {
    setup([1, 2]);
    await startHand('TEST', ['a', 'b']);
    expect(game().currentTurnSeatIndex).toBeNull();
    await advanceStreet('TEST', ['a', 'b']);
    expect(game().currentStreet).toBe('river');
    await awardPot('TEST', [{ winnerIds: ['a'] }, { winnerIds: ['b'] }], ['a', 'b']);
    expectConserved();
  });
  // A dealer whose small blind is all-in must not be assigned an impossible opening action.
  test('skips an all-in small blind while preserving the big blind closing option', async () => {
    setup([1, 100]);
    await startHand('TEST', ['a', 'b']);
    expect(game().currentTurnSeatIndex).toBeNull();
    expectConserved();
  });
  // A posted short big blind below the small blind must not produce a negative call or rejected check.
  test('uses the highest actual blind and never calls a negative amount', async () => {
    setup([100, 1], { smallBlind: 2, bigBlind: 4 });
    await startHand('TEST', ['a', 'b']);
    expect(game().currentBetToMatch).toBe(2);
    expect(game().currentTurnSeatIndex).toBeNull();
    expect(player('a').stack).toBe(98);
    expectConserved();
  });
  // The host can undo a fold-out, but only before anybody leaves or buys back in.
  test('undo restores a fold-out and its balances', async () => {
    await startHand('TEST', ['a', 'b']);
    await submitAction('TEST', 'a', 'a', 'fold', null, ['a', 'b']);
    await undoLastAction('TEST');
    expect(game().pot).toBe(3);
    expect(player('b').stack).toBe(98);
    expectConserved();
  });
  test('leaving retires the fold-out undo and freezes the player balance', async () => {
    await startHand('TEST', ['a', 'b']);
    await submitAction('TEST', 'a', 'a', 'fold', null, ['a', 'b']);
    await leaveGame('TEST', 'b');
    await expect(undoLastAction('TEST')).rejects.toThrow('Nothing to undo');
    expect(player('b').seatIndex).toBeNull();
    expect(player('b').stack).toBe(101);
    expect(player('b').handContribution).toBe(0);
    expectConserved();
  });
  test('reads seat locks rather than trusting a stale participant list', async () => {
    setup([100, 100, 100]);
    await startHand('TEST', ['a', 'b']);
    expect(game().handPlayerIds).toEqual(expect.arrayContaining(['a', 'b', 'c']));
    expect(player('c').currentStreetBet).toBe(2);
    expectConserved();
  });
  test('rejects a late seat claim and an out-of-range seat', async () => {
    const docs = allDocuments();
    docs[`${gamePath}/players/c`] = { ...player('a'), seatIndex: null, stack: 0, totalBuyIn: 0 };
    seedDocuments(docs);
    await expect(claimSeat('TEST', 'c', 2, 100)).rejects.toThrow('valid seat');
    await startHand('TEST', ['a', 'b']);
    await expect(claimSeat('TEST', 'c', 0, 100)).rejects.toThrow('hand is in progress');
    expectConserved();
  });
  test('concurrent claims cannot seat the same person twice or occupy one seat twice', async () => {
    setup([100, 100], { seatCount: 4 });
    const docs = allDocuments();
    docs[`${gamePath}/players/c`] = { ...player('a'), seatIndex: null, stack: 0, totalBuyIn: 0 };
    seedDocuments(docs);
    const outcomes = await Promise.allSettled([claimSeat('TEST', 'c', 2, 100), claimSeat('TEST', 'c', 3, 100)]);
    expect(outcomes.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(player('c').totalBuyIn).toBe(100);
    expectConserved();
  });
  test('rejects lobby rearrangements after the game starts', async () => {
    await startHand('TEST', ['a', 'b']);
    await expect(swapSeats('TEST', 'a', 0, 1, 'b')).rejects.toThrow();
  });
  test('swaps both player documents and lock owners in the lobby', async () => {
    await swapSeats('TEST', 'a', 0, 1, 'b');
    expect(player('a').seatIndex).toBe(1);
    expect(readDocument(`${gamePath}/seats/1`).uid).toBe('a');
    expect(readDocument(`${gamePath}/seats/0`).uid).toBe('b');
  });
  test('rejects stale source-seat selections', async () => {
    await swapSeats('TEST', 'a', 0, 1, 'b');
    await expect(swapSeats('TEST', 'a', 0, 1, 'b')).rejects.toThrow('Seating changed');
  });
  test('blocks guest additions during a hand and deals around breaks', async () => {
    await setBreak('TEST', true);
    await expect(startHand('TEST', ['a', 'b'])).rejects.toThrow('Resume');
    await setBreak('TEST', false);
    await startHand('TEST', ['a', 'b']);
    await expect(addGuestPlayer('TEST', 0, 'Guest', 100)).rejects.toThrow('hand is in progress');
    await expect(endSession('TEST')).rejects.toThrow('hand is in progress');
  });
  test('blocks undo, dealing, and rebuys after completion', async () => {
    await endSession('TEST');
    await expect(startHand('TEST', ['a', 'b'])).rejects.toThrow('ended');
    await expect(rebuy('TEST', 'a', 10)).rejects.toThrow('ended');
    await expect(undoLastAction('TEST')).rejects.toThrow('ended');
  });
  // A split showdown with an odd chip can be corrected without paying either winner twice.
  test('undo restores the full river and retracts exactly one award before a corrected payout', async () => {
    setup([5, 5, 5], { status: 'active', currentStreet: 'river', pot: 15, dealerSeatIndex: 0, currentBetToMatch: 5 });
    const ids = ['a', 'b', 'c'];
    const docs = allDocuments();
    for (const id of ids) Object.assign(docs[`${gamePath}/players/${id}`], {
      stack: 0, currentStreetBet: 5, handContribution: 5, isAllIn: true, lastActedBet: 5,
    });
    seedDocuments(docs);
    const before = ids.map(player);
    const stale = captureGameState(game());
    await awardPot('TEST', [{ winnerIds: ['a', 'b'], remainderSeatOverride: 0 }], ids, stale);
    expect(ids.map(id => player(id).stack)).toEqual([8, 7, 0]);
    expectConserved();
    const [awardId] = game().undoSnapshot.actionIds;
    expect(readDocument(`${gamePath}/actions/${awardId}`).type).toBe('pot_awarded');
    await expect(undoLastAction('TEST', stale)).rejects.toThrow('game changed');
    await undoLastAction('TEST', captureGameState(game()));
    expect(game()).toMatchObject({ pot: 15, currentStreet: 'river', undoSnapshot: null });
    expect(ids.map(player)).toEqual(before);
    expect(Object.values(allDocuments())).toContainEqual(expect.objectContaining({
      type: 'action_undone', undoneActionIds: [awardId],
    }));
    expectConserved();
    await expect(undoLastAction('TEST')).rejects.toThrow('Nothing to undo');
    await awardPot('TEST', [{ winnerIds: ['c'] }], ids, captureGameState(game()));
    expect(ids.map(id => player(id).stack)).toEqual([0, 0, 15]);
    expectConserved();
    await rebuy('TEST', 'a', 10);
    await expect(undoLastAction('TEST')).rejects.toThrow('Nothing to undo');
    expectConserved();
  });
  // Showdown is only legal once river betting is over, regardless of what a stale button shows.
  test('cannot award an open river or an earlier street', async () => {
    setup([100,100], { status:'active', currentStreet:'river', currentTurnSeatIndex:0, pot:20 });
    await expect(awardPot('TEST', [{ winnerIds:['a'] }], ['a','b'])).rejects.toThrow('Betting must be complete');
    setup([100,100], { status:'active', currentStreet:'flop', currentTurnSeatIndex:null, pot:20 });
    await expect(awardPot('TEST', [{ winnerIds:['a'] }], ['a','b'])).rejects.toThrow('Betting must be complete');
  });
});

describe('rebuy and final-result regressions', () => {
  test('validates amounts at the transaction boundary', async () => {
    for (const amount of [-1, 0, 0.5, NaN, Infinity]) await expect(rebuy('TEST', 'a', amount)).rejects.toThrow();
    expectConserved();
  });
  test('retires undo when approved chips are added', async () => {
    await startHand('TEST', ['a','b']);
    await submitAction('TEST','a','a','fold',null,['a','b']);
    await rebuy('TEST','a',50);
    expect(game().undoSnapshot).toBeNull();
    expectConserved();
  });
  test('creates one pending request and approves it once', async () => {
    await Promise.all([requestRebuy('TEST','b','b',10), requestRebuy('TEST','b','b',10)]);
    await Promise.all([approveRebuy('TEST','b'), approveRebuy('TEST','b')]);
    expect(player('b').stack).toBe(110);
    expect(player('b').totalBuyIn).toBe(110);
    await denyRebuy('TEST','b');
    expect(readDocument(`${gamePath}/rebuyRequests/b`).status).toBe('approved');
    expectConserved();
  });
  // An early settlement link must never record a result that becomes permanent before the game ends.
  test('rejects unfinished results and derives completed balances from the game', async () => {
    await expect(recordSessionResult('TEST','a',{ net:999 })).rejects.toThrow('after the session');
    expect(readDocument('users/a/sessionResults/TEST')).toBeUndefined();
    await startHand('TEST',['a','b']);
    await submitAction('TEST','a','a','fold',null,['a','b']);
    await endSession('TEST');
    await Promise.all([recordSessionResult('TEST','a'), recordSessionResult('TEST','a')]);
    expect(readDocument('users/a/sessionResults/TEST').net).toBe(-1);
    expect(readDocument('users/a').totalNet).toBe(-1);
  });
  test('repairs a premature legacy result by only the delta', async () => {
    setup([100,100], { status:'complete' });
    const docs = allDocuments();
    docs['users/a'] = { totalNet:9 };
    docs['users/a/sessionResults/TEST'] = { net:9, totalBuyIn:100, finalStack:109 };
    seedDocuments(docs);
    await recordSessionResult('TEST','a');
    await recordSessionResult('TEST','a');
    expect(readDocument('users/a').totalNet).toBe(0);
    expect(readDocument('users/a/sessionResults/TEST').net).toBe(0);
  });
});

describe('short-all-in transaction regressions', () => {
  // A full raise of forty must remain the minimum raise increment after a five-chip all-in increase.
  test('keeps the full raise size and restricts previously acting players', async () => {
    setup([200,55,200], { status:'active', currentStreet:'flop', currentTurnSeatIndex:1, currentBetToMatch:50, lastRaiseSize:40, pot:150, currentHandNumber:1 });
    const docs = allDocuments();
    for (const id of ['a','b','c']) Object.assign(docs[`${gamePath}/players/${id}`], {stack:player(id).stack-50,handContribution:50,currentStreetBet:50,hasActedThisStreet:id!=='b',lastActedBet:id==='b'?null:50});
    seedDocuments(docs);
    await submitAction('TEST','b','b','allin',null,['a','b','c']);
    expect(game().lastRaiseSize).toBe(40);
    expect(game().currentBetToMatch).toBe(55);
    await expect(submitAction('TEST','c','c','raise',95,['a','b','c'])).rejects.toThrow('not reopened');
    await submitAction('TEST','c','c','call',null,['a','b','c']);
    expectConserved();
  });
  // A player who has not acted may raise a short all-in, but must still use the last full raise increment.
  test('enforces the unchanged minimum for a player who has not acted', async () => {
    setup([200,55,200], { status:'active', currentStreet:'flop', currentTurnSeatIndex:1, currentBetToMatch:50, lastRaiseSize:40, pot:150, currentHandNumber:1 });
    const docs=allDocuments();
    for (const id of ['a','b','c']) Object.assign(docs[`${gamePath}/players/${id}`], {stack:player(id).stack-50,handContribution:50,currentStreetBet:50,hasActedThisStreet:id==='a',lastActedBet:id==='a'?50:null});
    seedDocuments(docs);
    await submitAction('TEST','b','b','allin',null,['a','b','c']);
    await expect(submitAction('TEST','c','c','raise',60,['a','b','c'])).rejects.toThrow('at least $95');
    await submitAction('TEST','c','c','raise',95,['a','b','c']);
    expectConserved();
  });
  // Several incomplete all-ins can cumulatively reopen betting without shrinking the full raise size.
  test('cumulative short all-ins reopen raising for the original bettor', async () => {
    setup([200,65,90], { status:'active', currentStreet:'flop', currentTurnSeatIndex:1, currentBetToMatch:50, lastRaiseSize:40, pot:150, currentHandNumber:1 });
    const docs=allDocuments();
    for (const id of ['a','b','c']) Object.assign(docs[`${gamePath}/players/${id}`], {stack:player(id).stack-50,handContribution:50,currentStreetBet:50,hasActedThisStreet:id==='a',lastActedBet:id==='a'?50:null});
    seedDocuments(docs);
    await submitAction('TEST','b','b','allin',null,['a','b','c']);
    await submitAction('TEST','c','c','allin',null,['a','b','c']);
    expect(game().lastRaiseSize).toBe(40);
    await submitAction('TEST','a','a','raise',130,['a','b','c']);
    expectConserved();
  });
});

describe('dropped connections and simultaneous devices', () => {
  const logged = type => Object.values(allDocuments()).filter(entry => entry.type === type);

  // Wi-Fi dropped as a call went through: the chips moved, but the caller was told "Action failed".
  test('an action whose reply is lost succeeds once at every step of a hand', async () => {
    const ids = ['a', 'b'];
    const step = async action => {
      loseNextReply();
      await action(captureGameState(game()));
      expectConserved();
    };
    await step(state => startHand('TEST', ids, state));
    expect(game().currentHandNumber).toBe(1);
    await step(state => submitAction('TEST', 'a', 'a', 'call', null, ids, state));
    expect(player('a').stack).toBe(98);
    expect(logged('call')).toHaveLength(1);
    await step(state => undoLastAction('TEST', state));
    expect(player('a').stack).toBe(99);
    await submitAction('TEST', 'a', 'a', 'call', null, ids);
    await submitAction('TEST', 'a', 'b', 'check', null, ids);
    for (const street of ['flop', 'turn', 'river']) {
      await step(state => advanceStreet('TEST', ids, state));
      expect(game().currentStreet).toBe(street);
      while (game().currentTurnSeatIndex != null) {
        await submitAction('TEST', 'a', ids[game().currentTurnSeatIndex], 'check', null, ids);
      }
    }
    await step(state => awardPot('TEST', [{ winnerIds: ['a'] }], ids, state));
    expect(player('a').stack).toBe(102);
    // Without a revision to compare, a blind retry would have added these chips twice.
    await step(() => rebuy('TEST', 'b', 50));
    expect(player('b')).toMatchObject({ stack: 148, totalBuyIn: 150 });
    expect(logged('rebuy')).toHaveLength(1);
  });
  // A genuine change by someone else must still be refused, even after a retry.
  test('a stale action is still rejected', async () => {
    const stale = captureGameState(game());
    await startHand('TEST', ['a', 'b'], stale);
    await expect(startHand('TEST', ['a', 'b'], stale)).rejects.toThrow('game changed');
  });
  // The host approved a rebuy on a phone and a tablet at once; the slower one showed a permissions error.
  test('the slower of two identical requests, approvals or endings finishes quietly and applies once', async () => {
    denyNextConflict();
    await Promise.all([requestRebuy('TEST', 'b', 'b', 25), requestRebuy('TEST', 'b', 'b', 25)]);
    denyNextConflict();
    await Promise.all([approveRebuy('TEST', 'b'), approveRebuy('TEST', 'b')]);
    expect(player('b')).toMatchObject({ stack: 125, totalBuyIn: 125 });
    expect(logged('rebuy')).toHaveLength(1);
    denyNextConflict();
    await Promise.all([endSession('TEST'), endSession('TEST')]);
    expect(game().status).toBe('complete');
  });
  // An unrelated change must not disguise a real refusal as success.
  test('a refusal is still reported while the request is pending', async () => {
    await requestRebuy('TEST', 'b', 'b', 25);
    denyNextConflict();
    const outcomes = await Promise.allSettled([rebuy('TEST', 'a', 10), approveRebuy('TEST', 'b')]);
    expect(outcomes[1]).toMatchObject({ status: 'rejected', reason: { code: 'permission-denied' } });
    expect(player('b').stack).toBe(100);
  });
});

describe('settled checklist', () => {
  const transfer = { from: 'b', to: 'a', amount: 1000, unit: 'cents' };
  const mark = () => readDocument(`${gamePath}/payments/cash:b~a`);

  // The host ticks off who has settled up; a double tap or a dropped reply must not flip it back or touch a stack.
  test('the host can settle and undo a transfer, repeats are harmless, and no chips move', async () => {
    await endSession('TEST');
    const balances = [player('a'), player('b')];
    loseNextReply();
    await setPaymentMark('TEST', 'a', transfer, true);
    await setPaymentMark('TEST', 'a', transfer, true);
    expect(mark()).toMatchObject({ ...transfer, paid: true, updatedBy: 'a' });
    await setPaymentMark('TEST', 'a', transfer, false);
    expect(mark().paid).toBe(false);
    expect([player('a'), player('b')]).toEqual(balances);
  });
  test('only the host can mark, and only after the session ends', async () => {
    await expect(setPaymentMark('TEST', 'a', transfer, true)).rejects.toThrow('End the session');
    await endSession('TEST');
    await expect(setPaymentMark('TEST', 'b', transfer, true)).rejects.toThrow('Only the host');
    expect(mark()).toBeUndefined();
  });
});
