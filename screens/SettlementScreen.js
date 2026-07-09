import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Share } from 'react-native';
import { collection, onSnapshot, doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { calcSettlement } from '../lib/settlement';
import { recordSessionResult } from '../lib/leaderboard';
import { listMyFriendships, sendFriendRequest } from '../lib/friendships';
import { monoFont, displayFont } from '../theme/fonts';

export default function SettlementScreen({ route, navigation }) {
  const { gameCode } = route.params;
  const { theme } = useTheme();
  const { user } = useAuth();
  const [game, setGame] = useState(null);
  const [players, setPlayers] = useState([]);
  const [connectedUids, setConnectedUids] = useState(new Set());
  const [addableAccounts, setAddableAccounts] = useState(new Set());
  const [sentRequests, setSentRequests] = useState(new Set());
  const recordedRef = useRef(false);
  const fetchedFriendDataRef = useRef(false);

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

  const { net, payments } = calcSettlement(players);
  const nameOf = (id) => players.find((p) => p.id === id)?.displayName || 'Unknown';

  // Records this device's own result exactly once per session (idempotent server-side too, this ref just
  // avoids a redundant transaction call on every re-render).
  useEffect(() => {
    if (recordedRef.current || !user || players.length === 0) return;
    const me = players.find((p) => p.id === user.uid);
    if (!me) return;
    recordedRef.current = true;
    recordSessionResult(gameCode, user.uid, {
      net: net[user.uid] || 0,
      totalBuyIn: me.totalBuyIn,
      finalStack: me.stack,
    }).catch((e) => console.warn('[chiptally] failed to record session result', e));
  }, [players, user, gameCode]);

  // Figures out who's already connected (any status) and who else at this table could be added as a friend —
  // real accounts only, one shared friendships query instead of a point-read per other player.
  useEffect(() => {
    if (fetchedFriendDataRef.current || !user || players.length === 0) return;
    fetchedFriendDataRef.current = true;
    (async () => {
      try {
        const friendships = await listMyFriendships(user.uid);
        const connected = new Set();
        friendships.forEach((f) => f.members.forEach((m) => { if (m !== user.uid) connected.add(m); }));
        setConnectedUids(connected);

        const others = players.filter((p) => p.id !== user.uid && !p.id.startsWith('guest_'));
        const addable = new Set();
        await Promise.all(others.map(async (p) => {
          const snap = await getDoc(doc(db, 'users', p.id));
          if (snap.data()?.hasAccount) addable.add(p.id);
        }));
        setAddableAccounts(addable);
      } catch (e) {
        console.warn('[chiptally] failed to load friend data', e);
      }
    })();
  }, [players, user]);

  const handleAddFriend = async (otherUid) => {
    if (!user) return;
    setSentRequests((prev) => new Set(prev).add(otherUid));
    try {
      await sendFriendRequest(user.uid, otherUid);
    } catch (e) {
      console.warn('[chiptally] failed to send friend request', e);
    }
  };

  // Builds a plain-text "who owes who" recap and hands it to the native share sheet (text, email, etc).
  const handleShare = () => {
    const lines = [`ChipTally — Game #${gameCode}`];
    players.forEach((p) => {
      const n = net[p.id] || 0;
      lines.push(`${p.displayName}: ${n >= 0 ? '+' : ''}${n}`);
    });
    lines.push('');
    if (payments.length === 0) {
      lines.push('All settled up!');
    } else {
      payments.forEach((p) => lines.push(`${nameOf(p.from)} pays ${nameOf(p.to)} $${p.amount.toFixed(0)}`));
    }
    Share.share({ message: lines.join('\n') });
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <Text style={[styles.title, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Session Settlement</Text>
      <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
        Game #{gameCode}{game ? ` · ${game.currentHandNumber} hand${game.currentHandNumber === 1 ? '' : 's'} played` : ''}
      </Text>

      <FlatList
        data={players}
        keyExtractor={(p) => p.id}
        style={styles.list}
        ListHeaderComponent={
          <View style={[styles.tableHeader, { borderBottomColor: theme.border }]}>
            <Text style={[styles.th, { flex: 2, color: theme.textSecondary }]}>Player</Text>
            <Text style={[styles.th, { color: theme.textSecondary }]}>Buy-in</Text>
            <Text style={[styles.th, { color: theme.textSecondary }]}>Final</Text>
            <Text style={[styles.th, { color: theme.textSecondary }]}>Net</Text>
          </View>
        }
        renderItem={({ item }) => {
          const n = net[item.id] || 0;
          const isMe = item.id === user?.uid;
          const canAdd = !isMe && addableAccounts.has(item.id) && !connectedUids.has(item.id) && !sentRequests.has(item.id);
          const alreadySent = !isMe && sentRequests.has(item.id) && !connectedUids.has(item.id);
          return (
            <View>
              <View style={styles.row}>
                <Text style={[styles.cell, { flex: 2, color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>{item.displayName}</Text>
                <Text style={[styles.cell, { color: theme.text, fontFamily: monoFont }]}>${item.totalBuyIn}</Text>
                <Text style={[styles.cell, { color: theme.text, fontFamily: monoFont }]}>${item.stack}</Text>
                <Text style={[styles.cell, { color: n >= 0 ? theme.green : theme.red, fontWeight: '700', fontFamily: monoFont }]}>
                  {n >= 0 ? '+' : ''}{n}
                </Text>
              </View>
              {canAdd && (
                <TouchableOpacity onPress={() => handleAddFriend(item.id)}>
                  <Text style={[styles.addFriendLink, { color: theme.accent }]}>+ Add {item.displayName} as friend</Text>
                </TouchableOpacity>
              )}
              {alreadySent && (
                <Text style={[styles.addFriendLink, { color: theme.textSecondary }]}>Friend request sent</Text>
              )}
            </View>
          );
        }}
      />

      <Text style={[styles.sectionTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Suggested Payments</Text>
      {payments.length === 0 ? (
        <Text style={[styles.settled, { color: theme.textSecondary }]}>All settled up!</Text>
      ) : (
        payments.map((p, i) => (
          <Text key={i} style={[styles.payment, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
            {nameOf(p.from)} pays {nameOf(p.to)} <Text style={{ color: theme.accent, fontWeight: '700', fontFamily: monoFont }}>${p.amount.toFixed(0)}</Text>
          </Text>
        ))
      )}

      <View style={styles.linkRow}>
        <TouchableOpacity onPress={() => navigation.navigate('Leaderboard')}>
          <Text style={[styles.leaderboardLink, { color: theme.accent }]}>View Leaderboard</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => navigation.navigate('HandHistory', { gameCode })}>
          <Text style={[styles.leaderboardLink, { color: theme.accent }]}>View Hand History</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={[styles.shareBtn, { borderColor: theme.border }]} onPress={handleShare}>
        <Text style={[styles.shareBtnText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Share Summary</Text>
      </TouchableOpacity>

      <TouchableOpacity style={[styles.doneBtn, { backgroundColor: theme.accent }]} onPress={() => navigation.popToTop()}>
        <Text style={[styles.doneBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Done</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20 },
  title: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  subtitle: { fontSize: 13, textAlign: 'center', marginBottom: 16 },
  list: { maxHeight: 280 },
  tableHeader: { flexDirection: 'row', borderBottomWidth: 1, paddingBottom: 6, marginBottom: 6 },
  th: { flex: 1, fontSize: 12, fontWeight: '600' },
  row: { flexDirection: 'row', paddingVertical: 8 },
  cell: { flex: 1, fontSize: 14 },
  addFriendLink: { fontSize: 12, marginBottom: 6, marginTop: -4 },
  sectionTitle: { fontSize: 15, fontWeight: '700', marginTop: 20, marginBottom: 10 },
  settled: { textAlign: 'center', marginTop: 10 },
  payment: { fontSize: 14, marginBottom: 8 },
  leaderboardLink: { textAlign: 'center', fontSize: 14, fontWeight: '600' },
  linkRow: { flexDirection: 'row', justifyContent: 'center', gap: 24, marginTop: 16 },
  shareBtn: { marginTop: 14, paddingVertical: 12, borderRadius: 8, alignItems: 'center', borderWidth: 1 },
  shareBtnText: { fontSize: 14, fontWeight: '600' },
  doneBtn: { marginTop: 16, paddingVertical: 14, borderRadius: 8, alignItems: 'center' },
  doneBtnText: { fontWeight: '700', fontSize: 16 },
});
