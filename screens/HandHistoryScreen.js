import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, FlatList, Pressable } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { useLiveGame } from '../hooks/useLiveGame';
import LoadState from '../components/LoadState';
import { useTheme } from '../contexts/ThemeContext';
import { groupActionsByHand, formatActionLine, getBiggestPot, sortActionLog, excludeUndoneActions } from '../lib/handHistory';
import { monoFont, displayFont } from '../theme/fonts';
import { Field, PageHeading } from '../components/PhoneUI';

// Presents expandable hand summaries and a readable street timeline with hand-number filtering.
export default function HandHistoryScreen({
  route
}) {
  const {
    gameCode
  } = route.params;
  const {
    theme
  } = useTheme();
  const [actions, setActions] = useState([]),
    [loadError, setLoadError] = useState(null),
    [loading, setLoading] = useState(true),
    [attempt, setAttempt] = useState(0);
  const [filter, setFilter] = useState(route.params.handNumber ? String(route.params.handNumber) : '');
  const [expanded, setExpanded] = useState(route.params.handNumber || null);
  const {
    players,
    error: gameError,
    retry: retryGame,
    loading: gameLoading
  } = useLiveGame(gameCode);
  useFocusEffect(useCallback(() => {
    setLoadError(null);
    const unsub = onSnapshot(query(collection(db, 'games', gameCode, 'actions'), orderBy('createdAt', 'asc')), snap => {
      setLoading(false);
      setActions(excludeUndoneActions(sortActionLog(snap.docs.map(d => ({
        id: d.id,
        ...d.data()
      })))));
    }, e => {
      setLoadError(e);
      setLoading(false);
    });
    return unsub;
  }, [gameCode, attempt]));
  useEffect(() => {
    if (route.params.handNumber != null) {
      setFilter(String(route.params.handNumber));
      setExpanded(route.params.handNumber);
    }
  }, [route.params.handNumber]);
  const names = Object.fromEntries(players.filter(p => p.seatIndex != null).map(p => [p.seatIndex, p.displayName]));
  const hands = groupActionsByHand(actions).filter(h => !filter || String(h.handNumber) === filter.trim());
  const biggest = getBiggestPot(actions);
  if (loadError || gameError || loading || gameLoading) return <LoadState error={loadError || gameError} message="Loading hand history…" onRetry={() => {
    retryGame();
    setAttempt(n => n + 1);
  }} />;
  return <View style={{
    flex: 1,
    backgroundColor: theme.background
  }}><FlatList data={hands} keyExtractor={h => String(h.handNumber)} contentContainerStyle={{
      padding: 20,
      paddingBottom: 40
    }} ListHeaderComponent={<><PageHeading eyebrow={`TABLE ${gameCode}`} title="Every hand, remembered" detail="Open a hand to follow the action street by street." /><Field numeric label="Find a hand" placeholder="Hand number" value={filter} onChangeText={setFilter} keyboardType="number-pad" />{biggest && <Pressable accessibilityRole="button" onPress={() => {
        setFilter(String(biggest.handNumber));
        setExpanded(biggest.handNumber);
      }} style={{
        minHeight: 52,
        justifyContent: 'center',
        marginBottom: 16
      }}><Text style={{
          color: theme.accent
        }}>Biggest pot <Text style={{
            fontFamily: monoFont
          }}>{biggest.amount}</Text> · Hand {biggest.handNumber}</Text></Pressable>}</>} renderItem={({
      item
    }) => {
      const results = item.events.filter(e => ['pot_awarded', 'hand_won_by_fold'].includes(e.type));
      const summary = results.map(e => formatActionLine(e, names).replace(/\$/g, '')).join(' · ') || 'Hand in progress';
      const open = expanded === item.handNumber;
      return <View style={{
        backgroundColor: theme.surface,
        borderRadius: 16,
        marginBottom: 12,
        overflow: 'hidden'
      }}><Pressable accessibilityRole="button" accessibilityState={{
          expanded: open
        }} onPress={() => setExpanded(open ? null : item.handNumber)} style={{
          padding: 18,
          minHeight: 80,
          gap: 8
        }}><View style={{
            flexDirection: 'row',
            justifyContent: 'space-between'
          }}><Text style={{
              fontFamily: displayFont,
              color: theme.text,
              fontSize: 20
            }}>Hand <Text style={{
                fontFamily: monoFont
              }}>{item.handNumber}</Text></Text><Text style={{
              color: theme.accent
            }}>{open ? 'Hide' : 'Details'}</Text></View><Text style={{
            color: theme.textSecondary,
            fontSize: 14,
            lineHeight: 21
          }}>{summary}</Text></Pressable>{open && <View style={{
          padding: 18,
          paddingTop: 0
        }}>{item.events.map((e, i) => <View key={e.id || i} style={{
            paddingVertical: 10,
            borderTopWidth: 1,
            borderColor: theme.border
          }}><Text style={{
              color: e.type === 'street_advance' ? theme.accent : theme.text,
              fontSize: 14,
              lineHeight: 22,
              fontWeight: e.type === 'street_advance' ? '600' : '400'
            }}>{formatActionLine(e, names).replace(/\$/g, '').split(/(\b\d+\b)/).map((part, j) => /^\d+/.test(part) ? <Text key={j} style={{
                fontFamily: monoFont
              }}>{part}</Text> : part)}</Text></View>)}</View>}</View>;
    }} ListEmptyComponent={<Text style={{
      color: theme.textSecondary,
      paddingVertical: 30,
      lineHeight: 22
    }}>{filter ? 'No hand with that number. Clear the field to see all hands.' : 'Your first recorded hand will appear here.'}</Text>} /></View>;
}
