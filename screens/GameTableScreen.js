import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Modal, TextInput, SafeAreaView, ScrollView, Platform,
} from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useLiveGame } from '../hooks/useLiveGame';
import LoadState from '../components/LoadState';
import { parseChipAmount, parseChipDenominations } from '../lib/amounts';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import Seat from '../components/Seat';
import PotDisplay from '../components/PotDisplay';
import ActionBar from '../components/ActionBar';
import AwardPotModal from '../components/AwardPotModal';
import { canStraddle, checkChipConservation, computeMinRaiseTotal, canPlayerRaise, captureGameState } from '../lib/pokerLogic';
import { DEFAULT_CHIP_DENOM_MULTIPLIERS } from '../lib/constants';
import {
  submitAction, advanceStreet, startHand, awardPot, rebuy, requestRebuy, approveRebuy, denyRebuy,
  claimSeat, leaveGame, setBreak, undoLastAction, endSession,
} from '../lib/firestoreTransactions';

// Computes the top-left position for seat `index` of `total`, arranged evenly around an ellipse centered in a
// container of the given size — flatter than tall (radiusY < radiusX) to suit a landscape phone. Returns the
// CARD's top-left corner (already offset by half its own size), not the raw point on the ellipse, so callers can
// position a card directly with no further transform math.
//
// Each seat sits at the center of its own slice of the circle (not a slice edge) and the whole ring is rotated
// 22° off vertical. Both choices exist to keep seats away from due-north/due-south: a card centered exactly above
// or below the pot has ~0 horizontal offset, so on a short landscape viewport (where the pot's own text stack
// already eats most of the vertical room) it has nowhere to go but straight into the pot — confirmed happening
// with 3 seated players on a 375px-tall viewport. Off the poles, a seat's horizontal offset gives it room to clear
// the pot even when clamped to the container's top/bottom edge.
function seatPosition(index, total, containerWidth, containerHeight, seatWidth, seatHeight) {
  const poleAvoidanceOffset = (22 * Math.PI) / 180;
  const angle = (2 * Math.PI * (index + 0.5)) / total - Math.PI / 2 + poleAvoidanceOffset;
  // Must match the `rail` style's inset percentages below (left/right: 6%, top/bottom: 0 — no vertical overflow,
  // so the rail can never poke past the body container into the header above or the button row below) so seats
  // sit centered ON the rail line instead of floating inside it — radiusX = (100% - 6% - 6%) / 2, radiusY = 100% / 2.
  const radiusX = containerWidth * 0.44;
  const radiusY = containerHeight * 0.5;
  const cx = containerWidth / 2;
  const cy = containerHeight / 2;
  const rawLeft = cx + radiusX * Math.cos(angle) - seatWidth / 2;
  const rawTop = cy + radiusY * Math.sin(angle) - seatHeight / 2;
  // Clamp fully inside the container — on a short landscape viewport a tall seat card positioned near the top/
  // bottom of the ellipse can otherwise get a negative offset and render partly or fully outside the visible
  // area (confirmed happening on a 375px-tall viewport with 3 seats at the 1.15x scale). Clamping means seats
  // bunch up slightly near the edges in that extreme case instead of disappearing.
  return {
    left: Math.max(0, Math.min(rawLeft, containerWidth - seatWidth)),
    top: Math.max(0, Math.min(rawTop, containerHeight - seatHeight)),
  };
}

