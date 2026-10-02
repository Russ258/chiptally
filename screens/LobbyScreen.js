import React, { useEffect, useState, useRef } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, FlatList, Modal, TextInput,
} from 'react-native';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import QRCode from 'react-native-qrcode-svg';
import { db } from '../firebase';
import { useLiveGame } from '../hooks/useLiveGame';
import { useSessionLink } from '../hooks/useSessionLink';
import LoadState from '../components/LoadState';
import { parseChipAmount, parseChipDenominations } from '../lib/amounts';
import { useAuth } from '../contexts/AuthContext';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { captureGameState } from '../lib/pokerLogic';
import { startHand, claimSeat, addGuestPlayer, swapSeats } from '../lib/firestoreTransactions';
import { avatarColorFor } from '../lib/avatarColor';
import { monoFont, displayFont } from '../theme/fonts';

export default function LobbyScreen({ route, navigation }) {
  const { gameCode } = route.params;
  const { user } = useAuth();
  const { theme } = useTheme();
  const { alert } = useDialog();
  const { game, players, error: loadError, retry: retryLoad } = useLiveGame(gameCode);
  useSessionLink(user.uid, gameCode, players.some((player) => player.id === user.uid));
  const [claimSeatIndex, setClaimSeatIndex] = useState(null);
  const [claimBuyIn, setClaimBuyIn] = useState('');
  const [addModal, setAddModal] = useState(null); // { seatIndex }
  const [addName, setAddName] = useState('');
  const [addBuyIn, setAddBuyIn] = useState('');
  const [starting, setStarting] = useState(false);
  const [seating, setSeating] = useState(false);
  const seatBusyRef = useRef(false);
  const [rearranging, setRearranging] = useState(false);
  const [selectedSeatIndex, setSelectedSeatIndex] = useState(null);

  useEffect(() => {
    if (game?.status === 'complete') navigation.replace('Settlement', { gameCode });
    else if (game?.status === 'active') {
      navigation.replace('GameTable', { gameCode });
    }
  }, [game?.status]);

  if (loadError || !game) return <LoadState error={loadError} message="Loading game…" onRetry={retryLoad} onHome={() => navigation.navigate('Home')} />;

  const isHost = game.hostUid === user.uid;
  const me = players.find((p) => p.id === user.uid);
  const seatedCount = players.filter((p) => p.seatIndex != null).length;
  const seats = Array.from({ length: game.seatCount }, (_, i) => i);
  const occupantOf = (seatIndex) => players.find((p) => p.seatIndex === seatIndex);

  // A player who left mid-session (or was reset for some other reason) keeps their frozen stack on their doc —
  // rejoining shouldn't force a fresh buy-in on top of chips they never cashed out.
  const hasBankedStack = (me?.stack || 0) > 0;
  const isSeated = me?.seatIndex !== null && me?.seatIndex !== undefined;

  // Opens the claim-seat modal for an empty seat, defaulting the buy-in to the game's configured default (or to
  // 0 if the player already has banked chips to sit back down with).
  const openClaimSeat = (seatIndex) => {
    if (me?.seatIndex !== null && me?.seatIndex !== undefined) return;
    setClaimBuyIn(hasBankedStack ? '0' : String(game.defaultBuyIn));
    setClaimSeatIndex(seatIndex);
  };

  // Confirms the local player's seat choice and buy-in, writing their player doc.
  const confirmClaimSeat = async () => {
    let amt;
    try { amt = parseChipAmount(claimBuyIn, { allowZero: hasBankedStack, label: 'Buy-in' }); } catch (e) { alert('Invalid amount', e.message); return; }
    if (amt <= 0 && !hasBankedStack) {
      alert('Invalid buy-in', 'Enter a buy-in amount greater than 0.');
      return;
    }
    if (amt < 0) {
      alert('Invalid buy-in', 'Buy-in cannot be negative.');
      return;
    }
    if (occupantOf(claimSeatIndex)) {
      alert('Seat taken', 'Someone just took that seat, pick another.');
      setClaimSeatIndex(null);
      return;
    }
    if (seatBusyRef.current) return;
    seatBusyRef.current = true;
    setSeating(true);
    try {
      await claimSeat(gameCode, user.uid, claimSeatIndex, amt);
      setClaimSeatIndex(null);
    } catch (e) {
      alert('Seat taken', e.message);
    } finally { seatBusyRef.current = false; setSeating(false); }
  };

  // Opens the host's add-guest-player modal for a chosen empty seat.
  const openAddPlayer = (seatIndex) => {
    setAddName('');
    setAddBuyIn(String(game.defaultBuyIn));
    setAddModal({ seatIndex });
  };

  // Creates a guest player doc (no phone/auth session) directly into the chosen seat.
  const confirmAddPlayer = async () => {
    let amt;
    try { amt = parseChipAmount(addBuyIn, { label: 'Buy-in' }); } catch (e) { alert('Invalid amount', e.message); return; }
    if (!addName.trim()) {
      alert('Missing name', 'Enter a name for this player.');
      return;
    }
    if (!amt || amt <= 0) {
      alert('Invalid buy-in', 'Enter a buy-in amount greater than 0.');
      return;
    }
    if (occupantOf(addModal.seatIndex)) {
      alert('Seat taken', 'Someone just took that seat, pick another.');
      setAddModal(null);
      return;
    }
    if (seatBusyRef.current) return;
    seatBusyRef.current = true;
    setSeating(true);
    try {
      await addGuestPlayer(gameCode, addModal.seatIndex, addName.trim(), amt);
      setAddModal(null);
    } catch (e) {
      alert('Seat taken', e.message);
    } finally { seatBusyRef.current = false; setSeating(false); }
  };

  // Handles a seat tap while the host's "Rearrange Seats" mode is on: first tap on an occupied seat selects it
  // (highlighted), a second tap on any other seat moves that player there — swapping with whoever's already in
  // the target seat if it's occupied, or just relocating if it's empty. Tapping the same seat again deselects.
  const handleRearrangeTap = async (seatIndex) => {
    if (selectedSeatIndex === null) {
      if (occupantOf(seatIndex)) setSelectedSeatIndex(seatIndex);
      return;
    }
    if (selectedSeatIndex === seatIndex) {
      setSelectedSeatIndex(null);
      return;
    }
    const playerA = occupantOf(selectedSeatIndex);
    const playerB = occupantOf(seatIndex);
    setSelectedSeatIndex(null);
    if (!playerA) { alert('Seating changed', 'Select the player again.'); return; }
    if (seatBusyRef.current) return;
    seatBusyRef.current = true;
    setSeating(true);
    try {
      await swapSeats(gameCode, playerA.id, selectedSeatIndex, seatIndex, playerB?.id);
    } catch (e) {
      alert('Could not move seat', e.message);
    } finally { seatBusyRef.current = false; setSeating(false); }
  };

  // Runs the hand-start transaction and flips the game to active; all clients auto-navigate via their game doc listener.
  const handleStartGame = async () => {
    setStarting(true);
    try {
      const seatedIds = players.filter((p) => p.seatIndex != null).map((p) => p.id);
      await startHand(gameCode, seatedIds, captureGameState(game));
    } catch (e) {
      alert('Could not start game', e.message);
    } finally {
      setStarting(false);
    }
  };

  // Same avatar + name-plate visual language as the in-game Seat.js card: an initials circle beside the name,
  // rather than name-only text, so a player's identity reads consistently from lobby through to the table.
  const renderAvatar = (occupant) => {
    const initial = occupant.displayName.trim().charAt(0).toUpperCase() || '?';
    const avatarColor = avatarColorFor(occupant.displayName, theme.avatarPalette);
    return (
      <View style={[styles.avatar, { backgroundColor: avatarColor }]}>
        <Text style={styles.avatarText}>{initial}</Text>
      </View>
    );
  };

  const renderSeat = ({ item: seatIndex }) => {
    const occupant = occupantOf(seatIndex);
    const isSelected = rearranging && selectedSeatIndex === seatIndex;

    if (rearranging) {
      return (
        <TouchableOpacity
          style={[
            styles.seatCard,
            {
              backgroundColor: theme.surface,
              borderColor: isSelected ? theme.accent : theme.border,
              borderWidth: isSelected ? 2 : 1,
              shadowColor: theme.shadow,
            },
          ]}
          onPress={() => handleRearrangeTap(seatIndex)}
        >
          <Text style={[styles.seatLabel, { color: theme.textSecondary }]}>Seat {seatIndex + 1}</Text>
          {occupant ? (
            <View style={styles.seatRow}>
              {renderAvatar(occupant)}
              <Text style={[styles.seatName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>{occupant.displayName}</Text>
            </View>
          ) : (
            <Text style={[styles.seatBuyIn, { color: theme.textSecondary }]}>
              {selectedSeatIndex !== null ? 'Tap to move here' : 'Empty'}
            </Text>
          )}
        </TouchableOpacity>
      );
    }

    return (
      <View style={[styles.seatCard, { backgroundColor: theme.surface, borderColor: theme.border, shadowColor: theme.shadow }]}>
        <Text style={[styles.seatLabel, { color: theme.textSecondary }]}>Seat {seatIndex + 1}</Text>
        {occupant ? (
          <View style={styles.seatRow}>
            {renderAvatar(occupant)}
            <View>
              <Text style={[styles.seatName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>{occupant.displayName}</Text>
              <Text style={[styles.seatBuyIn, { color: theme.textSecondary, fontFamily: monoFont }]}>${occupant.totalBuyIn} buy-in</Text>
            </View>
          </View>
        ) : (
          <View style={styles.emptySeatActions}>
            <TouchableOpacity style={[styles.seatBtn, { backgroundColor: theme.accent }]} onPress={() => openClaimSeat(seatIndex)}>
              <Text style={[styles.seatBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Sit here</Text>
            </TouchableOpacity>
            {isHost && (
              <TouchableOpacity
                style={[styles.seatBtn, styles.seatBtnOutline, { borderColor: theme.border }]}
                onPress={() => openAddPlayer(seatIndex)}
              >
                <Text style={[styles.seatBtnText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Add player</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    );
  };

  // The code/QR block scrolls WITH the seat list rather than sitting above it as a fixed band. As a fixed band
  // it plus the buttons below consumed the entire viewport on anything short (a phone held landscape, a small
  // tablet split view) and squeezed the seat list down to literally zero height — every seat still in the tree,
  // none of them reachable, no scrollbar to reveal them. Inside the list, the same content just scrolls away.
  const listHeader = (
    <View style={styles.header}>
      <Text style={[styles.codeLabel, { color: theme.textSecondary }]}>Game code</Text>
      <Text style={[styles.code, { color: theme.accent }]}>{gameCode}</Text>
      <Text style={[styles.blinds, { color: theme.textSecondary, fontFamily: monoFont }]}>
        Blinds ${game.smallBlind}/${game.bigBlind}{game.straddleEnabled ? ` · Straddle $${game.straddleAmount}` : ''}
      </Text>
      <View style={[styles.qrWrap, { backgroundColor: '#FFFFFF' }]}>
        <QRCode value={`chiptally://join/${gameCode}`} size={84} />
      </View>
      {!isSeated && (
        // The host lands here having just typed their own name and can still miss that creating a table doesn't
        // seat you at it — the screen otherwise looks identical whether you're in the game or only watching it.
        <Text style={[styles.notSeated, { color: theme.badgeBB }]}>
          You're not seated yet — tap "Sit here" on a seat below to join the game.
        </Text>
      )}
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <FlatList
        style={styles.listFlex}
        data={seats}
        keyExtractor={(i) => String(i)}
        renderItem={renderSeat}
        ListHeaderComponent={listHeader}
        contentContainerStyle={styles.list}
      />

      {isHost && (
        <TouchableOpacity
          style={[styles.rearrangeBtn, { borderColor: rearranging ? theme.accent : theme.border }]}
          onPress={() => {
            setRearranging((r) => !r);
            setSelectedSeatIndex(null);
          }}
        >
          <Text style={[styles.rearrangeBtnText, { color: rearranging ? theme.accent : theme.textSecondary }]}>
            {rearranging ? (selectedSeatIndex !== null ? 'Pick a seat to move them to' : 'Done Rearranging') : 'Rearrange Seats'}
          </Text>
        </TouchableOpacity>
      )}

      {isHost && !rearranging && (
        <TouchableOpacity
          style={[styles.startBtn, { backgroundColor: seatedCount >= 2 ? theme.accent : theme.border }]}
          onPress={handleStartGame}
          disabled={seatedCount < 2 || starting || seating}
        >
          <Text style={[styles.startBtnText, { color: seatedCount >= 2 ? theme.accentText : theme.textSecondary, fontFamily: displayFont, fontWeight: 'normal' }]}>
            {starting ? 'Starting…' : seatedCount < 2 ? 'Need at least 2 players' : 'Start Game'}
          </Text>
        </TouchableOpacity>
      )}

      <Modal visible={claimSeatIndex !== null} transparent animationType="slide" supportedOrientations={['portrait', 'landscape']} onRequestClose={() => setClaimSeatIndex(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Sit in Seat {claimSeatIndex !== null ? claimSeatIndex + 1 : ''}</Text>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Buy-in ($)</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
              value={claimBuyIn} onChangeText={setClaimBuyIn} keyboardType="number-pad"
            />
            {hasBankedStack && (
              <Text style={[styles.hint, { color: theme.textSecondary }]}>
                You have ${me.stack} banked from earlier — leave at $0 to sit back down with it, or add more on top.
              </Text>
            )}
            <View style={styles.modalBtns}>
              <TouchableOpacity onPress={() => setClaimSeatIndex(null)}>
                <Text style={[styles.cancelLink, { color: theme.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: theme.accent }]} onPress={confirmClaimSeat} disabled={seating || starting}>
                <Text style={[styles.confirmBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!addModal} transparent animationType="slide" supportedOrientations={['portrait', 'landscape']} onRequestClose={() => setAddModal(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Add Player to Seat {addModal ? addModal.seatIndex + 1 : ''}</Text>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Name</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              value={addName} onChangeText={setAddName} placeholder="Player name" placeholderTextColor={theme.textSecondary}
            />
            <Text style={[styles.label, { color: theme.textSecondary }]}>Buy-in ($)</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
              value={addBuyIn} onChangeText={setAddBuyIn} keyboardType="number-pad"
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity onPress={() => setAddModal(null)}>
                <Text style={[styles.cancelLink, { color: theme.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: theme.accent }]} onPress={confirmAddPlayer} disabled={seating || starting}>
                <Text style={[styles.confirmBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Add</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  info: { textAlign: 'center', marginTop: 40 },
  listFlex: { flex: 1 },
  header: { padding: 20, alignItems: 'center' },
  notSeated: { fontSize: 12, textAlign: 'center', marginTop: 14, lineHeight: 17, fontWeight: '600' },
  codeLabel: { fontSize: 12 },
  code: { fontSize: 34, fontWeight: '700', letterSpacing: 6 },
  blinds: { fontSize: 13, marginTop: 4 },
  qrWrap: { marginTop: 14, padding: 10, borderRadius: 10 },
  // Bottom padding clears the Rearrange/Start buttons that float below the list — without it the last seat card
  // was sliced in half by the button row with no way to scroll further.
  list: { paddingHorizontal: 16, paddingBottom: 28 },
  seatCard: {
    borderRadius: 10, borderWidth: 1, padding: 14, marginBottom: 10,
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 1, shadowRadius: 4, elevation: 2,
  },
  seatLabel: { fontSize: 11, marginBottom: 6 },
  seatRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  seatName: { fontSize: 16, fontWeight: '600' },
  seatBuyIn: { fontSize: 12, marginTop: 2 },
  emptySeatActions: { flexDirection: 'row', gap: 10 },
  seatBtn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 6 },
  seatBtnOutline: { borderWidth: 1 },
  seatBtnText: { fontWeight: '600', fontSize: 13 },
  startBtn: { margin: 16, paddingVertical: 15, borderRadius: 8, alignItems: 'center' },
  startBtnText: { fontSize: 15, fontWeight: '700' },
  rearrangeBtn: {
    marginHorizontal: 16, marginTop: 16, marginBottom: 4, paddingVertical: 12, borderRadius: 8,
    borderWidth: 1, alignItems: 'center',
  },
  rearrangeBtnText: { fontSize: 14, fontWeight: '600' },
  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: 24 },
  modal: { borderRadius: 10, padding: 22 },
  modalTitle: { fontSize: 17, fontWeight: '700', marginBottom: 14 },
  label: { fontSize: 12, marginBottom: 6 },
  input: {
    height: 46, borderRadius: 6, paddingHorizontal: 14, fontSize: 15, borderWidth: 1, marginBottom: 14,
  },
  hint: { fontSize: 11, marginTop: -8, marginBottom: 14 },
  modalBtns: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cancelLink: { fontSize: 15 },
  confirmBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 6 },
  confirmBtnText: { fontWeight: '600' },
});
