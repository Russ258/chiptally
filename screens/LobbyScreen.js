import React, { useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet, FlatList, Modal, TextInput, Alert,
} from 'react-native';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import QRCode from 'react-native-qrcode-svg';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { startHand, claimSeat, addGuestPlayer } from '../lib/firestoreTransactions';
import { monoFont, displayFont } from '../theme/fonts';

export default function LobbyScreen({ route, navigation }) {
  const { gameCode } = route.params;
  const { user } = useAuth();
  const { theme } = useTheme();
  const [game, setGame] = useState(null);
  const [players, setPlayers] = useState([]);
  const [claimSeatIndex, setClaimSeatIndex] = useState(null);
  const [claimBuyIn, setClaimBuyIn] = useState('');
  const [addModal, setAddModal] = useState(null); // { seatIndex }
  const [addName, setAddName] = useState('');
  const [addBuyIn, setAddBuyIn] = useState('');
  const [starting, setStarting] = useState(false);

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
    if (game?.status === 'active') {
      navigation.replace('GameTable', { gameCode });
    }
  }, [game?.status]);

  if (!game) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <Text style={[styles.info, { color: theme.text }]}>Loading…</Text>
      </View>
    );
  }

  const isHost = game.hostUid === user.uid;
  const me = players.find((p) => p.id === user.uid);
  const seatedCount = players.filter((p) => p.seatIndex !== null).length;
  const seats = Array.from({ length: game.seatCount }, (_, i) => i);
  const occupantOf = (seatIndex) => players.find((p) => p.seatIndex === seatIndex);

  // Opens the claim-seat modal for an empty seat, defaulting the buy-in to the game's configured default.
  const openClaimSeat = (seatIndex) => {
    if (me?.seatIndex !== null && me?.seatIndex !== undefined) return;
    setClaimBuyIn(String(game.defaultBuyIn));
    setClaimSeatIndex(seatIndex);
  };

  // Confirms the local player's seat choice and buy-in, writing their player doc.
  const confirmClaimSeat = async () => {
    const amt = parseInt(claimBuyIn, 10);
    if (!amt || amt <= 0) {
      Alert.alert('Invalid buy-in', 'Enter a buy-in amount greater than 0.');
      return;
    }
    if (occupantOf(claimSeatIndex)) {
      Alert.alert('Seat taken', 'Someone just took that seat, pick another.');
      setClaimSeatIndex(null);
      return;
    }
    try {
      await claimSeat(gameCode, user.uid, claimSeatIndex, amt);
      setClaimSeatIndex(null);
    } catch (e) {
      Alert.alert('Seat taken', e.message);
    }
  };

  // Opens the host's add-guest-player modal for a chosen empty seat.
  const openAddPlayer = (seatIndex) => {
    setAddName('');
    setAddBuyIn(String(game.defaultBuyIn));
    setAddModal({ seatIndex });
  };

  // Creates a guest player doc (no phone/auth session) directly into the chosen seat.
  const confirmAddPlayer = async () => {
    const amt = parseInt(addBuyIn, 10);
    if (!addName.trim()) {
      Alert.alert('Missing name', 'Enter a name for this player.');
      return;
    }
    if (!amt || amt <= 0) {
      Alert.alert('Invalid buy-in', 'Enter a buy-in amount greater than 0.');
      return;
    }
    if (occupantOf(addModal.seatIndex)) {
      Alert.alert('Seat taken', 'Someone just took that seat, pick another.');
      setAddModal(null);
      return;
    }
    try {
      await addGuestPlayer(gameCode, addModal.seatIndex, addName.trim(), amt);
      setAddModal(null);
    } catch (e) {
      Alert.alert('Seat taken', e.message);
    }
  };

  // Runs the hand-start transaction and flips the game to active; all clients auto-navigate via their game doc listener.
  const handleStartGame = async () => {
    setStarting(true);
    try {
      const seatedIds = players.filter((p) => p.seatIndex !== null).map((p) => p.id);
      await startHand(gameCode, seatedIds);
    } catch (e) {
      Alert.alert('Could not start game', e.message);
    } finally {
      setStarting(false);
    }
  };

  const renderSeat = ({ item: seatIndex }) => {
    const occupant = occupantOf(seatIndex);
    return (
      <View style={[styles.seatCard, { backgroundColor: occupant ? theme.surfaceAlt : theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.seatLabel, { color: theme.textSecondary }]}>Seat {seatIndex + 1}</Text>
        {occupant ? (
          <View>
            <Text style={[styles.seatName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>{occupant.displayName}</Text>
            <Text style={[styles.seatBuyIn, { color: theme.textSecondary, fontFamily: monoFont }]}>${occupant.totalBuyIn} buy-in</Text>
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

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={styles.header}>
        <Text style={[styles.codeLabel, { color: theme.textSecondary }]}>Game code</Text>
        <Text style={[styles.code, { color: theme.accent }]}>{gameCode}</Text>
        <Text style={[styles.blinds, { color: theme.textSecondary, fontFamily: monoFont }]}>
          Blinds ${game.smallBlind}/${game.bigBlind}{game.straddleEnabled ? ` · Straddle $${game.straddleAmount}` : ''}
        </Text>
        <View style={[styles.qrWrap, { backgroundColor: '#FFFFFF' }]}>
          <QRCode value={gameCode} size={84} />
        </View>
      </View>

      <FlatList
        data={seats}
        keyExtractor={(i) => String(i)}
        renderItem={renderSeat}
        contentContainerStyle={styles.list}
      />

      {isHost && (
        <TouchableOpacity
          style={[styles.startBtn, { backgroundColor: seatedCount >= 2 ? theme.accent : theme.border }]}
          onPress={handleStartGame}
          disabled={seatedCount < 2 || starting}
        >
          <Text style={[styles.startBtnText, { color: seatedCount >= 2 ? theme.accentText : theme.textSecondary, fontFamily: displayFont, fontWeight: 'normal' }]}>
            {starting ? 'Starting…' : seatedCount < 2 ? 'Need at least 2 players' : 'Start Game'}
          </Text>
        </TouchableOpacity>
      )}

      <Modal visible={claimSeatIndex !== null} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Sit in Seat {claimSeatIndex !== null ? claimSeatIndex + 1 : ''}</Text>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Buy-in ($)</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
              value={claimBuyIn} onChangeText={setClaimBuyIn} keyboardType="number-pad"
            />
            <View style={styles.modalBtns}>
              <TouchableOpacity onPress={() => setClaimSeatIndex(null)}>
                <Text style={[styles.cancelLink, { color: theme.textSecondary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: theme.accent }]} onPress={confirmClaimSeat}>
                <Text style={[styles.confirmBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={!!addModal} transparent animationType="slide">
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
              <TouchableOpacity style={[styles.confirmBtn, { backgroundColor: theme.accent }]} onPress={confirmAddPlayer}>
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
  header: { padding: 20, alignItems: 'center' },
  codeLabel: { fontSize: 12 },
  code: { fontSize: 34, fontWeight: '700', letterSpacing: 6 },
  blinds: { fontSize: 13, marginTop: 4 },
  qrWrap: { marginTop: 14, padding: 10, borderRadius: 10 },
  list: { paddingHorizontal: 16, paddingBottom: 16 },
  seatCard: { borderRadius: 8, borderWidth: 1, padding: 14, marginBottom: 10 },
  seatLabel: { fontSize: 11, marginBottom: 4 },
  seatName: { fontSize: 16, fontWeight: '600' },
  seatBuyIn: { fontSize: 12, marginTop: 2 },
  emptySeatActions: { flexDirection: 'row', gap: 10 },
  seatBtn: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 6 },
  seatBtnOutline: { borderWidth: 1 },
  seatBtnText: { fontWeight: '600', fontSize: 13 },
  startBtn: { margin: 16, paddingVertical: 15, borderRadius: 8, alignItems: 'center' },
  startBtnText: { fontSize: 15, fontWeight: '700' },
  modalOverlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)', padding: 24 },
  modal: { borderRadius: 10, padding: 22 },
  modalTitle: { fontSize: 17, fontWeight: '700', marginBottom: 14 },
  label: { fontSize: 12, marginBottom: 6 },
  input: {
    height: 46, borderRadius: 6, paddingHorizontal: 14, fontSize: 15, borderWidth: 1, marginBottom: 14,
  },
  modalBtns: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cancelLink: { fontSize: 15 },
  confirmBtn: { paddingHorizontal: 20, paddingVertical: 10, borderRadius: 6 },
  confirmBtnText: { fontWeight: '600' },
});
