import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Share, Modal } from 'react-native';
import { collection, onSnapshot, doc, getDoc, getDocs, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { calcSettlement } from '../lib/settlement';
import { recordSessionResult } from '../lib/leaderboard';
import { listMyFriendships, sendFriendRequest } from '../lib/friendships';
import { sortActionLog, excludeUndoneActions } from '../lib/handHistory';
import {
  computeHeadToHead, computeWinRatePostflop, computeSessionAwards, computeVpipPfr, computeShowdownWinRate,
} from '../lib/sessionStats';
import { monoFont, displayFont } from '../theme/fonts';

export default function SettlementScreen({ route, navigation }) {
  const { gameCode } = route.params;
  const { theme } = useTheme();
  const { user } = useAuth();
  const [game, setGame] = useState(null);
  const [players, setPlayers] = useState([]);
  const [playersConfirmed, setPlayersConfirmed] = useState(false);
  const [connectedUids, setConnectedUids] = useState(new Set());
  const [addableAccounts, setAddableAccounts] = useState(new Set());
  const [sentRequests, setSentRequests] = useState(new Set());
  const [actions, setActions] = useState([]);
  const [statsVisible, setStatsVisible] = useState(false);
  const recordedRef = useRef(false);
  const fetchedFriendDataRef = useRef(false);
  const fetchedActionsRef = useRef(false);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'games', gameCode), (snap) => {
      if (snap.exists()) setGame({ id: snap.id, ...snap.data() });
    });
    return unsub;
  }, [gameCode]);

  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'games', gameCode, 'players'), (snap) => {
      setPlayers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      // Firestore serves the first emission from the local cache when it has one, and a cached read can predate
      // the final pot award. Everything on this screen is money, and recordSessionResult() writes a permanent,
      // idempotent lifetime-net row from it — one that can never be corrected once written — so that write waits
      // for a snapshot the server has actually confirmed, with no local writes still in flight.
      if (!snap.metadata.fromCache && !snap.metadata.hasPendingWrites) setPlayersConfirmed(true);
    });
    return unsub;
  }, [gameCode]);

  // Session stats only need a one-time read (the session's over, the log won't change) rather than a live
  // subscription — a plain getDocs is enough and avoids an unnecessary open listener on a finished game.
  useEffect(() => {
    if (fetchedActionsRef.current) return;
    fetchedActionsRef.current = true;
    (async () => {
      try {
        const q = query(collection(db, 'games', gameCode, 'actions'), orderBy('createdAt', 'asc'));
        const snap = await getDocs(q);
        // Same-commit entries tie on createdAt, so sortActionLog applies the seq tiebreaker — computeVpipPfr
        // reads each player's FIRST preflop action per hand, which is only meaningful on a correctly ordered log.
        // excludeUndoneActions then drops anything the host took back, so an undone fold can't score.
        setActions(excludeUndoneActions(sortActionLog(snap.docs.map((d) => ({ id: d.id, ...d.data() })))));
      } catch (e) {
        console.warn('[chiptally] failed to load session stats', e);
      }
    })();
  }, [gameCode]);

  const { net, payments } = calcSettlement(players);
  const nameOf = (id) => players.find((p) => p.id === id)?.displayName || 'Unknown';

  const headToHead = actions.length > 0 ? computeHeadToHead(actions, players) : [];
  const winRatePostflop = actions.length > 0 ? computeWinRatePostflop(actions, players) : [];
  const sessionAwards = actions.length > 0 ? computeSessionAwards(actions) : null;
  const vpipPfr = actions.length > 0 ? computeVpipPfr(actions) : [];
  const showdownWinRate = actions.length > 0 ? computeShowdownWinRate(actions, players) : [];

  // Records this device's own result exactly once per session (idempotent server-side too, this ref just
  // avoids a redundant transaction call on every re-render).
  useEffect(() => {
    if (recordedRef.current || !user || players.length === 0 || !playersConfirmed) return;
    const me = players.find((p) => p.id === user.uid);
    if (!me) return;
    recordedRef.current = true;
    recordSessionResult(gameCode, user.uid, {
      net: net[user.uid] || 0,
      totalBuyIn: me.totalBuyIn,
      finalStack: me.stack,
    }).catch((e) => console.warn('[chiptally] failed to record session result', e));
  }, [players, playersConfirmed, user, gameCode]);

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
    <ScrollView style={[styles.container, { backgroundColor: theme.background }]} contentContainerStyle={styles.scroll}>
      <Text style={[styles.title, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Session Settlement</Text>
      <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
        Game #{gameCode}{game ? ` · ${game.currentHandNumber} hand${game.currentHandNumber === 1 ? '' : 's'} played` : ''}
      </Text>

      <View style={[styles.tableHeader, { borderBottomColor: theme.border }]}>
        <Text style={[styles.th, { flex: 2, color: theme.textSecondary }]}>Player</Text>
        <Text style={[styles.th, { color: theme.textSecondary }]}>Buy-in</Text>
        <Text style={[styles.th, { color: theme.textSecondary }]}>Final</Text>
        <Text style={[styles.th, { color: theme.textSecondary }]}>Net</Text>
      </View>
      {players.map((item) => {
        const n = net[item.id] || 0;
        const isMe = item.id === user?.uid;
        const canAdd = !isMe && addableAccounts.has(item.id) && !connectedUids.has(item.id) && !sentRequests.has(item.id);
        const alreadySent = !isMe && sentRequests.has(item.id) && !connectedUids.has(item.id);
        return (
          <View key={item.id}>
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
      })}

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

      {(sessionAwards || winRatePostflop.length > 0 || headToHead.length > 0 || vpipPfr.length > 0 || showdownWinRate.length > 0) && (
        <TouchableOpacity
          style={[styles.statsBtn, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
          onPress={() => setStatsVisible(true)}
        >
          <Text style={[styles.statsBtnText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Session Stats</Text>
        </TouchableOpacity>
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

      <Modal visible={statsVisible} transparent animationType="slide" onRequestClose={() => setStatsVisible(false)}>
        <View style={styles.statsOverlay}>
          <View style={[styles.statsModal, { backgroundColor: theme.surface }]}>
            <View style={styles.statsHeader}>
              <Text style={[styles.statsTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>Session Stats</Text>
              <TouchableOpacity onPress={() => setStatsVisible(false)}>
                <Text style={[styles.statsClose, { color: theme.accent }]}>Done</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.statsScroll}>
              {sessionAwards && (
                <View style={styles.statsSection}>
                  <Text style={[styles.statsSectionTitle, { color: theme.textSecondary }]}>Awards</Text>
                  {sessionAwards.biggestPot && (
                    <AwardRow theme={theme} label="Biggest Pot" name={sessionAwards.biggestPot.displayName}
                      detail={`$${sessionAwards.biggestPot.amount} · Hand #${sessionAwards.biggestPot.handNumber}`} />
                  )}
                  {sessionAwards.comeback && (
                    <AwardRow theme={theme} label="Comeback of the Night" name={sessionAwards.comeback.displayName}
                      detail={`$${sessionAwards.comeback.amount} · Hand #${sessionAwards.comeback.handNumber}`} />
                  )}
                  {sessionAwards.mostAggressive && (
                    <AwardRow theme={theme} label="Most Aggressive" name={sessionAwards.mostAggressive.displayName}
                      detail={`${sessionAwards.mostAggressive.count} raises`} />
                  )}
                  {sessionAwards.mostFolds && (
                    <AwardRow theme={theme} label="Most Folds" name={sessionAwards.mostFolds.displayName}
                      detail={`${sessionAwards.mostFolds.count} folds`} />
                  )}
                  {sessionAwards.mostRebuys && (
                    <AwardRow theme={theme} label="Degen of the Night" name={sessionAwards.mostRebuys.displayName}
                      detail={`${sessionAwards.mostRebuys.count} rebuy${sessionAwards.mostRebuys.count === 1 ? '' : 's'}`} />
                  )}
                </View>
              )}

              {vpipPfr.length > 0 && (
                <View style={styles.statsSection}>
                  <Text style={[styles.statsSectionTitle, { color: theme.textSecondary }]}>VPIP / PFR</Text>
                  {vpipPfr.map((v) => {
                    const vpipPct = Math.round(v.vpip * 100);
                    const pfrPct = Math.round(v.pfr * 100);
                    return (
                      <View key={v.playerId} style={[styles.statRow, { backgroundColor: theme.surfaceAlt }]}>
                        <View style={styles.statRowTop}>
                          <Text style={[styles.statRowName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]} numberOfLines={1}>{v.displayName}</Text>
                          <Text style={[styles.statRowPct, { color: theme.accent, fontFamily: monoFont }]}>{vpipPct}% / {pfrPct}%</Text>
                        </View>
                        <View style={styles.vpipBars}>
                          <View style={[styles.statBarTrack, styles.vpipBarTrack, { backgroundColor: theme.border }]}>
                            <View style={[styles.statBarFill, { backgroundColor: theme.accent, width: `${vpipPct}%` }]} />
                          </View>
                          <View style={[styles.statBarTrack, styles.vpipBarTrack, { backgroundColor: theme.border }]}>
                            <View style={[styles.statBarFill, { backgroundColor: theme.badgeBB, width: `${pfrPct}%` }]} />
                          </View>
                        </View>
                        <Text style={[styles.statRowSub, { color: theme.textSecondary }]}>VPIP {vpipPct}% · PFR {pfrPct}% · {v.hands} hands</Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {showdownWinRate.length > 0 && (
                <View style={styles.statsSection}>
                  <Text style={[styles.statsSectionTitle, { color: theme.textSecondary }]}>Showdown Win Rate</Text>
                  {showdownWinRate.map((s) => {
                    const pct = Math.round(s.winRate * 100);
                    return (
                      <View key={s.playerId} style={[styles.statRow, { backgroundColor: theme.surfaceAlt }]}>
                        <View style={styles.statRowTop}>
                          <Text style={[styles.statRowName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]} numberOfLines={1}>{s.displayName}</Text>
                          <Text style={[styles.statRowPct, { color: theme.accent, fontFamily: monoFont }]}>{pct}%</Text>
                        </View>
                        <View style={[styles.statBarTrack, { backgroundColor: theme.border }]}>
                          <View style={[styles.statBarFill, { backgroundColor: theme.accent, width: `${pct}%` }]} />
                        </View>
                        <Text style={[styles.statRowSub, { color: theme.textSecondary }]}>{s.handsWon}/{s.handsReached} hands won at showdown</Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {winRatePostflop.length > 0 && (
                <View style={styles.statsSection}>
                  <Text style={[styles.statsSectionTitle, { color: theme.textSecondary }]}>Win Rate Postflop</Text>
                  {winRatePostflop.map((w) => {
                    const pct = Math.round(w.winRate * 100);
                    return (
                      <View key={w.playerId} style={[styles.statRow, { backgroundColor: theme.surfaceAlt }]}>
                        <View style={styles.statRowTop}>
                          <Text style={[styles.statRowName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]} numberOfLines={1}>{w.displayName}</Text>
                          <Text style={[styles.statRowPct, { color: theme.accent, fontFamily: monoFont }]}>{pct}%</Text>
                        </View>
                        <View style={[styles.statBarTrack, { backgroundColor: theme.border }]}>
                          <View style={[styles.statBarFill, { backgroundColor: theme.accent, width: `${pct}%` }]} />
                        </View>
                        <Text style={[styles.statRowSub, { color: theme.textSecondary }]}>{w.handsWon}/{w.handsSawFlop} hands won after seeing the flop</Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {headToHead.length > 0 && (
                <View style={styles.statsSection}>
                  <Text style={[styles.statsSectionTitle, { color: theme.textSecondary }]}>Head-to-Head</Text>
                  {headToHead.map((h) => (
                    <View key={`${h.playerA}-${h.playerB}`} style={[styles.h2hRow, { backgroundColor: theme.surfaceAlt }]}>
                      <Text style={[styles.h2hName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]} numberOfLines={1}>{h.nameA}</Text>
                      <Text style={[styles.h2hScore, { color: theme.accent, fontFamily: monoFont }]}>{h.aWins} – {h.bWins}</Text>
                      <Text style={[styles.h2hName, styles.h2hNameRight, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]} numberOfLines={1}>{h.nameB}</Text>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

// One row in the Awards section: a gold accent bar, the award's label/name, and a supporting detail line.
function AwardRow({ theme, label, name, detail }) {
  return (
    <View style={[styles.awardRow, { backgroundColor: theme.surfaceAlt, borderLeftColor: theme.badgeBB }]}>
      <Text style={[styles.awardLabel, { color: theme.textSecondary }]}>{label}</Text>
      <Text style={[styles.awardName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>{name}</Text>
      <Text style={[styles.awardDetail, { color: theme.textSecondary, fontFamily: monoFont }]}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 40 },
  title: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  subtitle: { fontSize: 13, textAlign: 'center', marginBottom: 16 },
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

  statsBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginTop: 20, paddingVertical: 14, borderRadius: 10, borderWidth: 1,
  },
  statsBtnText: { fontSize: 15, fontWeight: '600' },

  statsOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  statsModal: { borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 20, maxHeight: '85%' },
  statsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  statsTitle: { fontSize: 19, fontWeight: '700' },
  statsClose: { fontSize: 15, fontWeight: '600' },
  statsScroll: { flexGrow: 0 },
  statsSection: { marginBottom: 22 },
  statsSectionTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 10 },

  awardRow: {
    borderRadius: 10, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeftWidth: 3,
    padding: 12, marginBottom: 8,
  },
  awardLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  awardName: { fontSize: 15, marginTop: 2 },
  awardDetail: { fontSize: 12, marginTop: 2 },

  statRow: { borderRadius: 10, padding: 12, marginBottom: 8 },
  statRowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  statRowName: { fontSize: 15, flexShrink: 1, marginRight: 8 },
  statRowPct: { fontSize: 15, fontWeight: '700' },
  statBarTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  statBarFill: { height: 6, borderRadius: 3 },
  statRowSub: { fontSize: 11, marginTop: 6 },
  vpipBars: { flexDirection: 'row', gap: 6 },
  vpipBarTrack: { flex: 1 },

  h2hRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 8,
  },
  h2hName: { fontSize: 14, flex: 1 },
  h2hNameRight: { textAlign: 'right' },
  h2hScore: { fontSize: 16, fontWeight: '700', marginHorizontal: 12 },
});
