import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, Platform, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useLiveGame } from '../hooks/useLiveGame';
import { useSessionLink } from '../hooks/useSessionLink';
import LoadState from '../components/LoadState';
import { parseChipAmount } from '../lib/amounts';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { Field, Notice } from '../components/PhoneUI';
import { monoFont, displayFont } from '../theme/fonts';
import Seat from '../components/Seat';
import PotDisplay from '../components/PotDisplay';
import ActionBar from '../components/ActionBar';
import Button from '../components/Button';
import Sheet from '../components/Sheet';
import TableBoard from '../components/TableBoard';
import ThemeToggle from '../components/ThemeToggle';
import AwardPotModal from '../components/AwardPotModal';
import { canStraddle, checkChipConservation, computeMinRaiseTotal, canPlayerRaise, captureGameState } from '../lib/pokerLogic';
import { DEFAULT_CHIP_DENOM_MULTIPLIERS } from '../lib/constants';
import { submitAction, advanceStreet, startHand, awardPot, rebuy, requestRebuy, approveRebuy, denyRebuy, claimSeat, leaveGame, setBreak, undoLastAction, endSession } from '../lib/firestoreTransactions';

// Formats a millisecond duration as a compact "1h 23m" / "23m" clock-reading for the header's session-length stat.
function formatElapsed(ms) {
  const totalMinutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}
