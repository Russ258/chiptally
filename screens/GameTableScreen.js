import React, { useEffect, useState, useMemo } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, Alert, Modal, TextInput, SafeAreaView, ScrollView, Platform,
} from 'react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import Seat from '../components/Seat';
import PotDisplay from '../components/PotDisplay';
import ActionBar from '../components/ActionBar';
import AwardPotModal from '../components/AwardPotModal';
import { canStraddle, checkChipConservation } from '../lib/pokerLogic';
import {
  submitAction, advanceStreet, startHand, awardPot, rebuy, requestRebuy, approveRebuy, denyRebuy,
  claimSeat, leaveGame, setBreak, undoLastAction, endSession,
} from '../lib/firestoreTransactions';

export default function GameTableScreen({ route, navigation }) {
  const { gameCode } = route.params;
  const { user } = useAuth();
  const { theme } = useTheme();
  const [game, setGame] = useState(null);
  const [players, setPlayers] = useState([]);
  const [awardModalVisible, setAwardModalVisible] = useState(false);
  const [rebuyModalVisible, setRebuyModalVisible] = useState(false);
  const [rebuyAmount, setRebuyAmount] = useState('');
  const [rebuyRequests, setRebuyRequests] = useState([]);
  const [rebuyRequestsModalVisible, setRebuyRequestsModalVisible] = useState(false);
  const [joinSeatModalVisible, setJoinSeatModalVisible] = useState(false);
  const [joinSeatIndex, setJoinSeatIndex] = useState(null);
  const [joinBuyIn, setJoinBuyIn] = useState('');
  const [busy, setBusy] = useState(false);

  // Locks the device to landscape while at the table (a wide view suits the game), and releases it back to portrait on exit.
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {});
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'games', gameCode), (snap) => {
      if (snap.exists()) setGame({ id: snap.id, ...snap.data() });
    });
    return unsub;
  }, [gameCode]);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'games', gameCode, 'players'), (snap) => {
      setPlayers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return unsub;
  }, [gameCode]);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'games', gameCode, 'rebuyRequests'), (snap) => {
      setRebuyRequests(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return unsub;
  }, [gameCode]);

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
  const seatedPlayers = useMemo(
    () => players.filter((p) => p.seatIndex !== null).sort((a, b) => a.seatIndex - b.seatIndex),
    [players]
  );
  // Fewer players at the table means bigger seat cards, so a short-handed game fills the view as well as a full table does.
  // Capped conservatively so the seat row can't grow tall enough to squeeze the pot/turn-label out of the space below it.
  const seatCountForScale = seatedPlayers.length;
  const seatScale = seatCountForScale <= 2 ? 1.3
    : seatCountForScale === 3 ? 1.15
    : seatCountForScale <= 6 ? 1
    : 0.82;
  const seatedIds = useMemo(() => seatedPlayers.map((p) => p.id), [seatedPlayers]);
  const occupantOf = (seatIndex) => players.find((p) => p.seatIndex === seatIndex);

  // The chip leader crown only makes sense once there's more than one active player and stacks have actually diverged.
  const activeStacks = seatedPlayers.filter((p) => p.isActive).map((p) => p.stack);
  const stacksVary = activeStacks.length > 1 && activeStacks.some((s) => s !== activeStacks[0]);
  const chipLeaderStack = stacksVary ? Math.max(...activeStacks) : null;

  if (!game) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
        <Text style={[styles.info, { color: theme.text }]}>Loading table…</Text>
      </SafeAreaView>
    );
  }

  const turnPlayer = game.currentTurnSeatIndex !== null ? occupantOf(game.currentTurnSeatIndex) : null;
  const isGuestTurn = !!turnPlayer && turnPlayer.id.startsWith('guest_');
  // The host stands in for guest (no-phone) players when it's their turn; everyone else only ever acts for themselves.
  const canActNow = !!turnPlayer && !turnPlayer.isFolded && !turnPlayer.isAllIn
    && (turnPlayer.id === user.uid || (isHost && isGuestTurn));
  const actingPlayer = canActNow ? turnPlayer : null;

  const toCall = actingPlayer ? game.currentBetToMatch - actingPlayer.currentStreetBet : 0;
  const canCheck = toCall <= 0;
  const minRaiseTotal = actingPlayer
    ? Math.min(game.currentBetToMatch + game.bigBlind, actingPlayer.currentStreetBet + actingPlayer.stack) : 0;
  const maxRaiseTotal = actingPlayer ? actingPlayer.currentStreetBet + actingPlayer.stack : 0;
  const iCanStraddle = !!actingPlayer && canStraddle(game, actingPlayer.seatIndex);

  const pendingRebuyRequests = rebuyRequests.filter((r) => r.status === 'pending');
  const myPendingRebuyRequest = pendingRebuyRequests.find((r) => r.uid === user.uid);

  const betweenHands = game.currentTurnSeatIndex === null && !game.currentStreet;
  const canAdvanceStreet = game.currentTurnSeatIndex === null && !!game.currentStreet && game.currentStreet !== 'river';
  const canAwardPot = game.currentTurnSeatIndex === null && game.currentStreet === 'river' && game.pot > 0;

  const emptySeats = Array.from({ length: game.seatCount }, (_, i) => i).filter((i) => !occupantOf(i));
  const canJoinSeat = !!me && me.seatIndex === null && betweenHands;
  const canLeave = !!me && me.seatIndex !== null && betweenHands && !isHost;
  const onBreak = !!game.onBreak;
  const canUndo = isHost && !!game.undoSnapshot && game.undoSnapshot.forHandNumber === game.currentHandNumber;

  // Wraps a poker transaction call with a busy flag and a shared error Alert, so every host/player action fails the same way.
  const runAction = async (fn) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      Alert.alert('Action failed', e.message);
    } finally {
      setBusy(false);
    }
  };

  const actingId = actingPlayer?.id;
  const handleFold = () => runAction(() => submitAction(gameCode, user.uid, actingId, 'fold', null, seatedIds));
  const handleCheck = () => runAction(() => submitAction(gameCode, user.uid, actingId, 'check', null, seatedIds));
  const handleCall = () => runAction(() => submitAction(gameCode, user.uid, actingId, 'call', null, seatedIds));
  const handleRaise = (amount) => runAction(() => submitAction(gameCode, user.uid, actingId, 'raise', amount, seatedIds));
  const handleAllIn = () => runAction(() => submitAction(gameCode, user.uid, actingId, 'allin', null, seatedIds));
  const handleStraddle = () => runAction(() => submitAction(gameCode, user.uid, actingId, 'straddle', null, seatedIds));
  const handleNextStreet = () => runAction(() => advanceStreet(gameCode, seatedIds));
  const handleDealNextHand = () => runAction(() => startHand(gameCode, seatedIds));
  const handleAward = (potAwards) => runAction(async () => {
    await awardPot(gameCode, potAwards, seatedIds);
    setAwardModalVisible(false);
  });

  const handleEndSession = () => {
    Alert.alert('End Session', 'Finish the game and go to settlement?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End Session', style: 'destructive', onPress: () => runAction(() => endSession(gameCode)) },
    ]);
  };

  // The host's own rebuy applies immediately; everyone else's rebuy files a request the host must approve.
  const confirmRebuy = () => {
    const amt = parseInt(rebuyAmount, 10);
    if (!amt || amt <= 0) {
      Alert.alert('Invalid amount', 'Enter a rebuy amount greater than 0.');
      return;
    }
    const submit = isHost
      ? rebuy(gameCode, user.uid, amt)
      : requestRebuy(gameCode, user.uid, me?.displayName || 'Player', amt);
    runAction(() => submit).then(() => {
      setRebuyModalVisible(false);
      setRebuyAmount('');
      if (!isHost) Alert.alert('Requested', 'Waiting for the host to approve your rebuy.');
    });
  };

  const handleApproveRebuy = (requestId) => runAction(() => approveRebuy(gameCode, requestId));
  const handleDenyRebuy = (requestId) => runAction(() => denyRebuy(gameCode, requestId));

  const handleTakeBreak = () => runAction(() => setBreak(gameCode, true));
  const handleResumeGame = () => runAction(() => setBreak(gameCode, false));

  const handleUndo = () => runAction(() => undoLastAction(gameCode));

  const openJoinSeat = () => {
    setJoinSeatIndex(emptySeats[0] ?? null);
    setJoinBuyIn(String(game.defaultBuyIn));
    setJoinSeatModalVisible(true);
  };

  const confirmJoinSeat = () => {
    const amt = parseInt(joinBuyIn, 10);
    if (joinSeatIndex === null) {
      Alert.alert('Pick a seat', 'Choose an empty seat to sit in.');
      return;
    }
    if (!amt || amt <= 0) {
      Alert.alert('Invalid buy-in', 'Enter a buy-in amount greater than 0.');
      return;
    }
    if (occupantOf(joinSeatIndex)) {
      Alert.alert('Seat taken', 'Someone just took that seat, pick another.');
      setJoinSeatIndex(null);
      return;
    }
    runAction(() => claimSeat(gameCode, user.uid, joinSeatIndex, amt)).then(() => {
      setJoinSeatModalVisible(false);
      setJoinBuyIn('');
    });
  };

  const handleLeaveGame = () => {
    Alert.alert('Leave Game', "Leave this game? You can't act again until you rejoin.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => runAction(() => leaveGame(gameCode, user.uid)).then(() => navigation.popToTop()),
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <Text style={[styles.headerText, { color: theme.textSecondary, fontFamily: monoFont }]}>
          #{gameCode} · Hand {game.currentHandNumber} · ${game.smallBlind}/${game.bigBlind}
        </Text>
        {game.status === 'active' && (
          <View style={styles.headerRight}>
            <TouchableOpacity onPress={() => navigation.navigate('HandHistory', { gameCode })}>
              <Text style={[styles.rebuyLink, { color: theme.textSecondary }]}>History</Text>
            </TouchableOpacity>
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
            ) : (
              <TouchableOpacity onPress={() => setRebuyModalVisible(true)}>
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

      <View style={styles.body}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.seatStrip}
          contentContainerStyle={[styles.seatStripContent, seatedPlayers.length <= 4 && styles.seatStripCentered]}
        >
          {seatedPlayers.map((p) => (
            <Seat
              key={p.id}
              player={p}
              isDealer={game.dealerSeatIndex === p.seatIndex}
              isSB={game.sbSeatIndex === p.seatIndex}
              isBB={game.bbSeatIndex === p.seatIndex}
              isTurn={game.currentTurnSeatIndex === p.seatIndex}
              isMe={p.id === user.uid}
              isChipLeader={chipLeaderStack !== null && p.isActive && p.stack === chipLeaderStack}
              isLastAggressor={game.lastAggressorSeatIndex === p.seatIndex}
              scale={seatScale}
            />
          ))}
        </ScrollView>

        <View style={styles.potArea}>
          <PotDisplay pot={game.pot} street={game.currentStreet} currentBetToMatch={game.currentStreet ? game.currentBetToMatch : 0} />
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
        <View style={styles.hostRow}>
          <TouchableOpacity style={[styles.hostBtn, { backgroundColor: theme.accent }]} onPress={handleNextStreet} disabled={busy}>
            <Text style={[styles.hostBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Next Street</Text>
          </TouchableOpacity>
        </View>
      )}

      {isHost && canAwardPot && (
        <View style={styles.hostRow}>
          <TouchableOpacity style={[styles.hostBtn, { backgroundColor: theme.accent }]} onPress={() => setAwardModalVisible(true)} disabled={busy}>
            <Text style={[styles.hostBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Award Pot</Text>
          </TouchableOpacity>
        </View>
      )}

      {actingPlayer && (
        <View>
          <ActionBar
            toCall={toCall}
            canCheck={canCheck}
            myStack={actingPlayer.stack}
            myStreetBet={actingPlayer.currentStreetBet}
            pot={game.pot}
            minRaiseTotal={minRaiseTotal}
            maxRaiseTotal={maxRaiseTotal}
            canStraddle={iCanStraddle}
            straddleAmount={game.straddleAmount}
            onFold={handleFold}
            onCheck={handleCheck}
            onCall={handleCall}
            onRaise={handleRaise}
            onAllIn={handleAllIn}
            onStraddle={handleStraddle}
          />
        </View>
      )}

      <AwardPotModal
        visible={awardModalVisible}
        pot={game.pot}
        players={players}
        dealerSeatIndex={game.dealerSeatIndex}
        seatCount={game.seatCount}
        onConfirm={handleAward}
        onCancel={() => setAwardModalVisible(false)}
      />

      <Modal
        visible={rebuyModalVisible}
        transparent
        animationType="slide"
        supportedOrientations={['landscape', 'landscape-left', 'landscape-right']}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Rebuy</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              value={rebuyAmount}
              onChangeText={setRebuyAmount}
              keyboardType="number-pad"
              placeholder="Amount ($)"
              placeholderTextColor={theme.textSecondary}
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity onPress={() => setRebuyModalVisible(false)}>
                <Text style={[styles.cancelText, { color: theme.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: theme.accent }]} onPress={confirmRebuy}>
                <Text style={[styles.confirmText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Add Chips</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        visible={rebuyRequestsModalVisible}
        transparent
        animationType="slide"
        supportedOrientations={['landscape', 'landscape-left', 'landscape-right']}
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
        transparent
        animationType="slide"
        supportedOrientations={['landscape', 'landscape-left', 'landscape-right']}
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
  headerText: { fontSize: 12 },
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
  seatStrip: { flexGrow: 0, paddingVertical: 8 },
  seatStripContent: { paddingHorizontal: 10, alignItems: 'center' },
  seatStripCentered: { flexGrow: 1, justifyContent: 'center' },
  potArea: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hostRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginBottom: 6, justifyContent: 'center' },
  hostBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8 },
  hostBtnOutline: { backgroundColor: 'transparent', borderWidth: 1 },
  hostBtnText: { fontWeight: '700' },
  actingForLabel: { fontSize: 12, lineHeight: 16, textAlign: 'center', marginTop: 10 },
  yourTurnLabel: { fontSize: 17, lineHeight: 26, fontWeight: '700', textAlign: 'center', marginTop: 10, letterSpacing: 0.5 },
  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: 24 },
  modal: { borderRadius: 10, padding: 22, maxWidth: 340, alignSelf: 'center', width: '100%' },
  modalTitle: { fontSize: 17, fontWeight: '700', marginBottom: 14 },
  input: {
    height: 46, borderRadius: 6, paddingHorizontal: 14, fontSize: 15, borderWidth: 1, marginBottom: 14,
  },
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
