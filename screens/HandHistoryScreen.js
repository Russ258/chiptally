import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList } from 'react-native';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { useLiveGame } from '../hooks/useLiveGame';
import LoadState from '../components/LoadState';
import { useTheme } from '../contexts/ThemeContext';
import {
  groupActionsByHand, formatActionLine, getBiggestPot, sortActionLog, excludeUndoneActions,
} from '../lib/handHistory';
import { monoFont, displayFont } from '../theme/fonts';

export default function HandHistoryScreen({ route }) {
  const { gameCode } = route.params;
  const { theme } = useTheme();
  const [actions, setActions] = useState([]);
  const { players, error: gameError, retry: retryGame, loading: gameLoading } = useLiveGame(gameCode);
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    setLoadError(null);
    setLoading(true);
    const q = query(collection(db, 'games', gameCode, 'actions'), orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(q, (snap) => {
      // The query's orderBy gets the coarse ordering; sortActionLog fixes what it can't — same-commit ties and
      // not-yet-acked writes whose createdAt is still null locally. excludeUndoneActions then hides anything the
      // host has taken back, so the history reads as what actually happened at the table.
      setLoading(false);
      setActions(excludeUndoneActions(sortActionLog(snap.docs.map((d) => ({ id: d.id, ...d.data() })))));
    }, (error) => { setLoadError(error); setLoading(false); });
    return unsub;
  }, [gameCode, attempt]);

  const playersBySeat = {};
  players.forEach((p) => {
    if (p.seatIndex !== null && p.seatIndex !== undefined) playersBySeat[p.seatIndex] = p.displayName;
  });

  const hands = groupActionsByHand(actions);
  const biggestPot = getBiggestPot(actions);

  if (loadError || gameError || loading || gameLoading) return <LoadState error={loadError || gameError} message="Loading hand history…" onRetry={() => { retryGame(); setAttempt((value) => value + 1); }} />;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {biggestPot && (
        <Text style={[styles.summary, { color: theme.textSecondary }]}>
          Biggest pot this session: <Text style={{ color: theme.accent, fontFamily: monoFont, fontWeight: '700' }}>${biggestPot.amount}</Text> (Hand #{biggestPot.handNumber})
        </Text>
      )}
      <FlatList
        data={hands}
        keyExtractor={(h) => String(h.handNumber)}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <View style={[styles.handCard, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
            {item.events.map((event, i) => (
              <Text
                key={i}
                style={[
                  styles.line,
                  { color: event.type === 'pot_awarded' ? theme.accent : theme.text, fontFamily: displayFont, fontWeight: 'normal' },
                  event.type === 'street_advance' && { color: theme.textSecondary, fontSize: 12 },
                ]}
              >
                {formatActionLine(event, playersBySeat)}
              </Text>
            ))}
          </View>
        )}
        ListEmptyComponent={<Text style={{ color: theme.textSecondary, textAlign: 'center', marginTop: 40 }}>No hands played yet.</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20 },
  summary: { fontSize: 13, textAlign: 'center', marginBottom: 16 },
  list: { paddingBottom: 20 },
  handCard: { borderRadius: 8, borderWidth: 1, padding: 14, marginBottom: 10 },
  line: { fontSize: 14, marginBottom: 4 },
});
