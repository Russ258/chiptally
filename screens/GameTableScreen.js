import React, { useEffect, useLayoutEffect, useState, useMemo, useRef, useCallback } from 'react';
import { View, Text, Image, Switch, TouchableOpacity, StyleSheet, ScrollView, Platform, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { activateKeepAwakeAsync, deactivateKeepAwake, isAvailableAsync } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useLiveGame } from '../hooks/useLiveGame';
import { useSettled } from '../hooks/useSettled';
import { useSessionLink } from '../hooks/useSessionLink';
import LoadState from '../components/LoadState';
import { actionGuard, controlsKey, seatSummary } from '../lib/tableActions';
import { parseChipAmount } from '../lib/amounts';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { Field, Notice } from '../components/PhoneUI';
import { INVITATIONS_ENABLED } from '../lib/features';
import { monoFont, displayFont } from '../theme/fonts';
import Wordmark from '../components/Wordmark';
import Glass from '../components/Glass';
import ActionBar from '../components/ActionBar';
import Button from '../components/Button';
import Sheet from '../components/Sheet';
import TableBoard from '../components/TableBoard';
import ThemeToggle from '../components/ThemeToggle';
import AwardPotModal from '../components/AwardPotModal';
import { canStraddle, checkChipConservation, computeMinRaiseTotal, canPlayerRaise, captureGameState } from '../lib/pokerLogic';
import { DEFAULT_CHIP_DENOM_MULTIPLIERS } from '../lib/constants';
import { submitAction, advanceStreet, startHand, awardPot, rebuy, requestRebuy, approveRebuy, denyRebuy, claimSeat, leaveGame, setBreak, undoLastAction, endSession } from '../lib/firestoreTransactions';