export default function GameTableScreen({
  route,
  navigation
}) {
  const {
    gameCode
  } = route.params;
  const {
    width: viewportWidth,
    height: viewportHeight
  } = useWindowDimensions();
  const {
    user
  } = useAuth();
  const {
    theme
  } = useTheme();
  const {
    alert
  } = useDialog();
  const {
    game,
    players,
    error: loadError,
    retry: retryLoad
  } = useLiveGame(gameCode);
  useSessionLink(user.uid, gameCode, players.some(player => player.id === user.uid));
  const [sheetError, setSheetError] = useState(null);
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
  const [menuVisible, setMenuVisible] = useState(false);
  const [guestMenuId, setGuestMenuId] = useState(null);
  const [bodySize, setBodySize] = useState({
    width: 0,
    height: 0
  });
  const [tableOrientation, setTableOrientation] = useState('landscape');

  // Clears stale form errors when a different table sheet opens or closes.
  useEffect(() => {
    setSheetError(null);
  }, [awardModalVisible, rebuyModalVisible, rebuyRequestsModalVisible, joinSeatModalVisible]);

  // Loads the player's remembered table-orientation preference, if they've changed it before.
  useEffect(() => {
    AsyncStorage.getItem('chiptally-table-orientation').then(val => {
      if (val === 'portrait') setTableOrientation('portrait');
    });
  }, []);

  // Locks the device to the player's preferred table orientation (landscape suits the wide seat ring by default,
  // but some people find portrait easier to hold one-handed), and releases it back to portrait on exit.
  useFocusEffect(useCallback(() => {
    if (Platform.OS === 'web') return undefined;
    const lock = tableOrientation === 'portrait' ? ScreenOrientation.OrientationLock.PORTRAIT_UP : ScreenOrientation.OrientationLock.LANDSCAPE;
    ScreenOrientation.lockAsync(lock).catch(() => {});
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, [tableOrientation]));

  // Flips the player's locked table orientation and remembers the choice for next time.
  const toggleTableOrientation = () => {
    const next = tableOrientation === 'landscape' ? 'portrait' : 'landscape';
    setTableOrientation(next);
    AsyncStorage.setItem('chiptally-table-orientation', next);
  };

  // A slow-ticking clock for the header's elapsed-time/hands-per-hour ambiance stat — 30s is plenty fresh for a
  // "how long have we been playing" readout and far cheaper than re-rendering every second.
  const [now, setNow] = useState(Date.now());
  useFocusEffect(useCallback(() => {
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []));
  useFocusEffect(useCallback(() => {
    if (!game) return undefined;
    const requestsRef = collection(db, 'games', gameCode, 'rebuyRequests');
    const source = game.hostUid === user.uid ? requestsRef : query(requestsRef, where('uid', '==', user.uid));
    const unsub = onSnapshot(source, snap => {
      setRebuyRequests(snap.docs.map(d => ({
        id: d.id,
        ...d.data()
      })));
      setRequestError(null);
    }, setRequestError);
    return unsub;
  }, [gameCode, game?.hostUid, user.uid, requestAttempt]));
  useEffect(() => {
    if (game?.status === 'complete') {
      navigation.replace('Settlement', {
        gameCode
      });
    }
  }, [game?.status]);
  useEffect(() => {
    if (game && players.length > 0 && game.currentTurnSeatIndex === null && !game.currentStreet) {
      if (!checkChipConservation(game, players)) {
        console.warn('[chiptally] chip conservation invariant failed', {
          pot: game.pot,
          players
        });
      }
    }
  }, [game, players]);
  const isHost = game?.hostUid === user.uid;
  const me = players.find(p => p.id === user.uid);
  const rebuyTarget = rebuyTargetId ? players.find(p => p.id === rebuyTargetId) : null;

  // A tactile nudge when the action bar first becomes usable (either it's genuinely your turn, or you're the host
  // standing in for a guest) — fires only on the transition into that state, not on every re-render while it's
  // already your turn (e.g. from an unrelated snapshot update elsewhere in the game doc).
  const wasActingRef = useRef(false);
  useEffect(() => {
    const turnPlayer = game?.currentTurnSeatIndex != null ? players.find(p => p.seatIndex === game.currentTurnSeatIndex) : null;
    const canActNow = !!turnPlayer && !turnPlayer.isFolded && !turnPlayer.isAllIn && (turnPlayer.id === user.uid || isHost && turnPlayer.id.startsWith('guest_'));
    if (canActNow && !wasActingRef.current) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }
    wasActingRef.current = canActNow;
  }, [game?.currentTurnSeatIndex, players, isHost, user.uid]);
  const seatedPlayers = useMemo(() => players.filter(p => p.seatIndex != null).sort((a, b) => a.seatIndex - b.seatIndex), [players]);
  const ringLayout = viewportWidth > viewportHeight && bodySize.width >= 600;
  const columns = bodySize.width >= 800 ? 4 : bodySize.width >= 540 ? 3 : 2;
  const seatedIds = useMemo(() => seatedPlayers.map(p => p.id), [seatedPlayers]);
  const occupantOf = seatIndex => players.find(p => p.seatIndex === seatIndex);

  // The chip leader crown only makes sense once there's more than one active player and stacks have actually
  // diverged. On a tie the badge goes to exactly one seat (lowest seat index, arbitrary but stable) rather than
  // to everyone level at the top — two or three seats all captioned "LEAD" says nobody is leading.
  const activePlayers = seatedPlayers.filter(p => p.isActive);
  const activeStacks = activePlayers.map(p => p.stack);
  const stacksVary = activeStacks.length > 1 && activeStacks.some(s => s !== activeStacks[0]);
  const chipLeaderId = stacksVary ? activePlayers.reduce((best, p) => p.stack > best.stack ? p : best, activePlayers[0]).id : null;
  if (loadError || !game) return <LoadState error={loadError} message="Loading game…" onRetry={retryLoad} onHome={() => navigation.navigate('Home')} />;
  const turnPlayer = game.currentTurnSeatIndex !== null ? occupantOf(game.currentTurnSeatIndex) : null;
  const isGuestTurn = !!turnPlayer && turnPlayer.id.startsWith('guest_');
  // The host stands in for guest (no-phone) players when it's their turn; everyone else only ever acts for themselves.
  const canActNow = !!turnPlayer && !turnPlayer.isFolded && !turnPlayer.isAllIn && (turnPlayer.id === user.uid || isHost && isGuestTurn);
  const actingPlayer = canActNow ? turnPlayer : null;
  const toCall = actingPlayer ? Math.max(0, game.currentBetToMatch - actingPlayer.currentStreetBet) : 0;
  const expectedState = captureGameState(game);
  const raiseAllowed = canPlayerRaise(game, actingPlayer);
  const canCheck = toCall <= 0;
  const maxRaiseTotal = actingPlayer ? actingPlayer.currentStreetBet + actingPlayer.stack : 0;
  // True poker min-raise: the current bet plus the size of the biggest raise so far this street (or the big
  // blind, for an opening bet) — not just "double the bet", which undercounts once a street's seen a real raise.
  const minRaiseTotal = actingPlayer ? computeMinRaiseTotal(game.currentBetToMatch, game.lastRaiseSize, game.bigBlind, maxRaiseTotal) : 0;
  const iCanStraddle = !!actingPlayer && canStraddle(game, actingPlayer.seatIndex);
  // Games created before chip denominations existed won't have this field — fall back to multiples of the big
  // blind so old games still get a sensible set of quick-raise buttons instead of crashing on an undefined array.
  const chipDenominations = game.chipDenominations || DEFAULT_CHIP_DENOM_MULTIPLIERS.map(m => m * game.bigBlind);
  const pendingRebuyRequests = rebuyRequests.filter(r => r.status === 'pending');
  const myPendingRebuyRequest = pendingRebuyRequests.find(r => r.uid === user.uid);
  // Mirrors the transaction-level no-add-ons-while-live guard: don't offer a Rebuy button that would only error.
  // Busted, folded, or unseated players keep the link even mid-hand — their rebuy is legal immediately.
  const liveInCurrentHand = !!game?.currentStreet && !!me && me.seatIndex !== null && me.isActive && !me.isFolded;

  // Session-length ambiance stats — cheap to derive since createdAt/currentHandNumber are already subscribed
  // fields, no separate actions-log listener needed. Hands/hour is hidden for the first few minutes of a session:
  // with only 1-2 hands played and very little elapsed time, the ratio swings wildly (e.g. "120/hr" off a single
  // hand in 30 seconds) and would read as a broken number rather than a useful one.
  const sessionElapsedMs = game.createdAt?.toMillis ? Math.max(0, now - game.createdAt.toMillis()) : 0;
  const handsPerHour = sessionElapsedMs >= 3 * 60000 && game.currentHandNumber > 0 ? Math.round(game.currentHandNumber / (sessionElapsedMs / 3600000)) : null;
  const betweenHands = game.currentTurnSeatIndex === null && !game.currentStreet;
  const canAdvanceStreet = game.currentTurnSeatIndex === null && !!game.currentStreet && game.currentStreet !== 'river';
  const canAwardPot = game.currentTurnSeatIndex === null && game.currentStreet === 'river' && game.pot > 0;

  // Everyone left in the hand is all-in (or all but one is), so no further betting can happen — advanceStreet
  // already runs straight through to the river in a single transaction when this is true. The button was still
  // labelled "Next Street", which reads like another betting round is coming; it's really just dealing the rest
  // of the board out to a showdown.
  const liveInHand = seatedPlayers.filter(p => p.isActive && !p.isFolded);
  const noMoreBettingPossible = !!game.currentStreet && liveInHand.filter(p => !p.isAllIn).length <= 1;

  // What a player who can't act right now is actually waiting on. Without this the action bar simply vanished
  // and the screen sat there with no explanation — fine for the host, who has the buttons, but everyone else
  // just saw a table that had stopped responding.
  const hostHasControls = isHost && (betweenHands || canAdvanceStreet || canAwardPot);
  let waitingMessage = null;
  if (!actingPlayer && !hostHasControls && game.status === 'active') {
    if (turnPlayer) waitingMessage = `Waiting for ${turnPlayer.displayName}…`;else if (canAwardPot) waitingMessage = 'Showdown — waiting for the host to award the pot';else if (canAdvanceStreet) {
      waitingMessage = noMoreBettingPossible ? 'All-in — waiting for the host to run out the board' : 'Betting complete — waiting for the host to deal the next street';
    } else if (betweenHands) {
      // game.onBreak read directly: the `onBreak` const below this block hasn't been initialised yet.
      waitingMessage = game.onBreak ? 'On break — waiting for the host to resume' : 'Waiting for the host to deal the next hand';
    }
  }
  const emptySeats = Array.from({
    length: game.seatCount
  }, (_, i) => i).filter(i => !occupantOf(i));
  const canJoinSeat = !!me && me.seatIndex === null && betweenHands;
  const canLeave = !!me && me.seatIndex !== null && betweenHands && !isHost;
  const onBreak = !!game.onBreak;
  const canUndo = isHost && !!game.undoSnapshot && game.undoSnapshot.forHandNumber === game.currentHandNumber;

  // Wraps a poker transaction call with a busy flag and a shared error so every host/player action fails the
  // same way. Returns whether the call succeeded — callers that chain follow-up UI (closing a modal, navigating
  // away) must gate on it, since the error is swallowed here and a bare .then() would otherwise run its success
  // path right after the failure Alert.
  const runAction = async fn => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setSheetError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      if (awardModalVisible || rebuyModalVisible || rebuyRequestsModalVisible || joinSeatModalVisible) setSheetError(e.message);else alert('Action failed', e.message);
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const actingId = actingPlayer?.id;
  // Fires immediately on tap (not awaited on the network round-trip) so the button press itself feels responsive —
  // matches how native apps time haptics to the touch, not to a server confirmation that can lag on a bad connection.
  const handleFold = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    runAction(() => submitAction(gameCode, user.uid, actingId, 'fold', null, seatedIds, expectedState));
  };
  const handleCheck = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    runAction(() => submitAction(gameCode, user.uid, actingId, 'check', null, seatedIds, expectedState));
  };
  const handleCall = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    runAction(() => submitAction(gameCode, user.uid, actingId, 'call', null, seatedIds, expectedState));
  };
  const handleRaise = amount => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    runAction(() => submitAction(gameCode, user.uid, actingId, 'raise', amount, seatedIds, expectedState));
  };
  // All-In is the one action that can't be walked back with a light tap (Undo covers it, but only until the next
  // action lands), so it gets a confirm step everything else on the bar skips — the same destructive-confirm
  // pattern already used for End Session and Leave Game.
  const handleAllIn = () => {
    alert(isGuestTurn ? `All-in for ${actingPlayer.displayName}?` : 'Go all-in?', `Add ${isGuestTurn ? actingPlayer.displayName + "'s" : 'your'} remaining ${actingPlayer.stack} to the pot?`, [{
      text: 'Cancel',
      style: 'cancel'
    }, {
      text: 'All-In',
      style: 'destructive',
      onPress: () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        runAction(() => submitAction(gameCode, user.uid, actingId, 'allin', null, seatedIds, expectedState));
      }
    }]);
  };
  const handleStraddle = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    runAction(() => submitAction(gameCode, user.uid, actingId, 'straddle', null, seatedIds, expectedState));
  };
  const handleNextStreet = () => runAction(() => advanceStreet(gameCode, seatedIds, expectedState));
  const handleDealNextHand = () => runAction(() => startHand(gameCode, seatedIds, expectedState));
  const handleAward = potAwards => runAction(async () => {
    await awardPot(gameCode, potAwards, seatedIds, awardStateRef.current);
    setAwardModalVisible(false);
  });
  const handleEndSession = () => {
    alert('End Session', 'Finish the game and go to settlement?', [{
      text: 'Cancel',
      style: 'cancel'
    }, {
      text: 'End Session',
      style: 'destructive',
      onPress: () => runAction(() => endSession(gameCode, expectedState))
    }]);
  };

  // Opens the rebuy modal targeting a specific guest — the host's only way to add chips for a no-phone player,
  // who has no self-service Rebuy link of their own to tap.
  const openRebuyFor = player => {
    setRebuyTargetId(player.id);
    setRebuyAmount(String(game.defaultBuyIn));
    setRebuyModalVisible(true);
  };

  // The host's own rebuy (or a rebuy on a guest's behalf) applies immediately; everyone else rebuying themselves
  // files a request the host must approve.
  const confirmRebuy = () => {
    let amt;
    try {
      amt = parseChipAmount(rebuyAmount, {
        label: 'Rebuy'
      });
    } catch (e) {
      setSheetError(e.message);
      return;
    }
    if (!amt || amt <= 0) {
      setSheetError('Enter a rebuy amount greater than 0.');
      return;
    }
    const targetId = rebuyTargetId || user.uid;
    const submit = isHost ? () => rebuy(gameCode, targetId, amt, expectedState) : () => requestRebuy(gameCode, user.uid, me?.displayName || 'Player', amt);
    runAction(submit).then(ok => {
      if (!ok) return;
      setRebuyModalVisible(false);
      setRebuyAmount('');
      setRebuyTargetId(null);
    });
  };
  const handleApproveRebuy = requestId => runAction(() => approveRebuy(gameCode, requestId));
  const handleDenyRebuy = requestId => runAction(() => denyRebuy(gameCode, requestId));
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
    try {
      amt = parseChipAmount(joinBuyIn, {
        allowZero: hasBankedStack,
        label: 'Buy-in'
      });
    } catch (e) {
      setSheetError(e.message);
      return;
    }
    if (joinSeatIndex === null) {
      alert('Pick a seat', 'Choose an empty seat to sit in.');
      return;
    }
    if (amt <= 0 && !hasBankedStack) {
      setSheetError('Enter a buy-in amount greater than 0.');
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
    runAction(() => claimSeat(gameCode, user.uid, joinSeatIndex, amt)).then(ok => {
      if (!ok) return;
      setJoinSeatModalVisible(false);
      setJoinBuyIn('');
    });
  };
  const handleLeaveGame = () => {
    alert('Leave Game', "Leave this game? You can't act again until you rejoin.", [{
      text: 'Cancel',
      style: 'cancel'
    }, {
      text: 'Leave',
      style: 'destructive',
      onPress: () => runAction(() => leaveGame(gameCode, user.uid, expectedState)).then(ok => ok && navigation.popToTop())
    }]);
  };
  return <SafeAreaView style={[styles.container, {
    backgroundColor: theme.background
  }]}>
      <View style={[styles.header, {
      borderBottomColor: theme.border
    }]}>
        <View style={{
        flex: 1,
        flexDirection: ringLayout ? 'row' : 'column',
        alignItems: ringLayout ? 'center' : 'flex-start',
        gap: ringLayout ? 12 : 0
      }}>
          {ringLayout && <Text style={{
          color: theme.text,
          fontFamily: displayFont,
          fontSize: 19
        }}>ChipTally</Text>}
          <Text style={[styles.headerText, {
          color: theme.text,
          fontFamily: monoFont
        }]}>#{gameCode} · Hand {game.currentHandNumber}</Text>
          <Text style={{
          color: theme.textSecondary,
          fontFamily: monoFont,
          fontSize: 11,
          marginTop: 3
        }}>{game.smallBlind}/{game.bigBlind}</Text>
        </View>
        <View style={styles.headerRight}>
          {isHost && pendingRebuyRequests.length > 0 && <Button variant="secondary" label={`Rebuys (${pendingRebuyRequests.length})`} onPress={() => setRebuyRequestsModalVisible(true)} />}
          <Button variant="secondary" label="Table •••" style={{
          minHeight: 44,
          paddingVertical: 6
        }} onPress={() => setMenuVisible(true)} />
        </View>
      </View>

      {!!requestError && <TouchableOpacity accessibilityRole="button" onPress={() => {
      setRequestError(null);
      setRequestAttempt(value => value + 1);
    }} style={{
      minHeight: 44,
      justifyContent: 'center'
    }}><Text style={{
        color: theme.red,
        textAlign: 'center'
      }}>Rebuy requests could not load. Tap to retry.</Text></TouchableOpacity>}
      {!isHost && !!myPendingRebuyRequest && <View style={[styles.breakBanner, {
      backgroundColor: theme.surfaceAlt
    }]} accessibilityLiveRegion="polite"><Text style={[styles.breakBannerText, {
        color: theme.badgeBB,
        fontFamily: displayFont
      }]}>Rebuy of {myPendingRebuyRequest.amount} sent. Waiting for the host to approve.</Text></View>}
      {onBreak && <View style={[styles.breakBanner, {
      backgroundColor: theme.surfaceAlt
    }]}>
          <Text style={[styles.breakBannerText, {
        color: theme.badgeBB,
        fontFamily: displayFont,
        fontWeight: 'normal'
      }]}>
            Game is on break
          </Text>
        </View>}

      {!!me && me.seatIndex == null && !betweenHands && <Text style={{
      color: theme.textSecondary,
      padding: 12,
      fontSize: 13
    }}>You can choose a seat when this hand finishes.</Text>}
      {canJoinSeat && <View style={[styles.joinBanner, {
      backgroundColor: theme.accentSoft
    }]}>
          <Text style={[styles.joinBannerText, {
        color: theme.text,
        fontFamily: displayFont,
        fontWeight: 'normal'
      }]}>
            You're not seated yet
          </Text>
          <TouchableOpacity accessibilityRole="button" style={[styles.joinBannerBtn, {
        backgroundColor: theme.accent
      }]} onPress={openJoinSeat} disabled={busy}>
            <Text style={[styles.joinBannerBtnText, {
          color: theme.accentText,
          fontFamily: displayFont,
          fontWeight: 'normal'
        }]}>
              Join This Game
            </Text>
          </TouchableOpacity>
        </View>}

      <View style={styles.body} onLayout={e => setBodySize({
      width: e.nativeEvent.layout.width,
      height: e.nativeEvent.layout.height
    })}>
        {ringLayout ? <TableBoard game={game} players={seatedPlayers} width={bodySize.width} height={bodySize.height} userId={user.uid} chipLeaderId={chipLeaderId} onGuestPress={isHost ? setGuestMenuId : undefined} /> : <>
          <View style={[styles.compactPot, {
          borderColor: theme.border
        }]}>
            <PotDisplay pot={game.pot} street={game.currentStreet} currentBetToMatch={game.currentStreet && game.currentTurnSeatIndex !== null ? game.currentBetToMatch : 0} compact table />
            <Text style={{
            color: theme.textSecondary,
            marginTop: 6,
            fontSize: 12
          }}>Portrait view · switch orientation in the table menu</Text>
          </View>
          <ScrollView style={{
          flex: 1
        }} contentContainerStyle={styles.seatGrid}>
            {seatedPlayers.map(p => <View key={p.id} style={{
            width: `${100 / columns}%`,
            padding: 8
          }}>
              <Seat player={p} inHand={!!game.currentStreet} isDealer={game.dealerSeatIndex === p.seatIndex} isSB={game.sbSeatIndex === p.seatIndex} isBB={game.bbSeatIndex === p.seatIndex} isTurn={game.currentTurnSeatIndex === p.seatIndex} isMe={p.id === user.uid} isChipLeader={p.id === chipLeaderId} toCall={game.currentStreet ? Math.max(0, game.currentBetToMatch - p.currentStreetBet) : 0} onPress={isHost && p.id.startsWith('guest_') ? () => setGuestMenuId(p.id) : undefined} />
              {!!p.currentStreetBet && <Text style={{
              color: theme.textSecondary,
              fontFamily: monoFont,
              textAlign: 'center',
              fontSize: 12
            }}>Bet {p.currentStreetBet}</Text>}
            </View>)}
          </ScrollView>
        </>}
      </View>

      <View style={{
      height: viewportWidth > viewportHeight ? 84 : 218,
      justifyContent: 'center',
      backgroundColor: theme.surface,
      borderTopWidth: 1,
      borderColor: theme.border
    }}><ScrollView contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center'
      }} keyboardShouldPersistTaps="handled">
      {isHost && betweenHands && <View style={styles.hostRow}>
          {!onBreak && <TouchableOpacity accessibilityRole="button" style={[styles.hostBtn, {
            backgroundColor: theme.accent
          }]} onPress={handleDealNextHand} disabled={busy}>
              <Text style={[styles.hostBtnText, {
              color: theme.accentText,
              fontFamily: displayFont,
              fontWeight: 'normal'
            }]}>Deal Next Hand</Text>
            </TouchableOpacity>}

        </View>}

      {isHost && canAdvanceStreet && <View style={styles.hostCol}>
          <View style={styles.hostRow}>
            <TouchableOpacity accessibilityRole="button" style={[styles.hostBtn, {
              backgroundColor: theme.accent
            }]} onPress={handleNextStreet} disabled={busy}>
              <Text style={[styles.hostBtnText, {
                color: theme.accentText,
                fontFamily: displayFont,
                fontWeight: 'normal'
              }]}>
                {noMoreBettingPossible ? 'Run It Out' : 'Next Street'}
              </Text>
            </TouchableOpacity>
          </View>
          {noMoreBettingPossible && <Text style={[styles.hostHint, {
            color: theme.textSecondary
          }]}>
              Everyone's all-in — this deals the rest of the board straight to showdown.
            </Text>}
        </View>}

      {isHost && canAwardPot && <View style={styles.hostRow}>
          <TouchableOpacity accessibilityRole="button" style={[styles.hostBtn, {
            backgroundColor: theme.accent
          }]} onPress={() => {
            awardStateRef.current = captureGameState(game);
            setAwardModalVisible(true);
          }} disabled={busy}>
            <Text style={[styles.hostBtnText, {
              color: theme.accentText,
              fontFamily: displayFont,
              fontWeight: 'normal'
            }]}>Award Pot</Text>
          </TouchableOpacity>
        </View>}

      {!!waitingMessage && <View style={[styles.waitingBar, {
          borderTopColor: theme.border,
          backgroundColor: theme.surface
        }]}>
          <Text style={[styles.waitingText, {
            color: theme.textSecondary,
            fontFamily: displayFont,
            fontWeight: 'normal'
          }]}>
            {waitingMessage}
          </Text>
        </View>}

      {actingPlayer && <View>
          <ActionBar key={`${game.currentHandNumber}:${game.currentStreet}:${actingId}:${game.stateVersion || 0}`} actorName={isGuestTurn ? actingPlayer.displayName : null} toCall={toCall} canCheck={canCheck} myStack={actingPlayer.stack} myStreetBet={actingPlayer.currentStreetBet} minRaiseTotal={minRaiseTotal} maxRaiseTotal={maxRaiseTotal} chipDenominations={chipDenominations} raiseAllowed={raiseAllowed} canStraddle={false} straddleAmount={game.straddleAmount} busy={busy} onFold={handleFold} onCheck={handleCheck} onCall={handleCall} onRaise={handleRaise} allInAllowed={raiseAllowed || maxRaiseTotal <= game.currentBetToMatch} onAllIn={handleAllIn} onStraddle={handleStraddle} />
        </View>}

      </ScrollView></View>
      <Sheet visible={menuVisible} title="Table menu" onClose={() => setMenuVisible(false)}>
        {isHost && <Button variant="secondary" label="Invite friends or a group" onPress={()=>{setMenuVisible(false);navigation.navigate('Invite',{kind:'game',targetId:gameCode,targetName:`Table ${gameCode}`});}} />}
        <Text style={{
        color: theme.textSecondary
      }}>Game {gameCode} · {isHost ? 'You are the host' : 'Player controls'} · {formatElapsed(sessionElapsedMs)}{handsPerHour !== null ? ` · ${handsPerHour}/hr` : ''}</Text>
        <Text style={{
        color: theme.textSecondary,
        fontSize: 13
      }}>Game</Text>
        <Button variant="secondary" label="Session stats" onPress={() => {
        setMenuVisible(false);
        navigation.navigate('SessionStats', {
          gameCode
        });
      }} />
        {iCanStraddle && <Button variant="secondary" label={`Post straddle · ${game.straddleAmount}`} disabled={busy} onPress={() => {
        setMenuVisible(false);
        handleStraddle();
      }} />}
        <Button variant="secondary" label="Hand history" onPress={() => {
        setMenuVisible(false);
        navigation.navigate('HandHistory', {
          gameCode
        });
      }} />
        <Button variant="secondary" label="Back to Home" hint="Keeps your seat and chips; return with Resume game" onPress={() => {
        setMenuVisible(false);
        navigation.popTo('Home');
      }} />
        <Text style={{
        color: theme.textSecondary,
        fontSize: 13
      }}>Appearance</Text>
        {Platform.OS !== 'web' && <Button variant="secondary" label={`Use ${tableOrientation === 'landscape' ? 'portrait' : 'landscape'}`} onPress={toggleTableOrientation} />}
        <View style={{
        minHeight: 48,
        justifyContent: 'center'
      }}><ThemeToggle /></View>
        <Text style={{
        color: theme.textSecondary,
        fontSize: 13
      }}>Players & chips</Text>
        {me?.seatIndex != null && <Button variant="secondary" label={myPendingRebuyRequest ? 'Rebuy pending' : 'Add chips / rebuy'} disabled={busy || liveInCurrentHand || !!myPendingRebuyRequest} onPress={() => {
        setMenuVisible(false);
        setRebuyTargetId(null);
        setRebuyAmount(String(game.defaultBuyIn));
        setRebuyModalVisible(true);
      }} />}
        {liveInCurrentHand && <Text style={{
        color: theme.textSecondary
      }}>You can add chips after folding or between hands.</Text>}
        {isHost && <>
          <Button variant="secondary" label={`Rebuy requests (${pendingRebuyRequests.length})`} onPress={() => {
          setMenuVisible(false);
          setRebuyRequestsModalVisible(true);
        }} />
          <Button variant="secondary" label={onBreak ? 'Resume play' : 'Take a break'} disabled={busy || !betweenHands} onPress={() => {
          setMenuVisible(false);
          onBreak ? handleResumeGame() : handleTakeBreak();
        }} />
          <Button variant="secondary" label="Undo last action" disabled={busy || !canUndo} onPress={() => {
          setMenuVisible(false);
          handleUndo();
        }} />
          <Text style={{
          color: theme.textSecondary,
          fontSize: 13,
          marginTop: 12
        }}>Session controls</Text>
          <Button variant="danger" label="End session" disabled={busy || !betweenHands} onPress={() => {
          setMenuVisible(false);
          handleEndSession();
        }} />
          {!betweenHands && <Text style={{
          color: theme.textSecondary
        }}>Finish this hand before taking a break or ending the session.</Text>}
        </>}
        {!isHost && me?.seatIndex != null && <Button variant="danger" label="Leave your seat" disabled={busy || !canLeave} onPress={() => {
        setMenuVisible(false);
        handleLeaveGame();
      }} />}
      </Sheet>
      <Sheet visible={!!guestMenuId} title={players.find(p => p.id === guestMenuId)?.displayName || 'Guest controls'} onClose={() => setGuestMenuId(null)}>
        {(() => {
        const guest = players.find(p => p.id === guestMenuId);
        const guestLive = !!game.currentStreet && guest?.isActive && !guest?.isFolded;
        return <><Text style={{
            color: theme.textSecondary
          }}>You manage this guest's actions when their turn arrives.</Text>
            <Button label="Add chips / rebuy" disabled={busy || !guest || guestLive} onPress={() => {
            setGuestMenuId(null);
            openRebuyFor(guest);
          }} />
            {guestLive && <Text style={{
            color: theme.textSecondary
          }}>Finish the hand or fold before adding chips.</Text>}
          </>;
      })()}
      </Sheet>

      <AwardPotModal error={sheetError} visible={awardModalVisible} pot={game.pot} players={seatedPlayers} dealerSeatIndex={game.dealerSeatIndex} seatCount={game.seatCount} busy={busy} onConfirm={handleAward} onCancel={() => setAwardModalVisible(false)} />


      <Sheet visible={rebuyModalVisible} title={rebuyTargetId ? `Add chips · ${rebuyTarget?.displayName || 'Guest'}` : 'Add chips / rebuy'} onClose={() => {
      if (!busy) {
        setRebuyModalVisible(false);
        setRebuyTargetId(null);
      }
    }} footer={<Button label="Confirm added chips" busy={busy} onPress={confirmRebuy} />}>
        <Notice error message={sheetError} /><Field numeric label="Amount to add · chips" value={rebuyAmount} onChangeText={setRebuyAmount} keyboardType="number-pad" />
        <Text style={{
        color: theme.textSecondary,
        fontFamily: monoFont,
        lineHeight: 24
      }}>Current {(rebuyTarget || me)?.stack || 0} + added {Number(rebuyAmount) || 0} = stack {((rebuyTarget || me)?.stack || 0) + (Number(rebuyAmount) || 0)}</Text>
        <Notice message={!isHost ? 'Your host confirms the request before chips are added.' : 'This also increases the player’s total buy-in.'} />
      </Sheet>
      <Sheet visible={rebuyRequestsModalVisible} title="Rebuy requests" onClose={() => {
      if (!busy) setRebuyRequestsModalVisible(false);
    }}>
        <Notice error message={sheetError} />{pendingRebuyRequests.length ? pendingRebuyRequests.map(r => <View key={r.id} style={{
        padding: 16,
        borderRadius: 16,
        backgroundColor: theme.surfaceAlt,
        gap: 14
      }}><Text style={{
          color: theme.text,
          fontFamily: displayFont,
          fontSize: 18
        }}>{r.displayName} requests <Text style={{
            fontFamily: monoFont
          }}>+{r.amount}</Text></Text><View style={{
          flexDirection: 'row',
          gap: 10
        }}><Button style={{
            flex: 1
          }} variant="secondary" label="Decline" disabled={busy} onPress={() => handleDenyRebuy(r.id)} /><Button style={{
            flex: 1
          }} label="Approve" disabled={busy} onPress={() => handleApproveRebuy(r.id)} /></View></View>) : <Notice message="No pending requests. Players can request more chips from their table menu." />}
      </Sheet>
      <Sheet visible={joinSeatModalVisible} title="Your seat & buy-in" onClose={() => {
      if (!busy) setJoinSeatModalVisible(false);
    }} footer={<Button label="Confirm seat & buy-in" busy={busy} disabled={joinSeatIndex == null} onPress={confirmJoinSeat} />}>
        <Notice error message={sheetError} />
        <Text style={{
        color: theme.textSecondary
      }}>Choose a seat</Text><View style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8
      }}>{emptySeats.map(i => <Button key={i} variant={joinSeatIndex === i ? 'primary' : 'secondary'} label={`Seat ${i + 1}`} onPress={() => setJoinSeatIndex(i)} />)}</View><Field numeric label="Buy-in · chips" value={joinBuyIn} onChangeText={setJoinBuyIn} keyboardType="number-pad" />
        <Notice message={hasBankedStack ? `You have ${me.stack} banked. Enter 0 to return without adding chips.` : 'Your chips are added only after confirmation.'} />
      </Sheet>
    </SafeAreaView>;
}
const styles = StyleSheet.create({
  container: {
    flex: 1
  },
  info: {
    textAlign: 'center',
    marginTop: 40
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: 1
  },
  // Bumped from 12pt/secondary: this one line carries the game code, hand number and the stakes everyone is
  // playing for, read across a lit table at arm's length. It was the smallest, faintest text on the screen.
  headerText: {
    fontSize: 13,
    letterSpacing: 0.2
  },
  hostCol: {
    alignItems: 'center'
  },
  hostHint: {
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 8,
    paddingHorizontal: 20
  },
  waitingBar: {
    borderTopWidth: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12
  },
  waitingText: {
    fontSize: 14,
    textAlign: 'center'
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  rebuyLink: {
    fontSize: 13,
    fontWeight: '600'
  },
  rebuyRequestsBadge: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden'
  },
  breakBanner: {
    alignItems: 'center',
    paddingVertical: 8
  },
  breakBannerText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.5
  },
  joinBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10
  },
  joinBannerText: {
    fontSize: 14
  },
  joinBannerBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8
  },
  joinBannerBtnText: {
    fontSize: 13,
    fontWeight: '700'
  },
  seatChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14
  },
  seatChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1
  },
  seatChipText: {
    fontSize: 13,
    fontWeight: '600'
  },
  body: {
    flex: 1,
    minHeight: 140
  },
  compactPot: {
    margin: 12,
    padding: 12,
    alignItems: 'center',
    borderBottomWidth: 1
  },
  seatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 7,
    paddingBottom: 16
  },
  hostRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    marginBottom: 8,
    justifyContent: 'center'
  },
  // Host controls (Deal Next Hand / Next Street / Award Pot) sized to the same 44pt+ touch-target standard as the
  // action bar — the host taps these once per street all night, usually with the phone flat on the table.
  hostBtn: {
    minHeight: 48,
    minWidth: 170,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  hostBtnOutline: {
    backgroundColor: 'transparent',
    borderWidth: 1
  },
  hostBtnText: {
    fontWeight: '700',
    fontSize: 15
  },
  actingForLabel: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 10
  },
  yourTurnLabel: {
    fontSize: 17,
    lineHeight: 26,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 10,
    letterSpacing: 0.5
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 24
  },
  modal: {
    borderRadius: 10,
    padding: 22,
    maxWidth: 340,
    alignSelf: 'center',
    width: '100%'
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 14
  },
  input: {
    height: 46,
    borderRadius: 6,
    paddingHorizontal: 14,
    fontSize: 15,
    borderWidth: 1,
    marginBottom: 14
  },
  hint: {
    fontSize: 11,
    marginTop: -8,
    marginBottom: 14
  },
  modalBtns: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  cancelText: {
    fontSize: 15,
    minHeight: 48,
    paddingVertical: 12
  },
  confirmBtn: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 6
  },
  confirmText: {
    fontWeight: '600'
  },
  requestRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1
  },
  requestText: {
    fontSize: 14,
    flex: 1,
    marginRight: 10
  },
  requestActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14
  },
  denyText: {
    fontSize: 13,
    fontWeight: '600'
  },
  approveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6
  },
  approveText: {
    fontSize: 13,
    fontWeight: '600'
  },
  doneRow: {
    alignItems: 'center',
    marginTop: 16
  }
});
