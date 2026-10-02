import React, { useState, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Switch, KeyboardAvoidingView, Platform,
} from 'react-native';
import { serverTimestamp } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db } from '../firebase';
import { parseChipAmount, parseChipDenominations } from '../lib/amounts';
import { useAuth } from '../contexts/AuthContext';
import { saveProfile } from '../lib/profile';
import { useDialog } from '../contexts/DialogContext';
import { useTheme } from '../contexts/ThemeContext';
import { createGameWithCode, joinGameByCode } from '../lib/gameCode';
import { buildPlayerDoc } from '../lib/players';
import {
  DEFAULT_SEAT_COUNT, DEFAULT_SMALL_BLIND, DEFAULT_BIG_BLIND, DEFAULT_BUY_IN, DEFAULT_STRADDLE_MULTIPLIER,
  DEFAULT_CHIP_DENOM_MULTIPLIERS,
} from '../lib/constants';
import { monoFont, displayFont } from '../theme/fonts';
import Button from '../components/Button';
import { useMySessions } from '../hooks/useMySessions';
import { rememberSession, sessionRoute } from '../lib/sessions';
import SuitsLogo from '../components/SuitsLogo';

const INTRO_DISMISSED_KEY = 'chiptally:introDismissed';

export default function HomeScreen({ navigation }) {
  const { user, refreshUser } = useAuth();
  const { theme } = useTheme();
  const { alert } = useDialog();
  const { sessions, loading: sessionsLoading, error: sessionsError, retry: retrySessions } = useMySessions(user.uid);
  const openSessions = sessions.filter((session) => session.status !== 'complete');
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
      alert('Missing name', 'Enter a display name.');
      return;
    }
    let sb, bb, buyInAmt, straddleAmt, chipDenominations;
    try {
      sb = parseChipAmount(smallBlind, { label: 'Small blind' });
      bb = parseChipAmount(bigBlind, { label: 'Big blind' });
      buyInAmt = parseChipAmount(buyIn, { label: 'Buy-in' });
      straddleAmt = straddleEnabled ? parseChipAmount(straddleAmount, { label: 'Straddle' }) : 0;
      chipDenominations = parseChipDenominations(chipDenoms);
      if (bb <= sb) throw new Error('Big blind must be greater than small blind.');
      if (straddleEnabled && straddleAmt < bb * 2) throw new Error('Straddle must be at least twice the big blind.');
    } catch (e) {
      alert('Invalid amount', e.message);
      return;
    }

    setCreating(true);
    try {
      const code = await createGameWithCode(user.uid, {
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
      }, buildPlayerDoc(hostName.trim(), { photoURL: user.photoURL || null }));
      await adoptNameIfUnset(hostName.trim());
      rememberSession(user.uid, code);
      navigation.navigate('Lobby', { gameCode: code });
    } catch (e) {
      alert('Error', e.message);
    } finally {
      setCreating(false);
    }
  };

  // Looks up a game by code, validates it's still joinable, creates the joiner's player doc, and navigates into the Lobby.
  const joinGame = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) {
      alert('Missing code', 'Enter a game code.');
      return;
    }
    if (!joinName.trim()) {
      alert('Missing name', 'Enter a display name.');
      return;
    }
    setJoining(true);
    try {
      const status = await joinGameByCode(code, user.uid, joinName.trim(), user.photoURL);
      await adoptNameIfUnset(joinName.trim());
      rememberSession(user.uid, code);
      navigation.navigate(status === 'complete' ? 'Settlement' : 'Lobby', { gameCode: code });
    } catch (e) {
      alert('Error', e.message);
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
            <TouchableOpacity accessibilityRole="button" onPress={dismissIntro}>
              <Text style={[styles.introDismiss, { color: theme.accent }]}>Got it</Text>
            </TouchableOpacity>
          </View>
        )}

        {mode === 'idle' && (
          <View>
            <Text style={{ color: theme.textSecondary, textAlign: 'center', marginBottom: 24, lineHeight: 22 }}>A place for every chip. A clear finish to every night.</Text>
            {openSessions.slice(0, 3).map((session) => <View key={session.gameCode} style={[styles.resumeCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Text style={{ color: theme.textSecondary }}>Your open table · {session.onBreak ? 'On break' : session.status === 'lobby' ? 'Waiting to start' : `Hand ${session.hands}`}</Text>
              <Text style={{ color: theme.text, fontFamily: monoFont, fontSize: 24, marginVertical: 10 }}>{session.gameCode} <Text style={{ fontSize: 14, color: theme.textSecondary }}>· ${session.smallBlind}/${session.bigBlind}</Text></Text>
              <Button label="Resume game" onPress={() => navigation.navigate(sessionRoute(session), { gameCode: session.gameCode })} />
            </View>)}
            {!!sessionsError && <Button variant="secondary" label="Retry loading your tables" onPress={retrySessions} style={{ marginBottom: 12 }} />}
            {sessionsLoading && <Text style={{color:theme.textSecondary,textAlign:'center',marginBottom:12}}>Finding your tables…</Text>}
            <TouchableOpacity accessibilityRole="button" style={[styles.bigButton, { backgroundColor: theme.accent }]} onPress={() => setMode('create')}>
              <Text style={[styles.bigButtonText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Create Game</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.bigButton, styles.bigButtonOutline, { borderColor: theme.border, backgroundColor: theme.surface }]}
              onPress={() => setMode('join')}
            >
              <Text style={[styles.bigButtonText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Join Game</Text>
            </TouchableOpacity>
            <View style={styles.homeLinks}>
              <Button style={{ flex: 1 }} variant="secondary" label="Past sessions" onPress={() => navigation.navigate('Sessions')} />
              <Button style={{ flex: 1 }} variant="secondary" label="Friends" onPress={() => navigation.navigate('Friends')} />
            </View>
          </View>
        )}

        {mode === 'create' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={[styles.cardTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>New Game</Text>
            <Text style={[styles.label, { color: theme.textSecondary }]}>Your name</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              accessibilityLabel="Your name" value={hostName} onChangeText={setHostName} placeholder="e.g. Russ" placeholderTextColor={theme.textSecondary}
            />

            <View style={styles.row}>
              <View style={styles.rowItem}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Small blind</Text>
                <TextInput
                  style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
                  accessibilityLabel="Small blind" value={smallBlind} onChangeText={setSmallBlind} keyboardType="number-pad"
                />
              </View>
              <View style={styles.rowItem}>
                <Text style={[styles.label, { color: theme.textSecondary }]}>Big blind</Text>
                <TextInput
                  style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
                  accessibilityLabel="Big blind" value={bigBlind} onChangeText={setBigBlind} keyboardType="number-pad"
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
                    accessibilityRole="button" accessibilityLabel={`${n} seats`} accessibilityState={{selected:active}}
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
              accessibilityLabel="Default buy-in" value={buyIn} onChangeText={setBuyIn} keyboardType="number-pad"
            />

            <Text style={[styles.label, { color: theme.textSecondary }]}>Chip denominations (quick-raise buttons)</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text, fontFamily: monoFont }]}
              accessibilityLabel="Chip denominations" value={chipDenoms} onChangeText={setChipDenoms} placeholder="e.g. 2, 4, 10, 20" placeholderTextColor={theme.textSecondary}
            />
            <Text style={[styles.hint, { color: theme.textSecondary }]}>
              Whole chip units, comma-separated. Whatever currency you're playing in — set these to match.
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
                  accessibilityLabel="Straddle amount" value={straddleAmount} onChangeText={setStraddleAmount} keyboardType="number-pad"
                />
              </View>
            )}

            <TouchableOpacity accessibilityRole="button" style={[styles.submitBtn, { backgroundColor: theme.accent }]} onPress={createGame} disabled={creating}>
              <Text style={[styles.submitBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>{creating ? 'Creating…' : 'Create'}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={() => setMode('idle')}>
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
              accessibilityLabel="Game code" value={joinCode}
              onChangeText={setJoinCode}
              autoCapitalize="characters"
              placeholder="ABCD"
              placeholderTextColor={theme.textSecondary}
            />
            <Text style={[styles.label, { color: theme.textSecondary }]}>Your name</Text>
            <TextInput
              style={[styles.input, { borderColor: theme.border, backgroundColor: theme.inputBg, color: theme.text }]}
              accessibilityLabel="Your name" value={joinName} onChangeText={setJoinName} placeholder="e.g. Sam" placeholderTextColor={theme.textSecondary}
            />

            <TouchableOpacity accessibilityRole="button" style={[styles.submitBtn, { backgroundColor: theme.accent }]} onPress={joinGame} disabled={joining}>
              <Text style={[styles.submitBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>{joining ? 'Joining…' : 'Join'}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={() => setMode('idle')}>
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
  scroll: { flexGrow: 1, padding: 24, paddingTop: 32, width: '100%', maxWidth: 620, alignSelf: 'center' },
  resumeCard: { padding: 20, borderWidth: 1, borderRadius: 16, marginBottom: 16 },
  homeLinks: { flexDirection: 'row', gap: 12, marginTop: 8 },
  logoWrap: { alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 30, fontWeight: '700', textAlign: 'center', marginBottom: 12, letterSpacing: -0.5 },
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
  cancelLink: { minHeight: 48, paddingVertical: 12, textAlign: 'center', marginTop: 14, fontSize: 14 },
});