const streets = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River' };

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
    gameConfirmed,
    playersConfirmed,
    error: loadError,
    retry: retryLoad
  } = useLiveGame(gameCode);
  useSessionLink(user.uid, gameCode, players.some(player => player.id === user.uid));
  const [sheetError, setSheetError] = useState(null);
  const [awardModalVisible, setAwardModalVisible] = useState(false);
  const awardStateRef = useRef(null);
  const [rebuyModalVisible, setRebuyModalVisible] = useState(false);
  const [rebuyAmount, setRebuyAmount] = useState('');
  const [rebuyTargetId, setRebuyTargetId] = useState(null);
  const [rebuyRequests, setRebuyRequests] = useState([]);
  const [rebuyRequestsModalVisible, setRebuyRequestsModalVisible] = useState(false);
  const [joinSeatModalVisible, setJoinSeatModalVisible] = useState(false);
  const [joinSeatIndex, setJoinSeatIndex] = useState(null);
  const [joinBuyIn, setJoinBuyIn] = useState('');
  const [busy, setBusy] = useState(false);
  // The next player's buttons can appear exactly where the last tap landed, so they stay off for a moment.
  const settled = useSettled(controlsKey(game));
  const locked = busy || !settled;
  const busyRef = useRef(false);
  const [requestError, setRequestError] = useState(null);
  const [requestAttempt, setRequestAttempt] = useState(0);
  const [menuVisible, setMenuVisible] = useState(false);
  const [guestMenuId, setGuestMenuId] = useState(null);
  const [bodySize, setBodySize] = useState({
    width: 0,
    height: 0
  });
  const measureTable = useCallback(({ nativeEvent: { layout: { width, height } } }) => {
    setBodySize(prev => prev.width === width && prev.height === height ? prev : { width, height });
  }, []);
  const [tableOrientation, setTableOrientation] = useState('portrait');

  const [sound, setSound] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem('chiptally:chipSounds').then(value => setSound(value === 'on')).catch(() => {});
  }, []);
  const toggleSound = enabled => {
    setSound(enabled);
    AsyncStorage.setItem('chiptally:chipSounds', enabled ? 'on' : 'off').catch(() => {});
  };

  const [reconnecting, setReconnecting] = useState(false);
  useFocusEffect(useCallback(() => {
    setReconnecting(false);
    if (gameConfirmed) return;
    const timer = setTimeout(() => setReconnecting(true), 2000);
    return () => clearTimeout(timer);
  }, [gameCode, gameConfirmed]));

  const playing = game?.status === 'active' && !game.onBreak && !loadError;
  useFocusEffect(useCallback(() => {
    if (!playing) return;
    const tag = `table-${gameCode}-${Date.now()}`;
    const lock = isAvailableAsync().then(available => available && activateKeepAwakeAsync(tag));
    lock.catch(() => {}); // Browsers can deny wake locks even when supported.
    return () => { lock.then(result => result !== false && deactivateKeepAwake(tag)).catch(() => {}); };
  }, [playing, gameCode]));

  // Clears stale form errors when a different table sheet opens or closes.
  useEffect(() => {
    setSheetError(null);
  }, [awardModalVisible, rebuyModalVisible, rebuyRequestsModalVisible, joinSeatModalVisible]);

  // Upright unless this player chose landscape from the table menu.
  useEffect(() => {
    AsyncStorage.getItem('chiptally-table-orientation').then(val => {
      if (val === 'landscape') setTableOrientation('landscape');
    }).catch(() => {});
  }, []);

  // The navigator is the only thing that sets orientation. On iPhone its setting overrides a separate
  // expo-screen-orientation lock, so using both let the table turn sideways and get stuck there.
  useLayoutEffect(() => {
    navigation.setOptions({ orientation: tableOrientation });
  }, [navigation, tableOrientation]);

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
  const wide = viewportWidth >= 560 && viewportWidth > viewportHeight;
  const seatedIds = useMemo(() => seatedPlayers.map(p => p.id), [seatedPlayers]);
  const occupantOf = seatIndex => players.find(p => p.seatIndex === seatIndex);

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
  const iCanStraddle = raiseAllowed && canStraddle(game, actingPlayer.seatIndex)
    && game.straddleAmount > game.currentBetToMatch && game.straddleAmount <= maxRaiseTotal;
  // Games created before chip denominations existed won't have this field — fall back to multiples of the big
  // blind so old games still get a sensible set of quick-raise buttons instead of crashing on an undefined array.
  const chipDenominations = game.chipDenominations || DEFAULT_CHIP_DENOM_MULTIPLIERS.map(m => m * game.bigBlind);
  const pendingRebuyRequests = rebuyRequests.filter(r => r.status === 'pending');
  const myPendingRebuyRequest = pendingRebuyRequests.find(r => r.uid === user.uid);
  // Mirrors the transaction-level no-add-ons-while-live guard: don't offer a Rebuy button that would only error.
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
    if (turnPlayer) waitingMessage = `Waiting for ${turnPlayer.displayName}…`;
    else if (canAwardPot) waitingMessage = 'Showdown — waiting for the host to award the pot';
    else if (canAdvanceStreet) {
      waitingMessage = noMoreBettingPossible ? 'All-in — waiting for the host to run out the board' : 'Betting complete — waiting for the host to deal the next street';
    } else if (betweenHands) {
      waitingMessage = game.onBreak ? 'On break — waiting for the host to resume' : 'Waiting for the host to deal the next hand';
    }
  }
  const emptySeats = Array.from({
    length: game.seatCount
  }, (_, i) => i).filter(i => !occupantOf(i));
  const canJoinSeat = !!me && me.seatIndex === null && betweenHands;
  const canLeave = !!me && me.seatIndex !== null && betweenHands && !isHost;
  const onBreak = !!game.onBreak;
  const canUndo = isHost && !onBreak && !!game.undoSnapshot && game.undoSnapshot.forHandNumber === game.currentHandNumber;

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
  // Confirmation callbacks retain the revision the player saw when tapping.
  const play = (action, amount = null, impact = Haptics.ImpactFeedbackStyle.Light) => {
    Haptics.impactAsync(impact);
    return runAction(() => submitAction(gameCode, user.uid, actingId, action, amount, seatedIds, expectedState));
  };
  const handleCheck = () => play('check');
  const handleFold = () => {
    if (!actionGuard('fold', toCall, actingPlayer.stack)) return play('fold');
    alert('Check for free instead?', isGuestTurn ? `${actingPlayer.displayName} can stay in this hand for free.` : 'You can stay in this hand without adding chips.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Fold anyway', style: 'destructive', onPress: () => play('fold') },
      { text: 'Check', onPress: handleCheck },
    ]);
  };
  const confirmAllIn = (action, title, label) => {
    const owner = isGuestTurn ? `${actingPlayer.displayName}’s` : 'your';
    alert(title, `Add ${owner} remaining ${actingPlayer.stack} chips to the pot?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: label, style: 'destructive', onPress: () => play(action, null, Haptics.ImpactFeedbackStyle.Heavy) },
    ]);
  };
  const handleCall = () => {
    if (actionGuard('call', toCall, actingPlayer.stack)) return confirmAllIn('call', 'Call all-in?', 'Call all-in');
    return play('call', null, Haptics.ImpactFeedbackStyle.Medium);
  };
  const handleAllIn = () => confirmAllIn('allin', isGuestTurn ? `All-in for ${actingPlayer.displayName}?` : 'Go all-in?', 'All-in');
  const handleRaise = amount => play('raise', amount, Haptics.ImpactFeedbackStyle.Medium);
  const handleStraddle = () => game.straddleAmount === maxRaiseTotal
    ? confirmAllIn('straddle', 'Straddle all-in?', 'Straddle') : play('straddle');
  const handleNextStreet = () => runAction(() => advanceStreet(gameCode, seatedIds, expectedState));
  const handleDealNextHand = () => runAction(() => startHand(gameCode, seatedIds, expectedState));
  const handleAward = potAwards => runAction(async () => {
    await awardPot(gameCode, potAwards, seatedIds, awardStateRef.current);
    setAwardModalVisible(false);
  });
  const handleEndSession = () => {
    alert('End game?', 'This ends the game for everyone and opens the settlement. No more hands can be dealt.', [{
      text: 'Cancel',
      style: 'cancel'
    }, {
      text: 'End game',
      style: 'destructive',
      onPress: () => runAction(() => endSession(gameCode, expectedState))
    }]);
  };

  const openRebuyFor = player => {
    setRebuyTargetId(player?.id ?? null);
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
    alert('Leave your seat?', `${seatSummary(me)}\n\nYour stack stays banked for settlement. Rejoin between hands to play again.`, [{
      text: 'Cancel',
      style: 'cancel'
    }, {
      text: 'Leave',
      style: 'destructive',
      onPress: () => runAction(() => leaveGame(gameCode, user.uid, expectedState)).then(ok => ok && navigation.popToTop())
    }]);
  };
  const stage = onBreak ? 'On break' : canAwardPot ? 'Showdown' : streets[game.currentStreet] || 'Between hands';
  return <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <View style={styles.identity}>
          <Image source={require('../assets/chip-logo.png')} accessible={false}
            style={[styles.logo, { tintColor: theme.accent }]} />
          {wide && <Wordmark width={86} />}
          <Text style={[styles.headerText, { color: theme.textSecondary }]}>#{gameCode}</Text>
        </View>
        <View style={styles.stage}>
          <Text style={[styles.stageText, { color: theme.tableAccent }]}>{stage}</Text>
          {wide && game.currentStreet && <View style={styles.progress}>
            {Object.keys(streets).map(street => <View key={street} style={[styles.tick, {
              backgroundColor: game.currentStreet === street ? theme.tableAccent : theme.railLight,
            }]} />)}
          </View>}
        </View>
        <View style={styles.headerRight}>
          <Text style={[styles.headerText, { color: theme.textSecondary }]}>
            Hand {game.currentHandNumber}{wide ? '   ' : '\n'}{game.smallBlind}/{game.bigBlind}
          </Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Table menu"
            onPress={() => setMenuVisible(true)} style={[styles.menu, { borderColor: theme.border, backgroundColor: theme.surface }]}>
            <Text style={{ color: theme.text, fontSize: 17, letterSpacing: 1 }}>•••</Text>
          </TouchableOpacity>
        </View>
      </View>
      {isHost && pendingRebuyRequests.length > 0 && <Button variant="secondary"
        label={`Rebuys (${pendingRebuyRequests.length})`} onPress={() => setRebuyRequestsModalVisible(true)} />}

      {reconnecting && !gameConfirmed && <View style={[styles.breakBanner, { backgroundColor: theme.accentSoft }]}>
        <Text accessibilityLiveRegion="polite" style={{ color: theme.text }}>Reconnecting…</Text>
      </View>}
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
        fontFamily: monoFont
      }]}>Rebuy of {myPendingRebuyRequest.amount} sent. Waiting for the host to approve.</Text></View>}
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

      <View style={styles.body} onLayout={measureTable}>
        {bodySize.width > 0 && <TableBoard key={gameCode} game={game} players={seatedPlayers} width={bodySize.width}
          height={bodySize.height} userId={user.uid} chipLeaderId={chipLeaderId} onGuestPress={isHost ? setGuestMenuId : undefined}
          confirmed={gameConfirmed && playersConfirmed && checkChipConservation(game, players)} sound={sound} />}
      </View>

      <Glass overlay style={[styles.dock, {
        maxHeight: Math.max(80, viewportHeight * (wide ? 0.34 : 0.43)),
      }]}>
      <ScrollView style={{ flexGrow: 0 }} keyboardShouldPersistTaps="handled">
        {betweenHands && <View style={[styles.dockRow, isHost && !wide && styles.dockWrap]}>
          {isHost && <Button label={onBreak ? 'Resume play' : 'Deal Next Hand'} style={wide ? styles.mainAction : styles.fullAction}
            variant={me?.seatIndex != null && me.stack === 0 && !onBreak ? 'secondary' : 'primary'}
            busy={busy} disabled={!settled} onPress={onBreak ? handleResumeGame : handleDealNextHand} />}
          {!!waitingMessage && <Text style={[styles.waiting, { color: theme.textSecondary }]}>{waitingMessage}</Text>}
          {me?.seatIndex != null && <Button label={myPendingRebuyRequest ? 'Rebuy pending' : 'Rebuy'}
            variant={me.stack === 0 ? 'primary' : 'secondary'} style={isHost && !wide && styles.halfAction}
            disabled={locked || !!myPendingRebuyRequest} onPress={() => openRebuyFor()} />}
          {isHost && <Button label="End game" variant="danger" style={!wide && styles.halfAction}
            disabled={locked} onPress={handleEndSession} />}
        </View>}
        {isHost && canAdvanceStreet && <View style={styles.dockRow}>
          <Button label={noMoreBettingPossible ? 'Run It Out' : 'Next Street'} busy={busy} disabled={!settled}
            style={styles.mainAction} onPress={handleNextStreet} />
          {noMoreBettingPossible && <Text style={[styles.waiting, { color: theme.textSecondary }]}>Deal through to showdown</Text>}
        </View>}
        {isHost && canAwardPot && <View style={styles.dockRow}>
          <Button label="Award Pot" busy={busy} disabled={!settled} style={styles.mainAction} onPress={() => {
            awardStateRef.current = expectedState;
            setAwardModalVisible(true);
          }} />
        </View>}
        {!betweenHands && !!waitingMessage && <View style={styles.dockRow}>
          <Text style={[styles.waiting, { color: theme.textSecondary }]}>{waitingMessage}</Text>
        </View>}
        {actingPlayer && <ActionBar
          key={JSON.stringify([game.currentHandNumber, game.currentStreet, actingId, game.currentBetToMatch])}
          actorName={isGuestTurn ? actingPlayer.displayName : null} pot={game.pot} toCall={toCall} canCheck={canCheck}
          myStack={actingPlayer.stack} myStreetBet={actingPlayer.currentStreetBet}
          minRaiseTotal={minRaiseTotal} maxRaiseTotal={maxRaiseTotal} chipDenominations={chipDenominations}
          raiseAllowed={raiseAllowed} canStraddle={iCanStraddle} straddleAmount={game.straddleAmount}
          busy={locked} onFold={handleFold} onCheck={handleCheck} onCall={handleCall} onRaise={handleRaise}
          allInAllowed={raiseAllowed || maxRaiseTotal <= game.currentBetToMatch}
          onAllIn={handleAllIn} onStraddle={handleStraddle} />}
      </ScrollView>
      </Glass>
      <Sheet visible={menuVisible} title="Table menu" onClose={() => setMenuVisible(false)}>
        {INVITATIONS_ENABLED && isHost && <Button variant="secondary" label="Invite friends or a group" onPress={()=>{setMenuVisible(false);navigation.navigate('Invite',{kind:'game',targetId:gameCode,targetName:`Table ${gameCode}`});}} />}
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
      }}>Appearance & sound</Text>
        <View style={styles.setting}>
          <Text style={{ fontFamily: displayFont, color: theme.text }}>Chip sounds</Text>
          <Switch accessibilityLabel="Chip sounds" hitSlop={8} trackColor={{ true: theme.accent }}
            value={sound} onValueChange={toggleSound} />
        </View>
        {Platform.OS !== 'web' && <Button variant="secondary" label={`Use ${tableOrientation === 'landscape' ? 'portrait' : 'landscape'}`} onPress={() => { setMenuVisible(false); toggleTableOrientation(); }} />}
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
        openRebuyFor();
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
          <Button variant="danger" label="End game" disabled={busy || !betweenHands} onPress={() => {
          setMenuVisible(false);
          handleEndSession();
        }} />
          {!betweenHands && <Text style={{
          color: theme.textSecondary
        }}>Finish this hand before taking a break or ending the game.</Text>}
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

      {awardModalVisible && <AwardPotModal error={sheetError} pot={game.pot} players={seatedPlayers} dealerSeatIndex={game.dealerSeatIndex} seatCount={game.seatCount} busy={busy} onConfirm={handleAward} onCancel={() => setAwardModalVisible(false)} />}


      <Sheet visible={rebuyModalVisible} title={rebuyTargetId ? `Add chips · ${rebuyTarget?.displayName || 'Guest'}` : 'Add chips / rebuy'} onClose={() => {
      if (!busy) {
        setRebuyModalVisible(false);
        setRebuyTargetId(null);
      }
    }} footer={<Button label={isHost ? 'Confirm added chips' : 'Request rebuy'} busy={busy} onPress={confirmRebuy} />}>
        <Notice error message={sheetError} />
        <Text style={{ color: theme.textSecondary, fontFamily: monoFont }}>Table buy-in · {game.defaultBuyIn} chips</Text>
        <View style={styles.presets}>
          {[0.5, 1, 2].map(multiplier => {
            const amount = Math.max(1, Math.round(game.defaultBuyIn * multiplier));
            return <Button key={multiplier} label={`${multiplier}×`} hint={`Add ${amount} chips`}
              style={{ flex: 1 }} variant={Number(rebuyAmount) === amount ? 'primary' : 'secondary'}
              disabled={busy || !Number.isSafeInteger(amount)}
              onPress={() => { setRebuyAmount(String(amount)); setSheetError(null); }} />;
          })}
        </View>
        <Field numeric label="Amount to add · chips" value={rebuyAmount} onChangeText={setRebuyAmount} keyboardType="number-pad" />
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, minHeight: 52 },
  headerText: { fontFamily: monoFont, fontSize: 12, textAlign: 'right' },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  logo: { width: 24, height: 24 },
  stage: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  stageText: { fontFamily: displayFont, textTransform: 'uppercase', letterSpacing: 1.2, fontSize: 12, textAlign: 'center' },
  progress: { flexDirection: 'row', gap: 4 },
  tick: { height: 3, width: 12, borderRadius: 2 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  menu: { minWidth: 44, minHeight: 44, borderRadius: 15, borderWidth: 1, justifyContent: 'center', alignItems: 'center' },
  setting: { flexDirection: 'row', minHeight: 44, alignItems: 'center', justifyContent: 'space-between' },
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
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8
  },
  joinBannerBtnText: {
    fontSize: 13,
    fontWeight: '700'
  },
  body: {
    flex: 1,
    minHeight: 0
  },
  dock: { minHeight: 48, marginHorizontal: 8, marginBottom: 6, marginTop: 4 },
  dockRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 14, paddingVertical: 8, gap: 10, minHeight: 48,
  },
  mainAction: { flex: 1, maxWidth: 380 },
  dockWrap: { flexWrap: 'wrap' },
  fullAction: { flexGrow: 1, flexBasis: '100%' },
  halfAction: { flexGrow: 1, flexBasis: '40%' },
  waiting: { flex: 1, fontFamily: displayFont, fontSize: 15, textAlign: 'center' },
  presets: { flexDirection: 'row', gap: 8 },
});