// Formats a millisecond duration as a compact "1h 23m" / "23m" clock-reading for the header's session-length stat.
function formatElapsed(ms) {
  const totalMinutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export default function GameTableScreen({ route, navigation }) {
  const { gameCode } = route.params;
  const { user } = useAuth();
  const { theme } = useTheme();
  const { alert } = useDialog();
  const { game, players, error: loadError, retry: retryLoad } = useLiveGame(gameCode);
  const [awardModalVisible, setAwardModalVisible] = useState(false);
  const awardStateRef = useRef(null);
  const [rebuyModalVisible, setRebuyModalVisible] = useState(false);
  const [rebuyAmount, setRebuyAmount] = useState('');
  // Null means "rebuying myself" (the header Rebuy link); set to a guest player's id when the host long-presses
  // their seat, since a no-phone guest has no self-service Rebuy link of their own to tap.
  const [rebuyTargetId, setRebuyTargetId] = useState(null);
  const [rebuyRequests, setRebuyRequests] = useState([]);
  const [rebuyRequestsModalVisible, setRebuyRequestsModalVisible] = useState(false);
  const [joinSeatModalVisible, setJoinSeatModalVisible] = useState(false);
  const [joinSeatIndex, setJoinSeatIndex] = useState(null);
  const [joinBuyIn, setJoinBuyIn] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [requestError, setRequestError] = useState(null);
  const [requestAttempt, setRequestAttempt] = useState(0);
  const [bodySize, setBodySize] = useState({ width: 0, height: 0 });
  const [tableOrientation, setTableOrientation] = useState('landscape');

  // Loads the player's remembered table-orientation preference, if they've changed it before.
  useEffect(() => {
    AsyncStorage.getItem('chiptally-table-orientation').then((val) => {
      if (val === 'portrait') setTableOrientation('portrait');
    });
  }, []);

  // Locks the device to the player's preferred table orientation (landscape suits the wide seat ring by default,
  // but some people find portrait easier to hold one-handed), and releases it back to portrait on exit.
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const lock = tableOrientation === 'portrait'
      ? ScreenOrientation.OrientationLock.PORTRAIT_UP
      : ScreenOrientation.OrientationLock.LANDSCAPE;
    ScreenOrientation.lockAsync(lock).catch(() => {});
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, [tableOrientation]);

  // Flips the player's locked table orientation and remembers the choice for next time.
  const toggleTableOrientation = () => {
    const next = tableOrientation === 'landscape' ? 'portrait' : 'landscape';
    setTableOrientation(next);
    AsyncStorage.setItem('chiptally-table-orientation', next);
  };

  // A slow-ticking clock for the header's elapsed-time/hands-per-hour ambiance stat — 30s is plenty fresh for a
  // "how long have we been playing" readout and far cheaper than re-rendering every second.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!game) return undefined;
    const requestsRef = collection(db, 'games', gameCode, 'rebuyRequests');
    const source = game.hostUid === user.uid ? requestsRef : query(requestsRef, where('uid', '==', user.uid));
    const unsub = onSnapshot(source, (snap) => {
      setRebuyRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setRequestError(null);
    }, setRequestError);
    return unsub;
  }, [gameCode, game?.hostUid, user.uid, requestAttempt]);

  useEffect(() => {
    if (game?.status === 'complete') {
      navigation.replace('Settlement', { gameCode });
    }
  }, [game?.status]);

  useEffect(() => {
    if (game && players.length > 0 && game.currentTurnSeatIndex === null && !game.currentStreet) {
      if (!checkChipConservation(game, players)) {
        console.warn('[chiptally] chip conservation invariant failed', { pot: game.pot, players });
      }
    }
  }, [game, players]);

  const isHost = game?.hostUid === user.uid;
  const me = players.find((p) => p.id === user.uid);
  const rebuyTarget = rebuyTargetId ? players.find((p) => p.id === rebuyTargetId) : null;

  // A tactile nudge when the action bar first becomes usable (either it's genuinely your turn, or you're the host
  // standing in for a guest) — fires only on the transition into that state, not on every re-render while it's
  // already your turn (e.g. from an unrelated snapshot update elsewhere in the game doc).
  const wasActingRef = useRef(false);
  useEffect(() => {
    const turnPlayer = game?.currentTurnSeatIndex != null ? players.find((p) => p.seatIndex === game.currentTurnSeatIndex) : null;
    const canActNow = !!turnPlayer && !turnPlayer.isFolded && !turnPlayer.isAllIn
      && (turnPlayer.id === user.uid || (isHost && turnPlayer.id.startsWith('guest_')));
    if (canActNow && !wasActingRef.current) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    wasActingRef.current = canActNow;
  }, [game?.currentTurnSeatIndex, players, isHost, user.uid]);
  const seatedPlayers = useMemo(
    () => players.filter((p) => p.seatIndex != null).sort((a, b) => a.seatIndex - b.seatIndex),
    [players]
  );
  // Fewer players at the table means bigger seat cards, so a short-handed game fills the view as well as a full table does.
  // Kept modest (vs. the old horizontal-strip scale) because seats now orbit a centered pot on a short landscape
  // viewport — a seat sitting near the top/bottom of the ellipse must stay short enough to clear the pot display.
  const seatCountForScale = seatedPlayers.length;
  const seatScale = seatCountForScale <= 2 ? 1.05
    : seatCountForScale === 3 ? 1
    : seatCountForScale <= 6 ? 0.9
    : 0.75;
  // Rough card footprint at the current scale — used to center each seat on its computed ellipse point. Doesn't
  // need to be pixel-perfect (card height varies slightly with badges/tags), just close enough to look centered.
  // Base numbers match Seat.js's horizontal name-plate layout (wide, short) rather than the old vertical stack.
  // Capped by the actual measured container height as a defensive fallback: on a short landscape viewport, a card
  // scaled up for a small table could in principle be taller than the ellipse's vertical radius allows, which
  // would push its clamped position far enough toward center to visually collide with the pot display. The
  // name-plate layout is short enough that this cap rarely engages, but it's cheap insurance to keep.
  const uncappedSeatCardHeight = 56 * seatScale;
  const maxSeatCardHeight = bodySize.height > 0 ? bodySize.height * 0.4 : uncappedSeatCardHeight;
  const seatCardHeight = Math.min(uncappedSeatCardHeight, maxSeatCardHeight);
  const effectiveSeatScale = seatCardHeight / 56;
  const seatCardWidth = 165 * effectiveSeatScale;
  const seatedIds = useMemo(() => seatedPlayers.map((p) => p.id), [seatedPlayers]);
  const occupantOf = (seatIndex) => players.find((p) => p.seatIndex === seatIndex);

  // The chip leader crown only makes sense once there's more than one active player and stacks have actually
  // diverged. On a tie the badge goes to exactly one seat (lowest seat index, arbitrary but stable) rather than
  // to everyone level at the top — two or three seats all captioned "LEAD" says nobody is leading.
  const activePlayers = seatedPlayers.filter((p) => p.isActive);
  const activeStacks = activePlayers.map((p) => p.stack);
  const stacksVary = activeStacks.length > 1 && activeStacks.some((s) => s !== activeStacks[0]);
  const chipLeaderId = stacksVary
    ? activePlayers.reduce((best, p) => (p.stack > best.stack ? p : best), activePlayers[0]).id
    : null;

  if (loadError || !game) return <LoadState error={loadError} message="Loading game…" onRetry={retryLoad} onHome={() => navigation.navigate('Home')} />;

  const turnPlayer = game.currentTurnSeatIndex !== null ? occupantOf(game.currentTurnSeatIndex) : null;
  const isGuestTurn = !!turnPlayer && turnPlayer.id.startsWith('guest_');
  // The host stands in for guest (no-phone) players when it's their turn; everyone else only ever acts for themselves.
  const canActNow = !!turnPlayer && !turnPlayer.isFolded && !turnPlayer.isAllIn
    && (turnPlayer.id === user.uid || (isHost && isGuestTurn));
  const actingPlayer = canActNow ? turnPlayer : null;

  const toCall = actingPlayer ? Math.max(0, game.currentBetToMatch - actingPlayer.currentStreetBet) : 0;
  const expectedState = captureGameState(game);
  const raiseAllowed = canPlayerRaise(game, actingPlayer);
  const canCheck = toCall <= 0;
  const maxRaiseTotal = actingPlayer ? actingPlayer.currentStreetBet + actingPlayer.stack : 0;
  // True poker min-raise: the current bet plus the size of the biggest raise so far this street (or the big
  // blind, for an opening bet) — not just "double the bet", which undercounts once a street's seen a real raise.
  const minRaiseTotal = actingPlayer
    ? computeMinRaiseTotal(game.currentBetToMatch, game.lastRaiseSize, game.bigBlind, maxRaiseTotal) : 0;
  const iCanStraddle = !!actingPlayer && canStraddle(game, actingPlayer.seatIndex);
  // Games created before chip denominations existed won't have this field — fall back to multiples of the big
  // blind so old games still get a sensible set of quick-raise buttons instead of crashing on an undefined array.
  const chipDenominations = game.chipDenominations
    || DEFAULT_CHIP_DENOM_MULTIPLIERS.map((m) => m * game.bigBlind);

  const pendingRebuyRequests = rebuyRequests.filter((r) => r.status === 'pending');
  const myPendingRebuyRequest = pendingRebuyRequests.find((r) => r.uid === user.uid);
  // Mirrors the transaction-level no-add-ons-while-live guard: don't offer a Rebuy button that would only error.
  // Busted, folded, or unseated players keep the link even mid-hand — their rebuy is legal immediately.
  const liveInCurrentHand = !!game?.currentStreet && !!me && me.seatIndex !== null && me.isActive && !me.isFolded;

  // Session-length ambiance stats — cheap to derive since createdAt/currentHandNumber are already subscribed
  // fields, no separate actions-log listener needed. Hands/hour is hidden for the first few minutes of a session:
  // with only 1-2 hands played and very little elapsed time, the ratio swings wildly (e.g. "120/hr" off a single
  // hand in 30 seconds) and would read as a broken number rather than a useful one.
  const sessionElapsedMs = game.createdAt?.toMillis ? Math.max(0, now - game.createdAt.toMillis()) : 0;
  const handsPerHour = sessionElapsedMs >= 3 * 60000 && game.currentHandNumber > 0
    ? Math.round(game.currentHandNumber / (sessionElapsedMs / 3600000)) : null;

  const betweenHands = game.currentTurnSeatIndex === null && !game.currentStreet;
  const canAdvanceStreet = game.currentTurnSeatIndex === null && !!game.currentStreet && game.currentStreet !== 'river';
  const canAwardPot = game.currentTurnSeatIndex === null && game.currentStreet === 'river' && game.pot > 0;

  // Everyone left in the hand is all-in (or all but one is), so no further betting can happen — advanceStreet
  // already runs straight through to the river in a single transaction when this is true. The button was still
  // labelled "Next Street", which reads like another betting round is coming; it's really just dealing the rest
  // of the board out to a showdown.
  const liveInHand = seatedPlayers.filter((p) => p.isActive && !p.isFolded);
  const noMoreBettingPossible = !!game.currentStreet && liveInHand.filter((p) => !p.isAllIn).length <= 1;

  // What a player who can't act right now is actually waiting on. Without this the action bar simply vanished
  // and the screen sat there with no explanation — fine for the host, who has the buttons, but everyone else
  // just saw a table that had stopped responding.
  const hostHasControls = isHost && (betweenHands || canAdvanceStreet || canAwardPot);
  let waitingMessage = null;
  if (!actingPlayer && !hostHasControls && game.status === 'active') {
    if (turnPlayer) waitingMessage = `Waiting for ${turnPlayer.displayName}…`;
    else if (canAwardPot) waitingMessage = 'Showdown — waiting for the host to award the pot';
    else if (canAdvanceStreet) {
      waitingMessage = noMoreBettingPossible
        ? 'All-in — waiting for the host to run out the board'
        : 'Betting complete — waiting for the host to deal the next street';
    } else if (betweenHands) {
      // game.onBreak read directly: the `onBreak` const below this block hasn't been initialised yet.
      waitingMessage = game.onBreak
        ? 'On break — waiting for the host to resume'
        : 'Waiting for the host to deal the next hand';
    }
  }

  const emptySeats = Array.from({ length: game.seatCount }, (_, i) => i).filter((i) => !occupantOf(i));
  const canJoinSeat = !!me && me.seatIndex === null && betweenHands;
  const canLeave = !!me && me.seatIndex !== null && betweenHands && !isHost;
  const onBreak = !!game.onBreak;
  const canUndo = isHost && !!game.undoSnapshot && game.undoSnapshot.forHandNumber === game.currentHandNumber;

  // Wraps a poker transaction call with a busy flag and a shared error so every host/player action fails the
  // same way. Returns whether the call succeeded — callers that chain follow-up UI (closing a modal, navigating
  // away) must gate on it, since the error is swallowed here and a bare .then() would otherwise run its success
  // path right after the failure Alert.
  const runAction = async (fn) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (e) {
      alert('Action failed', e.message);
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const actingId = actingPlayer?.id;
  // Fires immediately on tap (not awaited on the network round-trip) so the button press itself feels responsive —
  // matches how native apps time haptics to the touch, not to a server confirmation that can lag on a bad connection.
  const handleFold = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); runAction(() => submitAction(gameCode, user.uid, actingId, 'fold', null, seatedIds, expectedState)); };
  const handleCheck = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); runAction(() => submitAction(gameCode, user.uid, actingId, 'check', null, seatedIds, expectedState)); };
  const handleCall = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); runAction(() => submitAction(gameCode, user.uid, actingId, 'call', null, seatedIds, expectedState)); };
  const handleRaise = (amount) => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); runAction(() => submitAction(gameCode, user.uid, actingId, 'raise', amount, seatedIds, expectedState)); };
  // All-In is the one action that can't be walked back with a light tap (Undo covers it, but only until the next
  // action lands), so it gets a confirm step everything else on the bar skips — the same destructive-confirm
  // pattern already used for End Session and Leave Game.
  const handleAllIn = () => {
    alert('Go All-In?', `Push your remaining $${actingPlayer.stack} into the pot?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'All-In',
        style: 'destructive',
        onPress: () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
          runAction(() => submitAction(gameCode, user.uid, actingId, 'allin', null, seatedIds, expectedState));
        },
      },
    ]);
  };
  const handleStraddle = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); runAction(() => submitAction(gameCode, user.uid, actingId, 'straddle', null, seatedIds, expectedState)); };
  const handleNextStreet = () => runAction(() => advanceStreet(gameCode, seatedIds, expectedState));
  const handleDealNextHand = () => runAction(() => startHand(gameCode, seatedIds, expectedState));
  const handleAward = (potAwards) => runAction(async () => {
    await awardPot(gameCode, potAwards, seatedIds, awardStateRef.current);
    setAwardModalVisible(false);
  });

  const handleEndSession = () => {
    alert('End Session', 'Finish the game and go to settlement?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End Session', style: 'destructive', onPress: () => runAction(() => endSession(gameCode, expectedState)) },
    ]);
  };

  // Opens the rebuy modal targeting a specific guest — the host's only way to add chips for a no-phone player,
  // who has no self-service Rebuy link of their own to tap.
  const openRebuyFor = (player) => {
    setRebuyTargetId(player.id);
    setRebuyAmount('');
    setRebuyModalVisible(true);
  };

  // The host's own rebuy (or a rebuy on a guest's behalf) applies immediately; everyone else rebuying themselves
  // files a request the host must approve.
  const confirmRebuy = () => {
    let amt;
    try { amt = parseChipAmount(rebuyAmount, { label: 'Rebuy' }); } catch (e) { alert('Invalid amount', e.message); return; }
    if (!amt || amt <= 0) {
      alert('Invalid amount', 'Enter a rebuy amount greater than 0.');
      return;
    }
    const targetId = rebuyTargetId || user.uid;
    const submit = isHost
      ? () => rebuy(gameCode, targetId, amt, expectedState)
      : () => requestRebuy(gameCode, user.uid, me?.displayName || 'Player', amt);
    runAction(submit).then((ok) => {
      if (!ok) return;
      setRebuyModalVisible(false);
      setRebuyAmount('');
      setRebuyTargetId(null);
      if (!isHost) alert('Requested', 'Waiting for the host to approve your rebuy.');
    });
  };

  const handleApproveRebuy = (requestId) => runAction(() => approveRebuy(gameCode, requestId));
  const handleDenyRebuy = (requestId) => runAction(() => denyRebuy(gameCode, requestId));

  const handleTakeBreak = () => runAction(() => setBreak(gameCode, true, expectedState));
  const handleResumeGame = () => runAction(() => setBreak(gameCode, false, expectedState));

  const handleUndo = () => runAction(() => undoLastAction(gameCode, expectedState));

  // A player who left mid-session keeps their frozen stack on their doc (leaveGame never touches it) — rejoining
  // shouldn't force them to buy in again on top of chips they never cashed out, so the field defaults to 0 and a
  // hint explains it, rather than defaulting to the game's normal buy-in like a brand-new player would see.
  const hasBankedStack = (me?.stack || 0) > 0;
  const openJoinSeat = () => {
    setJoinSeatIndex(emptySeats[0] ?? null);
    setJoinBuyIn(hasBankedStack ? '0' : String(game.defaultBuyIn));
    setJoinSeatModalVisible(true);
  };

  const confirmJoinSeat = () => {
    let amt;
    try { amt = parseChipAmount(joinBuyIn, { allowZero: hasBankedStack, label: 'Buy-in' }); } catch (e) { alert('Invalid amount', e.message); return; }
    if (joinSeatIndex === null) {
      alert('Pick a seat', 'Choose an empty seat to sit in.');
      return;
    }
    if (amt <= 0 && !hasBankedStack) {
      alert('Invalid buy-in', 'Enter a buy-in amount greater than 0.');
      return;
    }
    if (amt < 0) {
      alert('Invalid buy-in', 'Buy-in cannot be negative.');
      return;
    }
    if (occupantOf(joinSeatIndex)) {
      alert('Seat taken', 'Someone just took that seat, pick another.');
      setJoinSeatIndex(null);
      return;
    }
    runAction(() => claimSeat(gameCode, user.uid, joinSeatIndex, amt)).then((ok) => {
      if (!ok) return;
      setJoinSeatModalVisible(false);
      setJoinBuyIn('');
    });
  };

  const handleLeaveGame = () => {
    alert('Leave Game', "Leave this game? You can't act again until you rejoin.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => runAction(() => leaveGame(gameCode, user.uid, expectedState)).then((ok) => ok && navigation.popToTop()),
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text style={[styles.headerText, { color: theme.text, fontFamily: monoFont }]}>
          #{gameCode} · Hand {game.currentHandNumber} · ${game.smallBlind}/${game.bigBlind}
          {sessionElapsedMs > 60000 ? ` · ${formatElapsed(sessionElapsedMs)}` : ''}
          {handsPerHour !== null ? ` · ${handsPerHour}/hr` : ''}
        </Text>
        {game.status === 'active' && (
          <View style={styles.headerRight}>
            <TouchableOpacity onPress={() => navigation.navigate('HandHistory', { gameCode })}>
              <Text style={[styles.rebuyLink, { color: theme.textSecondary }]}>History</Text>
            </TouchableOpacity>
            {Platform.OS !== 'web' && (
              <TouchableOpacity onPress={toggleTableOrientation}>
                <Text style={[styles.rebuyLink, { color: theme.textSecondary }]}>
                  {tableOrientation === 'landscape' ? 'Portrait' : 'Landscape'}
                </Text>
              </TouchableOpacity>
            )}
            {canUndo && (
              <TouchableOpacity onPress={handleUndo} disabled={busy}>
                <Text style={[styles.rebuyLink, { color: theme.red }]}>Undo</Text>
              </TouchableOpacity>
            )}
            {isHost && pendingRebuyRequests.length > 0 && (
              <TouchableOpacity onPress={() => setRebuyRequestsModalVisible(true)}>
                <Text style={[styles.rebuyRequestsBadge, { color: theme.accentText, backgroundColor: theme.accent }]}>
                  {pendingRebuyRequests.length} Rebuy {pendingRebuyRequests.length === 1 ? 'Request' : 'Requests'}
                </Text>
              </TouchableOpacity>
            )}
            {myPendingRebuyRequest ? (
              <Text style={[styles.rebuyLink, { color: theme.textSecondary }]}>Rebuy pending…</Text>
            ) : !liveInCurrentHand && me?.seatIndex != null && (
              <TouchableOpacity onPress={() => { setRebuyTargetId(null); setRebuyAmount(''); setRebuyModalVisible(true); }}>
                <Text style={[styles.rebuyLink, { color: theme.accent }]}>Rebuy</Text>
              </TouchableOpacity>
            )}
            {isHost && betweenHands && (
              onBreak ? (
                <TouchableOpacity onPress={handleResumeGame} disabled={busy}>
                  <Text style={[styles.rebuyLink, { color: theme.accent }]}>Resume Game</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity onPress={handleTakeBreak} disabled={busy}>
                  <Text style={[styles.rebuyLink, { color: theme.textSecondary }]}>Take a Break</Text>
                </TouchableOpacity>
              )
            )}
            {canLeave && (
              <TouchableOpacity onPress={handleLeaveGame}>
                <Text style={[styles.rebuyLink, { color: theme.red }]}>Leave Game</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {!!requestError && <TouchableOpacity accessibilityRole="button" onPress={() => { setRequestError(null); setRequestAttempt((value) => value + 1); }} style={{ minHeight: 44, justifyContent: 'center' }}><Text style={{ color: theme.red, textAlign: 'center' }}>Rebuy requests could not load. Tap to retry.</Text></TouchableOpacity>}
      {onBreak && (
        <View style={[styles.breakBanner, { backgroundColor: theme.surfaceAlt }]}>
          <Text style={[styles.breakBannerText, { color: theme.badgeBB, fontFamily: displayFont, fontWeight: 'normal' }]}>
            Game is on break
          </Text>
        </View>
      )}

      {canJoinSeat && (
        <View style={[styles.joinBanner, { backgroundColor: theme.accentSoft }]}>
          <Text style={[styles.joinBannerText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
            You're not seated yet
          </Text>
          <TouchableOpacity style={[styles.joinBannerBtn, { backgroundColor: theme.accent }]} onPress={openJoinSeat} disabled={busy}>
            <Text style={[styles.joinBannerBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>
              Join This Game
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <View
        style={styles.body}
        onLayout={(e) => setBodySize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      >
        <View
          pointerEvents="none"
          style={[styles.rail, { borderColor: theme.badgeBB, shadowColor: theme.badgeBB }]}
        />

        {bodySize.width > 0 && seatedPlayers.map((p) => {
          // Anchored by the player's actual seat number out of the table's fixed seatCount — not by their index
          // in this filtered/sorted array — so a seat holds its physical spot on the ring when someone else joins
          // or leaves mid-session, instead of everyone reshuffling around the table each time headcount changes.
          const pos = seatPosition(p.seatIndex, game.seatCount, bodySize.width, bodySize.height, seatCardWidth, seatCardHeight);
          const seatToCall = game.currentStreet ? Math.max(0, game.currentBetToMatch - p.currentStreetBet) : 0;
          return (
            <View key={p.id} style={[styles.seatWrap, { left: pos.left, top: pos.top }]}>
              <Seat
                player={p}
                isDealer={game.dealerSeatIndex === p.seatIndex}
                isSB={game.sbSeatIndex === p.seatIndex}
                isBB={game.bbSeatIndex === p.seatIndex}
                isTurn={game.currentTurnSeatIndex === p.seatIndex}
                isMe={p.id === user.uid}
                isChipLeader={p.id === chipLeaderId}
                isLastAggressor={game.lastAggressorSeatIndex === p.seatIndex}
                scale={effectiveSeatScale}
                toCall={seatToCall}
                onLongPress={isHost && p.id.startsWith('guest_') ? () => openRebuyFor(p) : undefined}
              />
            </View>
          );
        })}

        <View style={styles.potArea} pointerEvents="none">
          {/* Bet-to-match only makes sense while someone still has a decision — once betting closes (award phase,
              all-in runout) the number is a leftover, not an ask, so it's hidden rather than shown stale. */}
          <PotDisplay
            pot={game.pot}
            street={game.currentStreet}
            currentBetToMatch={game.currentStreet && game.currentTurnSeatIndex !== null ? game.currentBetToMatch : 0}
          />
          {actingPlayer && (
            isGuestTurn ? (
              <Text style={[styles.actingForLabel, { color: theme.textSecondary }]}>Acting for {actingPlayer.displayName}</Text>
            ) : (
              <Text style={[styles.yourTurnLabel, { color: theme.accent, fontFamily: displayFont, fontWeight: 'normal' }]}>Your Turn</Text>
            )
          )}
        </View>
      </View>

      {isHost && betweenHands && (
        <View style={styles.hostRow}>
          {!onBreak && (
            <TouchableOpacity style={[styles.hostBtn, { backgroundColor: theme.accent }]} onPress={handleDealNextHand} disabled={busy}>
              <Text style={[styles.hostBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Deal Next Hand</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={[styles.hostBtn, styles.hostBtnOutline, { borderColor: theme.border }]} onPress={handleEndSession} disabled={busy}>
            <Text style={[styles.hostBtnText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>End Session</Text>
          </TouchableOpacity>
        </View>
      )}

      {isHost && canAdvanceStreet && (
        <View style={styles.hostCol}>
          <View style={styles.hostRow}>
            <TouchableOpacity style={[styles.hostBtn, { backgroundColor: theme.accent }]} onPress={handleNextStreet} disabled={busy}>
              <Text style={[styles.hostBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>
                {noMoreBettingPossible ? 'Run It Out' : 'Next Street'}
              </Text>
            </TouchableOpacity>
          </View>
          {noMoreBettingPossible && (
            <Text style={[styles.hostHint, { color: theme.textSecondary }]}>
              Everyone's all-in — this deals the rest of the board straight to showdown.
            </Text>
          )}
        </View>
      )}

      {isHost && canAwardPot && (
        <View style={styles.hostRow}>
          <TouchableOpacity style={[styles.hostBtn, { backgroundColor: theme.accent }]} onPress={() => { awardStateRef.current = captureGameState(game); setAwardModalVisible(true); }} disabled={busy}>
            <Text style={[styles.hostBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Award Pot</Text>
          </TouchableOpacity>
        </View>
      )}

      {!!waitingMessage && (
        <View style={[styles.waitingBar, { borderTopColor: theme.border, backgroundColor: theme.surface }]}>
          <Text style={[styles.waitingText, { color: theme.textSecondary, fontFamily: displayFont, fontWeight: 'normal' }]}>
            {waitingMessage}
          </Text>
        </View>
      )}

      {actingPlayer && (
        <View>
          <ActionBar key={`${game.currentHandNumber}:${game.currentStreet}:${actingId}:${game.stateVersion || 0}`}
            toCall={toCall}
            canCheck={canCheck}
            myStack={actingPlayer.stack}
            myStreetBet={actingPlayer.currentStreetBet}
            minRaiseTotal={minRaiseTotal}
            maxRaiseTotal={maxRaiseTotal}
            chipDenominations={chipDenominations}
            raiseAllowed={raiseAllowed}
            canStraddle={iCanStraddle}
            straddleAmount={game.straddleAmount}
            busy={busy}
            onFold={handleFold}
            onCheck={handleCheck}
            onCall={handleCall}
            onRaise={handleRaise}
            allInAllowed={raiseAllowed || maxRaiseTotal <= game.currentBetToMatch}
            onAllIn={handleAllIn}
            onStraddle={handleStraddle}
          />
        </View>
      )}

      <AwardPotModal
        visible={awardModalVisible}
        pot={game.pot}
        players={seatedPlayers}
        dealerSeatIndex={game.dealerSeatIndex}
        seatCount={game.seatCount}
        busy={busy}
        onConfirm={handleAward}
        onCancel={() => setAwardModalVisible(false)}
      />

      <Modal
        visible={rebuyModalVisible}
        onRequestClose={() => setRebuyModalVisible(false)}
        transparent
        animationType="slide"
        supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
              {rebuyTargetId ? `Rebuy — ${rebuyTarget?.displayName || 'Player'}` : 'Rebuy'}
            </Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              value={rebuyAmount}
              onChangeText={setRebuyAmount}
              keyboardType="number-pad"
              placeholder="Amount ($)"
              placeholderTextColor={theme.textSecondary}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity onPress={() => { setRebuyModalVisible(false); setRebuyTargetId(null); }}>
                <Text style={[styles.cancelText, { color: theme.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: theme.accent }]} onPress={confirmRebuy} disabled={busy}>
                <Text style={[styles.confirmText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Add Chips</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={rebuyRequestsModalVisible}
        onRequestClose={() => setRebuyRequestsModalVisible(false)}
        transparent
        animationType="slide"
        supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Rebuy Requests</Text>
            {pendingRebuyRequests.length === 0 ? (
              <Text style={{ color: theme.textSecondary }}>No pending requests.</Text>
            ) : (
              pendingRebuyRequests.map((r) => (
                <View key={r.id} style={[styles.requestRow, { borderColor: theme.border }]}>
                  <Text style={[styles.requestText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
                    {r.displayName} wants <Text style={{ fontFamily: monoFont, fontWeight: '700' }}>+${r.amount}</Text>
                  </Text>
                  <View style={styles.requestActions}>
                    <TouchableOpacity onPress={() => handleDenyRebuy(r.id)} disabled={busy}>
                      <Text style={[styles.denyText, { color: theme.red }]}>Deny</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.approveBtn, { backgroundColor: theme.accent }]} onPress={() => handleApproveRebuy(r.id)} disabled={busy}>
                      <Text style={[styles.approveText, { color: theme.accentText }]}>Approve</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
            <TouchableOpacity onPress={() => setRebuyRequestsModalVisible(false)} style={styles.doneRow}>
              <Text style={[styles.cancelText, { color: theme.textSecondary }]}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        visible={joinSeatModalVisible}
        onRequestClose={() => setJoinSeatModalVisible(false)}
        transparent
        animationType="slide"
        supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Join This Game</Text>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Seat</Text>
            <View style={styles.seatChipRow}>
              {emptySeats.map((i) => (
                <TouchableOpacity
                  key={i}
                  style={[
                    styles.seatChip,
                    { borderColor: theme.border },
                    joinSeatIndex === i && { backgroundColor: theme.accent, borderColor: theme.accent },
                  ]}
                  onPress={() => setJoinSeatIndex(i)}
                >
                  <Text style={[styles.seatChipText, { color: joinSeatIndex === i ? theme.accentText : theme.text }]}>
                    Seat {i + 1}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Buy-in ($)</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
              value={joinBuyIn}
              onChangeText={setJoinBuyIn}
              keyboardType="number-pad"
            />
            {hasBankedStack && (
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                You have ${me.stack} banked from earlier — leave at $0 to sit back down with it, or add more on top.
              </Text>
            )}
            <View style={styles.modalBtns}>
              <TouchableOpacity onPress={() => setJoinSeatModalVisible(false)}>
                <Text style={[styles.cancelText, { color: theme.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: theme.accent }]} onPress={confirmJoinSeat} disabled={busy}>
                <Text style={[styles.confirmText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  info: { textAlign: 'center', marginTop: 40 },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 14, paddingVertical: 6, borderBottomWidth: 1,
  },
  // Bumped from 12pt/secondary: this one line carries the game code, hand number and the stakes everyone is
  // playing for, read across a lit table at arm's length. It was the smallest, faintest text on the screen.
  headerText: { fontSize: 13, letterSpacing: 0.2 },
  hostCol: { alignItems: 'center' },
  hostHint: { fontSize: 11, textAlign: 'center', marginBottom: 8, paddingHorizontal: 20 },
  waitingBar: { borderTopWidth: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  waitingText: { fontSize: 14, textAlign: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rebuyLink: { fontSize: 13, fontWeight: '600' },
  rebuyRequestsBadge: {
    fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, overflow: 'hidden',
  },
  breakBanner: { alignItems: 'center', paddingVertical: 8 },
  breakBannerText: { fontSize: 14, fontWeight: '700', letterSpacing: 0.5 },
  joinBanner: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 10,
  },
  joinBannerText: { fontSize: 14 },
  joinBannerBtn: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 8 },
  joinBannerBtnText: { fontSize: 13, fontWeight: '700' },
  seatChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
  seatChip: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 6, borderWidth: 1 },
  seatChipText: { fontSize: 13, fontWeight: '600' },
  body: { flex: 1 },
  // Purely decorative table outline behind the seats/pot — an oval rail rather than a filled felt shape, so it
  // reads as "a table" without needing a gradient fill (cheap to render, and looks right in both themes).
  rail: {
    position: 'absolute', top: 0, left: '6%', right: '6%', bottom: 0,
    borderRadius: 999, borderWidth: 1.5, opacity: 0.35,
    shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 14,
  },
  seatWrap: { position: 'absolute' },
  potArea: {
    ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center',
  },
  hostRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginBottom: 8, justifyContent: 'center' },
  // Host controls (Deal Next Hand / Next Street / Award Pot) sized to the same 44pt+ touch-target standard as the
  // action bar — the host taps these once per street all night, usually with the phone flat on the table.
  hostBtn: { minHeight: 48, minWidth: 170, paddingVertical: 12, paddingHorizontal: 24, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  hostBtnOutline: { backgroundColor: 'transparent', borderWidth: 1 },
  hostBtnText: { fontWeight: '700', fontSize: 15 },
  actingForLabel: { fontSize: 12, lineHeight: 16, textAlign: 'center', marginTop: 10 },
  yourTurnLabel: { fontSize: 17, lineHeight: 26, fontWeight: '700', textAlign: 'center', marginTop: 10, letterSpacing: 0.5 },
  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: 24 },
  modal: { borderRadius: 10, padding: 22, maxWidth: 340, alignSelf: 'center', width: '100%' },
  modalTitle: { fontSize: 17, fontWeight: '700', marginBottom: 14 },
  input: {
    height: 46, borderRadius: 6, paddingHorizontal: 14, fontSize: 15, borderWidth: 1, marginBottom: 14,
  },
  hint: { fontSize: 11, marginTop: -8, marginBottom: 14 },
  modalBtns: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cancelText: { fontSize: 15 },
  confirmBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 6 },
  confirmText: { fontWeight: '600' },
  requestRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 10, borderBottomWidth: 1,
  },
  requestText: { fontSize: 14, flex: 1, marginRight: 10 },
  requestActions: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  denyText: { fontSize: 13, fontWeight: '600' },
  approveBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 6 },
  approveText: { fontSize: 13, fontWeight: '600' },
  doneRow: { alignItems: 'center', marginTop: 16 },
});
