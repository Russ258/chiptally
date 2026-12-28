import React, { useState, useEffect, useRef } from 'react';
import { View, Text, Pressable, Switch, StyleSheet } from 'react-native';
import { serverTimestamp } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseChipAmount, parseChipDenominations } from '../lib/amounts';
import { parseCashRate } from '../lib/settlement';
import { useAuth } from '../contexts/AuthContext';
import { saveProfile } from '../lib/profile';
import { useTheme } from '../contexts/ThemeContext';
import { createGameWithCode } from '../lib/gameCode';
import { buildPlayerDoc } from '../lib/players';
import { DEFAULT_SEAT_COUNT, DEFAULT_SMALL_BLIND, DEFAULT_BIG_BLIND, DEFAULT_BUY_IN, DEFAULT_STRADDLE_MULTIPLIER, DEFAULT_CHIP_DENOM_MULTIPLIERS } from '../lib/constants';
import { monoFont, displayFont } from '../theme/fonts';
import Button from '../components/Button';
import { PhonePage, PageHeading, Field, Segments, Notice, BottomNav } from '../components/PhoneUI';
import { useMySessions } from '../hooks/useMySessions';
import { rememberSession, sessionRoute } from '../lib/sessions';
import ChipLogo from '../components/ChipLogo';

// Presents the phone home screen and the first step of a new table's setup.
export default function HomeScreen({
  navigation,
  route
}) {
  const {
    user,
    refreshUser
  } = useAuth();
  const {
    theme
  } = useTheme();
  const {
    sessions,
    loading,
    error,
    retry
  } = useMySessions(user.uid);
  const open = sessions.filter(s => s.status !== 'complete');
  const [mode, setMode] = useState('idle');
  const [group,setGroup]=useState(null);
  useEffect(()=>{if(route.params?.groupId){setCashEnabled(false);setGroup({id:route.params.groupId,name:route.params.groupName});setMode('create');navigation.setParams({groupId:undefined,groupName:undefined});}},[route.params?.groupId,route.params?.groupName,navigation]);
  const [hostName, setHostName] = useState(user.displayName || '');
  const [seatCount, setSeatCount] = useState(DEFAULT_SEAT_COUNT);
  const [smallBlind, setSmallBlind] = useState(String(DEFAULT_SMALL_BLIND));
  const [bigBlind, setBigBlind] = useState(String(DEFAULT_BIG_BLIND));
  const [buyIn, setBuyIn] = useState(String(DEFAULT_BUY_IN));
  const [cashEnabled, setCashEnabled] = useState(false);
  const [cashAmount, setCashAmount] = useState('20');
  const [symbol, setSymbol] = useState('$');
  const [straddleEnabled, setStraddleEnabled] = useState(false);
  const [straddleAmount, setStraddleAmount] = useState(String(DEFAULT_BIG_BLIND * DEFAULT_STRADDLE_MULTIPLIER));
  const [chipDenoms, setChipDenoms] = useState(DEFAULT_CHIP_DENOM_MULTIPLIERS.map(m => m * DEFAULT_BIG_BLIND).join(', '));
  const [advanced, setAdvanced] = useState(false);
  const [hostingMode, setHostingMode] = useState('playing');
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [errors, setErrors] = useState({});
  const [lastSetup, setLastSetup] = useState(null);
  useEffect(() => {
    AsyncStorage.getItem('chiptally:lastSetup').then(value => {
      if (value) setLastSetup(JSON.parse(value));
    }).catch(() => {});
  }, []);
  // Restores the last successful settings without carrying over a seat or buy-in transaction.
  const useLastSetup = () => {
    setSeatCount(lastSetup.seatCount);
    setSmallBlind(lastSetup.smallBlind);
    setBigBlind(lastSetup.bigBlind);
    setBuyIn(lastSetup.buyIn);
    setStraddleEnabled(lastSetup.straddleEnabled);
    setStraddleAmount(lastSetup.straddleAmount);
    setChipDenoms(lastSetup.chipDenoms);
    setCashEnabled(!!lastSetup.cashEnabled);
    setCashAmount(lastSetup.cashAmount || '20');
    setSymbol(lastSetup.symbol || '$');
  };
  // Keeps a new player's chosen name on their profile without overwriting an existing name.
  const adoptNameIfUnset = async name => {
    if (user.displayName) return;
    try {
      await saveProfile({
        displayName: name,
        photoURL: user.photoURL || null
      });
      await refreshUser();
    } catch (_) {}
  };
  // Validates and creates a new game doc plus the host's own player doc, then navigates into the Lobby.
  const createGame = async () => {
    if (!hostName.trim()) {
      setErrors({
        name: 'Enter your name to continue.'
      });
      return;
    }
    let cashRate, sb, bb, buyInAmt, straddleAmt, chipDenominations;
    try {
      if (cashEnabled) cashRate = parseCashRate(cashAmount, symbol);
      sb = parseChipAmount(smallBlind, {
        label: 'Small blind'
      });
      bb = parseChipAmount(bigBlind, {
        label: 'Big blind'
      });
      buyInAmt = parseChipAmount(buyIn, {
        label: 'Buy-in'
      });
      straddleAmt = straddleEnabled ? parseChipAmount(straddleAmount, {
        label: 'Straddle'
      }) : 0;
      chipDenominations = parseChipDenominations(chipDenoms);
      if (bb <= sb) throw new Error('Big blind must be greater than small blind.');
      if (straddleEnabled && straddleAmt < bb * 2) throw new Error('Straddle must be at least twice the big blind.');
    } catch (e) {
      setErrors({
        settings: e.message
      });
      return;
    }
    if (creatingRef.current) return;
    creatingRef.current = true;
    setErrors({});
    setCreating(true);
    try {
      const code = await createGameWithCode(user.uid, {
        hostUid: user.uid,
        groupId: group?.id || null,
        status: 'lobby',
        seatCount,
        smallBlind: sb,
        bigBlind: bb,
        defaultBuyIn: buyInAmt,
        ...(cashRate && { cashRate }),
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
        updatedAt: serverTimestamp()
      }, buildPlayerDoc(hostName.trim(), {
        photoURL: user.photoURL || null
      }));
      await adoptNameIfUnset(hostName.trim());
      rememberSession(user.uid, code);
      const setup = { seatCount, smallBlind, bigBlind, buyIn, straddleEnabled, straddleAmount,
        chipDenoms, cashEnabled, cashAmount, symbol };
      setLastSetup(setup);
      AsyncStorage.setItem('chiptally:lastSetup', JSON.stringify(setup)).catch(() => {});
      setCashEnabled(false);
      navigation.navigate('Lobby', {
        gameCode: code,
        wantsSeat: hostingMode === 'playing'
      });
    } catch (e) {
      setErrors({
        settings: e.message
      });
    } finally {
      creatingRef.current = false;
      setCreating(false);
    }
  };
  if (mode === 'create') return <PhonePage footer={<><Button label="Continue to players" busy={creating} onPress={createGame} /><Button variant="secondary" label="Cancel setup" disabled={creating} onPress={() => setMode('idle')} /></>}>
    <PageHeading eyebrow="STEP 1 OF 2" title="Your table, your rules" detail="Set the stakes. Choose seats and confirm buy-ins next." />
    {lastSetup && <Button variant="secondary" label="Use last setup" onPress={useLastSetup} style={{
      marginBottom: 20
    }} />}
    <Field label="Your name" value={hostName} onChangeText={value => {
      setHostName(value);
      setErrors(current => ({
        ...current,
        name: null
      }));
    }} error={errors.name} autoComplete="name" />
    {group && <Notice message={`Game for ${group.name}. Invite the group from the lobby after creating your table.`} />}
    <Segments options={[["playing", "I’m playing"], ["hosting", "Hosting only"]]} value={hostingMode} onChange={setHostingMode} />
    <Text style={[styles.label, {
      color: theme.textSecondary
    }]}>Seats at the table</Text>
    <View style={styles.seats}>{[2, 3, 4, 5, 6, 7, 8, 9].map(n => <Pressable key={n} accessibilityRole="button" accessibilityLabel={`${n} seats`} accessibilityState={{
        selected: seatCount === n
      }} onPress={() => setSeatCount(n)} style={[styles.seat, {
        backgroundColor: seatCount === n ? theme.accent : theme.surfaceAlt,
        borderColor: seatCount === n ? theme.accent : theme.border
      }]}><Text style={{
          color: seatCount === n ? theme.accentText : theme.text,
          fontFamily: monoFont,
          fontSize: 16
        }}>{n}</Text></Pressable>)}</View>
    <Field numeric label="Default buy-in · chips" value={buyIn} onChangeText={setBuyIn} keyboardType="number-pad" hint="Each player confirms their own amount before sitting down." />
    <View style={{
      flexDirection: 'row',
      gap: 12
    }}><Field style={{
        flex: 1
      }} numeric label="Small blind" value={smallBlind} onChangeText={setSmallBlind} keyboardType="number-pad" /><Field style={{
        flex: 1
      }} numeric label="Big blind" value={bigBlind} onChangeText={setBigBlind} keyboardType="number-pad" /></View>
    <View style={styles.settingRow}>
      <Text style={{ color: theme.text, fontFamily: displayFont, fontSize: 17 }}>Settle in cash</Text>
      <Switch hitSlop={8} accessibilityLabel="Settle in cash" value={cashEnabled} onValueChange={setCashEnabled} trackColor={{ true: theme.accent }} />
    </View>
    {cashEnabled && <>
      <Segments options={['$', '€', '£'].map(sign => [sign, sign])} value={symbol} onChange={setSymbol} />
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        {['10', '20', '50'].map(amount => <Button key={amount} style={{ flex: 1 }}
          label={symbol + amount} variant={cashAmount === amount ? 'primary' : 'secondary'}
          onPress={() => setCashAmount(amount)} />)}
      </View>
      <Field numeric label={`Cash per 1,000 chips (${symbol})`} keyboardType="decimal-pad"
        value={cashAmount} onChangeText={setCashAmount} hint="Fixed for this table. Play stays in chips. Only final payments use cash." />
    </>}
    <Button variant="secondary" label={advanced ? 'Hide advanced settings' : 'Advanced settings'} onPress={() => setAdvanced(!advanced)} />
    {advanced && <View style={{
      marginTop: 20
    }}><Field numeric label="Chip denominations" value={chipDenoms} onChangeText={setChipDenoms} hint="Whole chips, separated by commas. Used for quick raises." /><View style={styles.settingRow}><Text style={{
          color: theme.text
        }}>Allow UTG straddle</Text><Switch accessibilityLabel="Allow UTG straddle" value={straddleEnabled} onValueChange={setStraddleEnabled} trackColor={{
          true: theme.accent
        }} /></View>{straddleEnabled && <Field numeric label="Straddle amount" value={straddleAmount} onChangeText={setStraddleAmount} keyboardType="number-pad" />}</View>}
    <Notice error message={errors.settings} />
  </PhonePage>;
  return <PhonePage footer={<BottomNav navigation={navigation} active="Home" />}>
    <View style={styles.brand}><ChipLogo size={88} /><Text style={{
        fontFamily: displayFont,
        color: theme.text,
        fontSize: 34,
        marginTop: 10
      }}>ChipTally</Text><Text style={{
        color: theme.textSecondary,
        textAlign: 'center',
        fontSize: 15,
        lineHeight: 23,
        marginTop: 10
      }}>Good company. Every chip counted.</Text></View>
    <Button label="Create game" onPress={() => {setGroup(null);setCashEnabled(false);setMode('create');}} style={{
      marginBottom: 12
    }} /><Button variant="secondary" label="Join game · free" onPress={() => navigation.navigate('Join')} />
    <View style={[styles.resume, {
      backgroundColor: theme.surface,
      borderColor: theme.border
    }]}>
      <Text style={{
        fontFamily: displayFont,
        color: theme.text,
        fontSize: 19,
        marginBottom: 12
      }}>Back to the table</Text>
      {open.length ? open.slice(0, 2).map(s => <Pressable key={s.gameCode} accessibilityRole="button" accessibilityLabel={`Resume table ${s.gameCode}`} onPress={() => navigation.navigate(sessionRoute(s), {
        gameCode: s.gameCode
      })} style={{
        minHeight: 60,
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12
      }}><View><Text style={{
            color: theme.text,
            fontFamily: monoFont,
            fontSize: 19
          }}>{s.gameCode}</Text><Text style={{
            color: theme.textSecondary,
            fontSize: 13,
            marginTop: 5
          }}>{s.onBreak ? 'On break' : s.status === 'lobby' ? 'Setting up' : `Hand ${s.hands}`}</Text></View><Text style={{
          color: theme.accent,
          fontWeight: '600'
        }}>Resume</Text></Pressable>) : <Text style={{
        color: theme.textSecondary,
        lineHeight: 21
      }}>{loading ? 'Finding your tables…' : 'Your open games will appear here.'}</Text>}
      {open.length > 2 && <Button variant="secondary" label={`All ${open.length} open tables`} onPress={() => navigation.navigate('Sessions', {
        tab: 'active'
      })} />}
      {error && <Button variant="secondary" label="Retry loading tables" onPress={retry} />}
    </View>
    <Text style={{
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 21,
      marginTop: 22
    }}>Playing together in person? The host can add anyone without a phone. ChipTally tracks the chips; cards and payments stay at your table.</Text>
  </PhonePage>;
}
const styles = StyleSheet.create({
  settingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginBottom: 12 },
  brand: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 32
  },
  label: {
    fontSize: 13,
    marginBottom: 10
  },
  seats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 22
  },
  seat: {
    width: 52,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center'
  },
  resume: {
    marginTop: 28,
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    minHeight: 128
  }
});
