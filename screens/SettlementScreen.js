import React, { useEffect, useState, useRef, useCallback } from 'react';
import { View, Text, Share } from 'react-native';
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
import { calcSettlement, paymentKey } from '../lib/settlement';
import { recordSessionResult } from '../lib/leaderboard';
import { listMyFriendships, sendFriendRequest } from '../lib/friendships';
import Button from '../components/Button';
import { PhonePage, PageHeading, Avatar, Metric, Notice } from '../components/PhoneUI';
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
  const [allStatus,setAllStatus]=useState('idle'),[allAttempt,setAllAttempt]=useState(0),[paymentMarks,setPaymentMarks]=useState({}),[paymentLoaded,setPaymentLoaded]=useState(false),[paymentError,setPaymentError]=useState(''),[paymentAttempt,setPaymentAttempt]=useState(0),[paymentBusy,setPaymentBusy]=useState(null);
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
  const {
    net,
    payments
  } = calcSettlement(players);
  // Resolves a participant name for the suggested transfer recap.
  const nameOf = id => players.find(p => p.id === id)?.displayName || 'Unknown';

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
    if(!settlementReady)return;
    setPaymentLoaded(false);setPaymentError('');
    return onSnapshot(collection(db,'games',gameCode,'payments'),{includeMetadataChanges:true},snapshot=>{
      setPaymentMarks(Object.fromEntries(snapshot.docs.map(doc=>[doc.id,doc.data()])));
      setPaymentLoaded(!snapshot.metadata.fromCache);
    },error=>{setPaymentError('The payment checklist could not sync. Try again when connected.');setPaymentLoaded(false);});
  },[settlementReady,gameCode,paymentAttempt]));

  // Changes only the host's paid checklist and relies on the backend to validate the exact final transfer.
  const togglePayment=async(payment)=>{
    if(paymentBusyRef.current)return;paymentBusyRef.current=true;const key=paymentKey(payment);setPaymentBusy(key);setPaymentError('');
    const paid=paymentMarks[key]?.paid===true;
    try{await callLaunchService('markSettlementPayment',{gameCode,from:payment.from,to:payment.to,paid:!paid,expectedPaid:paid});}
    catch(error){setPaymentError(error.message);}
    finally{paymentBusyRef.current=false;setPaymentBusy(null);}
  };

  // Figures out who's already connected (any status) and who else at this table could be added as a friend —
  // real accounts only, one shared friendships query instead of a point-read per other player.
  useEffect(() => {
    if (!settlementReady || fetchedFriendDataRef.current || !user || players.length === 0) return;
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

  // Builds a plain-text "who owes who" recap and hands it to the native share sheet (text, email, etc).
  const handleShare = () => {
    const lines = [`ChipTally — Game #${gameCode}`];
    players.forEach(p => {
      const n = net[p.id] || 0;
      lines.push(`${p.displayName}: ${n >= 0 ? '+' : ''}${n}`);
    });
    lines.push('');
    if (payments.length === 0) {
      lines.push('No transfers needed.');
    } else {
      payments.forEach(p => lines.push(`${nameOf(p.from)} pays ${nameOf(p.to)} ${p.amount.toFixed(0)} units${paymentLoaded && paymentMarks[paymentKey(p)]?.paid ? ' · marked paid by host' : ''}`));
    }
    Share.share({
      message: lines.join('\n')
    }).catch(e => alert('Could not share', e.message));
  };
  if (loadError || !game) return <LoadState error={loadError} onRetry={retryLoad} onHome={() => navigation.navigate('Home')} />;
  if (game.status !== 'complete') return <LoadState error={new Error('This session has not ended yet.')} onHome={() => navigation.replace('GameTable', {
    gameCode
  })} />;
  if (!gameConfirmed || !playersConfirmed) return <LoadState message="Confirming final balances…" onHome={() => navigation.navigate('Home')} />;
  if (!settlementReady) return <LoadState error={new Error('The final stacks and buy-ins do not balance. Payments are unavailable until this is resolved.')} onRetry={retryLoad} onHome={() => navigation.navigate('Home')} />;
  const me = players.find(p => p.id === user.uid);
  const myNet = me ? net[me.id] || 0 : 0;
  return <PhonePage footer={<><Button label="Back to Home" onPress={() => navigation.popTo('Home')} /><Button variant="secondary" label="Share results" onPress={handleShare} /></>}>
    <PageHeading eyebrow={`TABLE ${gameCode} · ${game.currentHandNumber} ${game.currentHandNumber === 1 ? 'HAND' : 'HANDS'}`} title="That’s a wrap" detail="Final stacks confirmed. Here’s how everyone finished." />
    {me && <View style={{
      padding: 24,
      borderRadius: 20,
      backgroundColor: theme.surface,
      marginBottom: 24,
      gap: 14
    }}><View style={{
        flexDirection: 'row',
        gap: 12,
        alignItems: 'center'
      }}><Avatar name={me.displayName} photoURL={me.photoURL} size={44} /><Text style={{
          color: theme.text,
          fontFamily: displayFont,
          fontSize: 21
        }}>You finished</Text></View><Text style={{
        fontFamily: monoFont,
        fontSize: 44,
        color: myNet < 0 ? theme.red : myNet > 0 ? theme.green : theme.text
      }}>{myNet >= 0 ? '+' : ''}{myNet}</Text><View style={{
        flexDirection: 'row',
        gap: 20
      }}><Metric label="Total buy-in" value={me.totalBuyIn} /><Metric label="Final stack" value={me.stack} /></View></View>}
    <Notice message={saveStatus === 'saving' ? 'Saving your result…' : saveStatus === 'saved' ? 'Your result is saved.' : null} />
    {saveStatus === 'error' && <><Notice error message="Your result could not be saved." /><Button variant="secondary" label="Retry saving result" onPress={() => setSaveAttempt(n => n + 1)} /></>}
    <Notice message={game.resultsRecorded || allStatus==='saved'?'Everyone’s result is saved, including players who closed the app.':allStatus==='saving'?'Saving results for everyone…':null} />
    {allStatus==='error' && !game.resultsRecorded && <><Notice error message="Your own result can still save here. Saving everyone’s results needs a connection to the launch service." /><Button variant="secondary" label="Retry saving everyone’s results" onPress={()=>setAllAttempt(value=>value+1)} /></>}
    <View style={{
      flexDirection: 'row',
      gap: 10,
      marginBottom: 24
    }}><Button style={{
        flex: 1
      }} variant="secondary" label="Session stats" onPress={() => navigation.navigate('SessionStats', {
        gameCode
      })} /><Button style={{
        flex: 1
      }} variant="secondary" label="Hand history" onPress={() => navigation.navigate('HandHistory', {
        gameCode
      })} /></View>
    <Text style={{
      color: theme.text,
      fontFamily: displayFont,
      fontSize: 23,
      marginBottom: 8
    }}>Suggested transfers</Text><Text style={{
      color: theme.textSecondary,
      fontSize: 14,
      lineHeight: 21,
      marginBottom: 18
    }}>One way to balance the final results. The host can mark agreed transfers paid; this checklist does not move money.</Text>
    {!!payments.length && <Notice message={paymentLoaded?`${payments.filter(p=>paymentMarks[paymentKey(p)]?.paid===true).length}/${payments.length} transfers marked paid${game.hostUid===user.uid?' · you manage this checklist':''}`:'Connecting to the payment checklist…'} />}
    <Notice error message={paymentError} />{paymentError&&<Button variant="secondary" label="Retry checklist" onPress={()=>setPaymentAttempt(value=>value+1)} />}
    {payments.length ? payments.map((p, i) => <View key={i} style={{
      padding: 18,
      borderRadius: 16,
      backgroundColor: theme.surface,
      marginBottom: 10,
      gap: 12
    }}><Text style={{
        color: theme.text,
        fontFamily: displayFont,
        fontSize: 18
      }}>{nameOf(p.from)} → {nameOf(p.to)}</Text><Text style={{
        color: theme.accent,
        fontFamily: monoFont,
        fontSize: 28
      }}>{p.amount}</Text>{paymentLoaded && <Notice message={paymentMarks[paymentKey(p)]?.paid?'Marked paid by host':'Awaiting payment'} />}{game.hostUid===user.uid && <Button variant="secondary" label={paymentMarks[paymentKey(p)]?.paid?'Undo paid mark':'Mark paid'} busy={paymentBusy===paymentKey(p)} disabled={!paymentLoaded||!!paymentBusy} onPress={()=>paymentMarks[paymentKey(p)]?.paid?alert('Undo paid mark?','This puts the transfer back on the unpaid checklist.',[{text:'Keep paid',style:'cancel'},{text:'Undo mark',onPress:()=>togglePayment(p)}]):togglePayment(p)} />}</View>) : <Notice message="No transfers needed — everyone finished even." />}
    <Text style={{
      color: theme.text,
      fontFamily: displayFont,
      fontSize: 23,
      marginTop: 22,
      marginBottom: 16
    }}>Everyone’s result</Text>
    {[...players].sort((a, b) => (net[b.id] || 0) - (net[a.id] || 0)).map(p => <View key={p.id} style={{
      backgroundColor: p.id === user.uid ? theme.accentSoft : theme.surface,
      padding: 16,
      borderRadius: 16,
      marginBottom: 10,
      gap: 14
    }}><View style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12
      }}><Avatar name={p.displayName} photoURL={p.photoURL} /><View style={{
          flex: 1
        }}><Text style={{
            color: theme.text,
            fontFamily: displayFont,
            fontSize: 17
          }}>{p.displayName}{p.id === user.uid ? ' · you' : ''}</Text></View><Text style={{
          fontFamily: monoFont,
          fontSize: 20,
          color: net[p.id] < 0 ? theme.red : net[p.id] > 0 ? theme.green : theme.text
        }}>{net[p.id] >= 0 ? '+' : ''}{net[p.id] || 0}</Text></View><View style={{
        flexDirection: 'row',
        justifyContent: 'space-between'
      }}><Text style={{
          color: theme.textSecondary
        }}>Buy-in <Text style={{
            fontFamily: monoFont
          }}>{p.totalBuyIn}</Text></Text><Text style={{
          color: theme.textSecondary
        }}>Final <Text style={{
            fontFamily: monoFont
          }}>{p.stack}</Text></Text></View>{!user.isAnonymous && addableAccounts.has(p.id) && !connectedUids.has(p.id) && !sentRequests.has(p.id) && p.id !== user.uid && <Button variant="secondary" label={`Add ${p.displayName} as friend`} onPress={() => handleAddFriend(p.id)} />}{sentRequests.has(p.id) && <Notice message="Friend request sent" />}</View>)}
    <Notice message={`All chips accounted for · Buy-ins ${players.reduce((n, p) => n + p.totalBuyIn, 0)} = final stacks ${players.reduce((n, p) => n + p.stack, 0)}.`} />
  </PhonePage>;
}
