import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert, Switch, KeyboardAvoidingView, Platform,
} from 'react-native';
import { doc, setDoc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { saveProfile } from '../lib/profile';
import { useTheme } from '../contexts/ThemeContext';
import { generateUniqueGameCode } from '../lib/gameCode';
import { buildPlayerDoc } from '../lib/players';
import {
  DEFAULT_SEAT_COUNT, DEFAULT_SMALL_BLIND, DEFAULT_BIG_BLIND, DEFAULT_BUY_IN, DEFAULT_STRADDLE_MULTIPLIER,
  DEFAULT_CHIP_DENOM_MULTIPLIERS,
} from '../lib/constants';
import { monoFont, displayFont } from '../theme/fonts';
import SuitsLogo from '../components/SuitsLogo';

const INTRO_DISMISSED_KEY = 'chiptally:introDismissed';

export default function HomeScreen({ navigation }) {
  const { user, refreshUser } = useAuth();
  const { theme } = useTheme();
  const [mode, setMode] = useState('idle'); // 'idle' | 'create' | 'join'
  const [showIntro, setShowIntro] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(INTRO_DISMISSED_KEY).then((val) => {
      if (!val) setShowIntro(true);
    });
  }, []);

  const dismissIntro = () => {
    setShowIntro(false);
    AsyncStorage.setItem(INTRO_DISMISSED_KEY, 'true');
  };

  const [hostName, setHostName] = useState(user?.displayName || '');
  // Table size is a real setting now rather than always 9. Seats are anchored to their fixed seat number on the
  // table view (deliberately — so nobody's card jumps around the ring when someone joins or leaves), which meant
  // a 3-player kitchen-table game was drawn as 3 occupied chairs on a 9-seat oval with most of the felt empty.
  // Letting the host say "we're 4 tonight" fixes the empty table at the source, without seats ever moving.
  const [seatCount, setSeatCount] = useState(DEFAULT_SEAT_COUNT);
  const [smallBlind, setSmallBlind] = useState(String(DEFAULT_SMALL_BLIND));
  const [bigBlind, setBigBlind] = useState(String(DEFAULT_BIG_BLIND));
  const [buyIn, setBuyIn] = useState(String(DEFAULT_BUY_IN));
  const [straddleEnabled, setStraddleEnabled] = useState(false);
  const [straddleAmount, setStraddleAmount] = useState(String(DEFAULT_BIG_BLIND * DEFAULT_STRADDLE_MULTIPLIER));
  const [chipDenoms, setChipDenoms] = useState(
    DEFAULT_CHIP_DENOM_MULTIPLIERS.map((m) => m * DEFAULT_BIG_BLIND).join(', ')
  );
  const [creating, setCreating] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [joinName, setJoinName] = useState(user?.displayName || '');
  const [joining, setJoining] = useState(false);

  // Copies the name the player just typed into their Auth profile, but only if they don't have one yet. The name
  // typed here used to live solely on the per-game player doc, so someone who'd played all night still showed a
  // blank "?" avatar in the header and a meaningless "P" placeholder on the Profile screen — the app already
  // knew their name and just wasn't using it. Never overwrites a name they set deliberately in Profile, and
  // never blocks entering the game: a failure here is cosmetic.
  const adoptNameIfUnset = async (name) => {
    if (!name || user?.displayName) return;
    try {
      await saveProfile({ displayName: name, photoURL: user?.photoURL || null });
      await refreshUser();
    } catch (e) {
      console.warn('[chiptally] could not save display name to profile', e);
    }
  };

  // Validates and creates a new game doc plus the host's own player doc, then navigates into the Lobby.
  const createGame = async () => {
    if (!hostName.trim()) {
      Alert.alert('Missing name', 'Enter a display name.');
      return;
    }
    const sb = parseInt(smallBlind, 10);
    const bb = parseInt(bigBlind, 10);
    const buyInAmt = parseInt(buyIn, 10);
    const straddleAmt = parseInt(straddleAmount, 10);
    if (!sb || !bb || sb <= 0 || bb <= 0 || bb <= sb) {
      Alert.alert('Invalid blinds', 'Big blind must be greater than small blind, both greater than 0.');
      return;
    }
    if (!buyInAmt || buyInAmt <= 0) {
      Alert.alert('Invalid buy-in', 'Enter a default buy-in amount greater than 0.');
      return;
    }
    if (straddleEnabled && (!straddleAmt || straddleAmt <= bb)) {
      Alert.alert('Invalid straddle', 'Straddle amount must be greater than the big blind.');
      return;
    }
    const chipDenominations = chipDenoms.split(',').map((s) => parseInt(s.trim(), 10)).filter((n) => n > 0);
    if (chipDenominations.length === 0) {
      Alert.alert('Invalid chip denominations', 'Enter at least one positive number, separated by commas.');
      return;
    }

    setCreating(true);
    try {
      const code = await generateUniqueGameCode();
      await setDoc(doc(db, 'games', code), {
        hostUid: user.uid,
        status: 'lobby',
        seatCount,
        smallBlind: sb,
        bigBlind: bb,
        defaultBuyIn: buyInAmt,
        straddleEnabled,
        straddleAmount: straddleEnabled ? straddleAmt : 0,
        chipDenominations: chipDenominations.sort((a, b) => a - b),
        currentHandNumber: 0,
        dealerSeatIndex: null,
        sbSeatIndex: null,
        bbSeatIndex: null,
        utgSeatIndex: null,
        currentTurnSeatIndex: null,
        currentStreet: null,
        currentBetToMatch: 0,
        lastAggressorSeatIndex: null,
        pot: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'games', code, 'players', user.uid), buildPlayerDoc(hostName.trim(), { photoURL: user.photoURL || null }));
      await adoptNameIfUnset(hostName.trim());
      navigation.navigate('Lobby', { gameCode: code });
    } catch (e) {
      Alert.alert('Error', e.message);
    } finally {
      setCreating(false);
    }
  };

  // Looks up a game by code, validates it's still joinable, creates the joiner's player doc, and navigates into the Lobby.
  const joinGame = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      Alert.alert('Missing code', 'Enter a game code.');
      return;
    }
    if (!joinName.trim()) {
      Alert.alert('Missing name', 'Enter a display name.');
      return;
    }
    setJoining(true);
    try {
      const gameSnap = await getDoc(doc(db, 'games', code));
      if (!gameSnap.exists()) {
        Alert.alert('Not found', 'No game with that code.');
        return;
      }
      if (gameSnap.data().status === 'complete') {
        Alert.alert('Game ended', 'This game has already ended.');
        return;
      }
      const playerRef = doc(db, 'games', code, 'players', user.uid);
      const playerSnap = await getDoc(playerRef);
      const trimmedName = joinName.trim();
      if (!playerSnap.exists()) {
        await setDoc(playerRef, buildPlayerDoc(trimmedName, { photoURL: user.photoURL || null }));
      } else if (playerSnap.data().displayName !== trimmedName) {
        // Rejoining with a different typed name (a nickname change, a typo fix, someone else's phone last time)
        // used to be silently dropped — the old doc's name just stuck around forever.
        await updateDoc(playerRef, { displayName: trimmedName });
      }
      await adoptNameIfUnset(trimmedName);
      navigation.navigate('Lobby', { gameCode: code });
    } catch (e) {
      Alert.alert('Error', e.message);
    } finally {
      setJoining(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.logoWrap}>
          <SuitsLogo size={44} />
        </View>
        <Text style={[styles.title, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>ChipTally</Text>

        {mode === 'idle' && showIntro && (
          <View style={[styles.introCard, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
            <Text style={[styles.introTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>How ChipTally works</Text>
            <Text style={[styles.introLine, { color: theme.textSecondary }]}>• Friends without the app can be added by the host as guests</Text>
            <Text style={[styles.introLine, { color: theme.textSecondary }]}>• Accounts are optional — play as a guest, or create one anytime to save your stats</Text>
            <Text style={[styles.introLine, { color: theme.textSecondary }]}>• ChipTally only keeps score — real-money settlement happens off-app</Text>
            <TouchableOpacity onPress={dismissIntro}>
              <Text style={[styles.introDismiss, { color: theme.accent }]}>Got it</Text>
            </TouchableOpacity>
          </View>
        )}

        {mode === 'idle' && (
          <View>
            <TouchableOpacity style={[styles.bigButton, { backgroundColor: theme.accent }]} onPress={() => setMode('create')}>
              <Text style={[styles.bigButtonText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Create Game</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.bigButton, styles.bigButtonOutline, { borderColor: theme.border, backgroundColor: theme.surface }]}
              onPress={() => setMode('join')}
            >
              <Text style={[styles.bigButtonText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Join Game</Text>
            </TouchableOpacity>
          </View>
        )}

        {mode === 'create' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.cardTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>New Game</Text>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Your name</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              value={hostName} onChangeText={setHostName} placeholder="e.g. Russ" placeholderTextColor={theme.textSecondary}
            />

            <View style={styles.row}>
              <View style={styles.rowItem}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Small blind</Text>
                <TextInput
                  style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
                  value={smallBlind} onChangeText={setSmallBlind} keyboardType="number-pad"
                />
              </View>
              <View style={styles.rowItem}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Big blind</Text>
                <TextInput
                  style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
                  value={bigBlind} onChangeText={setBigBlind} keyboardType="number-pad"
                />
              </View>
            </View>

            <Text style={[styles.label, { color: theme.textSecondary }]}>Seats at the table</Text>
            <View style={styles.seatCountRow}>
              {[2, 3, 4, 5, 6, 7, 8, 9].map((n) => {
                const active = seatCount === n;
                return (
                  <TouchableOpacity
                    key={n}
                    onPress={() => setSeatCount(n)}
                    style={[
                      styles.seatCountChip,
                      { borderColor: theme.border, backgroundColor: theme.inputBg },
                      active && { backgroundColor: theme.accent, borderColor: theme.accent },
                    ]}
                  >
                    <Text style={[
                      styles.seatCountText,
                      { color: active ? theme.accentText : theme.text, fontFamily: monoFont },
                    ]}
                    >
                      {n}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={[styles.hint, { color: theme.textSecondary }]}>
              How many chairs the table has. Pick your actual player count so the table isn't mostly empty seats.
            </Text>

            <Text style={[styles.label, { color: theme.textSecondary }]}>Default buy-in ($)</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
              value={buyIn} onChangeText={setBuyIn} keyboardType="number-pad"
            />

            <Text style={[styles.label, { color: theme.textSecondary }]}>Chip denominations (quick-raise buttons)</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
              value={chipDenoms} onChangeText={setChipDenoms} placeholder="e.g. 2, 4, 10, 20" placeholderTextColor={theme.textSecondary}
            />
            <Text style={[styles.hint, { color: theme.textSecondary }]}>
              Comma-separated. Whatever currency you're playing in — set these to match.
            </Text>

            <View style={styles.switchRow}>
              <Text style={[styles.label, { color: theme.textSecondary, marginTop: 0 }]}>Allow straddle (UTG only)</Text>
              <Switch value={straddleEnabled} onValueChange={setStraddleEnabled} trackColor={{ true: theme.accent }} />
            </View>
            {straddleEnabled && (
              <View>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Straddle amount</Text>
                <TextInput
                  style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
                  value={straddleAmount} onChangeText={setStraddleAmount} keyboardType="number-pad"
                />
              </View>
            )}

            <TouchableOpacity style={[styles.submitBtn, { backgroundColor: theme.accent }]} onPress={createGame} disabled={creating}>
              <Text style={[styles.submitBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>{creating ? 'Creating…' : 'Create'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMode('idle')}>
              <Text style={[styles.cancelLink, { color: theme.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}

        {mode === 'join' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.cardTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Join Game</Text>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Game code</Text>
            <TextInput
              style={[styles.input, styles.codeInput, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              value={joinCode}
              onChangeText={setJoinCode}
              autoCapitalize="characters"
              placeholder="ABCD"
              placeholderTextColor={theme.textSecondary}
            />
            <Text style={[styles.label, { color: theme.textSecondary }]}>Your name</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              value={joinName} onChangeText={setJoinName} placeholder="e.g. Sam" placeholderTextColor={theme.textSecondary}
            />

            <TouchableOpacity style={[styles.submitBtn, { backgroundColor: theme.accent }]} onPress={joinGame} disabled={joining}>
              <Text style={[styles.submitBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>{joining ? 'Joining…' : 'Join'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMode('idle')}>
              <Text style={[styles.cancelLink, { color: theme.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flexGrow: 1, padding: 24, justifyContent: 'center' },
  logoWrap: { alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 30, fontWeight: '700', textAlign: 'center', marginBottom: 40, letterSpacing: -0.5 },
  introCard: { borderRadius: 10, borderWidth: 1, padding: 16, marginBottom: 20 },
  introTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  introLine: { fontSize: 13, lineHeight: 19, marginBottom: 4 },
  introDismiss: { fontSize: 13, fontWeight: '700', textAlign: 'right', marginTop: 8 },
  bigButton: { paddingVertical: 16, borderRadius: 8, alignItems: 'center', marginBottom: 12 },
  bigButtonOutline: { borderWidth: 1 },
  bigButtonText: { fontSize: 16, fontWeight: '600' },
  card: { borderRadius: 10, borderWidth: 1, padding: 20 },
  cardTitle: { fontSize: 19, fontWeight: '700', marginBottom: 16 },
  label: { fontSize: 12, marginBottom: 6, marginTop: 10, fontWeight: '500' },
  hint: { fontSize: 11, marginTop: 4 },
  input: {
    height: 46, borderRadius: 6, paddingHorizontal: 14, fontSize: 15, borderWidth: 1,
  },
  codeInput: { letterSpacing: 4, fontWeight: '600' },
  seatCountRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // 44pt targets: this is a one-tap-per-game setting, but it sits next to number-pad fields and shouldn't be
  // the one fiddly control on the form.
  seatCountChip: {
    minWidth: 44, minHeight: 44, borderRadius: 8, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  seatCountText: { fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 12 },
  rowItem: { flex: 1 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16 },
  submitBtn: { marginTop: 24, paddingVertical: 13, borderRadius: 8, alignItems: 'center' },
  submitBtnText: { fontSize: 15, fontWeight: '600' },
  cancelLink: { textAlign: 'center', marginTop: 14, fontSize: 14 },
});
