import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import { View, Text, Share, Platform, StyleSheet } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from '@react-navigation/native';
import { doc, getDoc, collection, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { useTheme } from '../contexts/ThemeContext';
import { useLiveGame } from '../hooks/useLiveGame';
import { useSessionLink } from '../hooks/useSessionLink';
import LoadState from '../components/LoadState';
import { checkChipConservation } from '../lib/pokerLogic';
import { useDialog } from '../contexts/DialogContext';
import { useAuth } from '../contexts/AuthContext';
import { callLaunchService } from '../lib/social';
import {
  balanceSummary, calcSettlement, formatCash, orderedPayments, paymentAmount,
  paymentKey, resultAmount, settlementRecap, transferWording,
} from '../lib/settlement';
import { recordSessionResult } from '../lib/leaderboard';
import { listMyFriendships, sendFriendRequest } from '../lib/friendships';
import Button from '../components/Button';
import { PhonePage, PageHeading, Avatar, Notice } from '../components/PhoneUI';
import { monoFont, displayFont } from '../theme/fonts';

// Presents confirmed final results and suggested transfers while preserving save retries.
export default function SettlementScreen({
  route,
  navigation
}) {
  const {
    gameCode
  } = route.params;
  const {
    theme
  } = useTheme();
  const {
    user
  } = useAuth();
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
  const [allStatus, setAllStatus] = useState('idle');
  const [allAttempt, setAllAttempt] = useState(0);
  const [paymentMarks, setPaymentMarks] = useState({});
  const [paymentLoaded, setPaymentLoaded] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [paymentAttempt, setPaymentAttempt] = useState(0);
  const [paymentBusy, setPaymentBusy] = useState(null);
  const paymentBusyRef=useRef(false);
  const [saveStatus, setSaveStatus] = useState('idle');
  const [saveAttempt, setSaveAttempt] = useState(0);
  const savingRef = useRef(false);
  const settlementReady = gameConfirmed && playersConfirmed && game?.status === 'complete' && game.pot === 0 && !game.currentStreet && game.currentTurnSeatIndex == null && checkChipConservation(game, players);
  const [connectedUids, setConnectedUids] = useState(new Set());
  const [addableAccounts, setAddableAccounts] = useState(new Set());
  const [sentRequests, setSentRequests] = useState(new Set());
  const recordedRef = useRef(false);
  const fetchedFriendDataRef = useRef(false);
  const rate = game?.cashRate;
  const settlement = useMemo(() => {
    if (!settlementReady) return null;
    try {
      return calcSettlement(players, rate);
    } catch (error) {
      return { error };
    }
  }, [settlementReady, players, rate]);

  // Resets per-session recording state when a different identity or game is opened.
  useEffect(() => {
    recordedRef.current = false;
    fetchedFriendDataRef.current = false;
    setSaveStatus('idle');
  }, [gameCode, user?.uid]);

  // Saves only confirmed final results and leaves a visible retry path after a temporary failure.
  useEffect(() => {
    if (!settlementReady || recordedRef.current || savingRef.current || !user || !players.some(p => p.id === user.uid)) return;
    savingRef.current = true;
    setSaveStatus('saving');
    recordSessionResult(gameCode, user.uid).then(() => {
      recordedRef.current = true;
      setSaveStatus('saved');
    }).catch(() => setSaveStatus('error')).finally(() => {
      savingRef.current = false;
    });
  }, [settlementReady, gameCode, user?.uid, saveAttempt]);

  // Retries trusted all-player recording while the trigger handles players whose phones are closed.
  useEffect(()=>{
    if(!settlementReady || game?.resultsRecorded)return;
    let active=true;setAllStatus('saving');
    callLaunchService('saveAllSessionResults',{gameCode}).then(()=>{if(active)setAllStatus('saved');}).catch(()=>{if(active)setAllStatus('error');});
    return ()=>{active=false;};
  },[settlementReady,game?.resultsRecorded,gameCode,user.uid,allAttempt]);

  // Keeps the final payment checklist synced only while results are visible and waits for a server-confirmed snapshot.
  useFocusEffect(useCallback(()=>{
    if (!settlement?.payments?.length) return;
    setPaymentLoaded(false);setPaymentError('');
    return onSnapshot(collection(db,'games',gameCode,'payments'),{includeMetadataChanges:true},snapshot=>{
      setPaymentMarks(Object.fromEntries(snapshot.docs.map(doc=>[doc.id,doc.data()])));
      setPaymentLoaded(!snapshot.metadata.fromCache);
    },error=>{setPaymentError('The payment checklist could not sync. Try again when connected.');setPaymentLoaded(false);});
  }, [settlement?.payments?.length, gameCode, paymentAttempt]));

  // Changes only the host's paid checklist and relies on the backend to validate the exact final transfer.
  const togglePayment = async payment => {
    if (paymentBusyRef.current || !paymentLoaded) return;
    paymentBusyRef.current = true;
    const key = paymentKey(payment);
    setPaymentBusy(key);
    setPaymentError('');
    const paid = paymentMarks[key]?.paid === true;
    try {
      await callLaunchService('markSettlementPayment', {
        gameCode, from: payment.from, to: payment.to, paid: !paid, expectedPaid: paid,
        ...(rate && { cents: payment.amount }),
      });
    } catch (error) {
      setPaymentError(error.message);
    } finally {
      paymentBusyRef.current = false;
      setPaymentBusy(null);
    }
  };

  // Figures out who's already connected (any status) and who else at this table could be added as a friend —
  // real accounts only, one shared friendships query instead of a point-read per other player.
  useEffect(() => {
    if (!settlementReady || fetchedFriendDataRef.current || !user || user.isAnonymous || players.length === 0) return;
    fetchedFriendDataRef.current = true;
    (async () => {
      try {
        const friendships = await listMyFriendships(user.uid);
        const connected = new Set();
        friendships.forEach(f => f.members.forEach(m => {
          if (m !== user.uid) connected.add(m);
        }));
        setConnectedUids(connected);
        const others = players.filter(p => p.id !== user.uid && !p.id.startsWith('guest_'));
        const addable = new Set();
        await Promise.all(others.map(async p => {
          const snap = await getDoc(doc(db, 'publicProfiles', p.id));
          if (snap.data()?.hasAccount) addable.add(p.id);
        }));
        setAddableAccounts(addable);
      } catch (e) {
        console.warn('[chiptally] failed to load friend data', e);
      }
    })();
  }, [settlementReady, players, user]);
  const handleAddFriend = async otherUid => {
    if (!user) return;
    setSentRequests(prev => new Set(prev).add(otherUid));
    try {
      await sendFriendRequest(user.uid, otherUid);
    } catch (e) {
      setSentRequests(current => {
        const next = new Set(current);
        next.delete(otherUid);
        return next;
      });
      alert('Request failed', e.message);
    }
  };

  const goHome = () => navigation.navigate('Home');
  if (loadError || !game) return <LoadState error={loadError} onRetry={retryLoad} onHome={goHome} />;
  if (!gameConfirmed || !playersConfirmed) return <LoadState message="Confirming final balances…" onHome={goHome} />;
  if (game.status !== 'complete') return <LoadState error title="Session has not ended" homeLabel="Return to table"
    onHome={() => navigation.replace('GameTable', { gameCode })} />;
  if (game.pot !== 0 || game.currentStreet || game.currentTurnSeatIndex != null) {
    return <LoadState error title="Hand still open" message={`Pot ${game.pot} chips · Finish the hand before settling.`} onRetry={retryLoad} onHome={goHome} />;
  }
  if (!settlementReady) return <LoadState error title="Totals don’t balance" message={balanceSummary(players)} onRetry={retryLoad} onHome={goHome} />;
  if (settlement.error) return <LoadState error={settlement.error} title="Payments unavailable" message={settlement.error.message} onRetry={retryLoad} onHome={goHome} />;

  const { results, rounded } = settlement;
  const marks = paymentLoaded ? paymentMarks : {};
  const payments = orderedPayments(settlement.payments, user.uid, marks);
  const names = Object.fromEntries(players.map(p => [p.id, p.displayName]));
  const handleShare = async () => {
    const message = settlementRecap(gameCode, { results, payments, rounded }, marks, rate);
    try {
      if (Platform.OS === 'web' && !navigator.share) {
        if (!await Clipboard.setStringAsync(message)) throw new Error('Clipboard unavailable.');
        alert('Recap copied', 'Paste the payments and results into your group chat.');
      } else {
        await Share.share({ message });
      }
    } catch (error) {
      if (error.name !== 'AbortError') alert('Could not share', error.message);
    }
  };
  const card = mine => [styles.card, {
    backgroundColor: mine ? theme.accentSoft : theme.surface,
    borderColor: mine ? theme.accent : theme.border,
  }];

  return <PhonePage footer={<View style={styles.row}>
    <Button label="Share results" style={{ flex: 2 }} onPress={handleShare} />
    <Button variant="secondary" label="Home" style={{ flex: 1 }} onPress={() => navigation.popTo('Home')} />
  </View>}>
    <PageHeading eyebrow={`TABLE ${gameCode} · ${game.currentHandNumber} ${game.currentHandNumber === 1 ? 'HAND' : 'HANDS'}`} title="Who pays whom" />
    {rate && <Text style={{ fontFamily: monoFont, color: theme.textSecondary, marginBottom: 14 }}>
      1,000 chips = {formatCash(rate.cents, rate)}
    </Text>}
    {payments.map(payment => {
      const key = paymentKey(payment);
      const mine = payment.from === user.uid || payment.to === user.uid;
      const paid = marks[key]?.paid === true;
      const toggle = () => togglePayment(payment);
      return <View key={key} style={card(mine)}>
        <Text style={[styles.sentence, { color: theme.text }]}>
          {transferWording(payment, names, user.uid)} <Text style={{ fontFamily: monoFont, color: mine ? theme.accent : theme.text }}>
            {paymentAmount(payment, rate, rounded)}
          </Text>
        </Text>
        <View style={styles.row}>
          <Text style={{ flex: 1, fontWeight: '700', color: paid ? theme.green : theme.textSecondary }}>
            {!paymentLoaded ? 'Checking status…' : paid ? 'Paid' : 'Unpaid'}
          </Text>
          {game.hostUid === user.uid && <Button variant="secondary" label={paid ? 'Undo paid mark' : 'Mark paid'}
            style={styles.mark} busy={paymentBusy === key} disabled={!paymentLoaded || !!paymentBusy}
            onPress={() => paid ? alert('Undo paid mark?', 'This puts the transfer back on the unpaid checklist.', [
              { text: 'Keep paid', style: 'cancel' }, { text: 'Undo mark', onPress: toggle },
            ]) : toggle()} />}
        </View>
      </View>;
    })}
    <Notice message={payments.length ? 'The host marks payments here. No money moves in the app.' : 'No transfers needed.'} />
    {rounded && <Notice message="Cash nets are rounded to the cent. Approximate chip equivalents are marked ≈. Final stacks are exact." />}
    <Notice error message={paymentError} />
    {!!paymentError && <Button variant="secondary" label="Retry checklist" onPress={() => setPaymentAttempt(n => n + 1)} />}

    <Text style={[styles.heading, { color: theme.text }]}>Final results</Text>
    {results.map(p => <View key={p.id} style={card(p.id === user.uid)}>
      <View style={styles.row}>
        <Avatar name={p.displayName} photoURL={p.photoURL} size={36} />
        <Text style={{ flex: 1, fontFamily: displayFont, fontSize: 18, color: theme.text }}>
          {p.displayName}{p.id === user.uid ? ' · You' : ''}
        </Text>
      </View>
      <Text style={[styles.result, { color: p.net < 0 ? theme.red : p.net > 0 ? theme.green : theme.text }]}>
        {resultAmount(p.net, p.cents, rate)}
      </Text>
      <Text style={{ fontFamily: monoFont, color: theme.textSecondary }}>Buy-in {p.totalBuyIn} · Final stack {p.stack}</Text>
      {!user.isAnonymous && addableAccounts.has(p.id) && !connectedUids.has(p.id) && !sentRequests.has(p.id) &&
        <Button variant="secondary" label={`Add ${p.displayName} as friend`} onPress={() => handleAddFriend(p.id)} />}
      {sentRequests.has(p.id) && <Notice message="Friend request sent" />}
    </View>)}
    <Text style={{ fontFamily: monoFont, color: theme.textSecondary, marginVertical: 14 }}>{balanceSummary(players)}</Text>
    <View style={styles.row}>
      <Button style={{ flex: 1 }} variant="secondary" label="Session stats" onPress={() => navigation.navigate('SessionStats', { gameCode })} />
      <Button style={{ flex: 1 }} variant="secondary" label="Hand history" onPress={() => navigation.navigate('HandHistory', { gameCode })} />
    </View>
    {saveStatus === 'error' && !game.resultsRecorded && allStatus !== 'saved' && <>
      <Notice error message="Your result could not be saved." />
      <Button variant="secondary" label="Retry saving result" onPress={() => setSaveAttempt(n => n + 1)} />
    </>}
    {allStatus === 'error' && !game.resultsRecorded ? <>
      <Notice error message="Could not save everyone’s results. Check your connection and retry." />
      <Button variant="secondary" label="Retry saving everyone’s results" onPress={() => setAllAttempt(n => n + 1)} />
    </> : <Notice message={game.resultsRecorded || allStatus === 'saved' ? 'Everyone’s results are saved.' : 'Saving results…'} />}
  </PhonePage>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  card: { padding: 16, borderWidth: 1, borderRadius: 16, marginBottom: 10, gap: 10 },
  sentence: { fontFamily: displayFont, fontSize: 20, lineHeight: 29 },
  mark: { minHeight: 44, paddingVertical: 8 },
  heading: { fontFamily: displayFont, fontSize: 23, marginTop: 14, marginBottom: 12 },
  result: { fontFamily: monoFont, fontSize: 19, fontWeight: '700' },
});
