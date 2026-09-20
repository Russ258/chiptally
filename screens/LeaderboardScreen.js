import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Image } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont, monoFont } from '../theme/fonts';
import { fetchFriendsLeaderboard } from '../lib/leaderboard';

export default function LeaderboardScreen({ navigation }) {
  const { user } = useAuth();
  const { theme } = useTheme();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!user || user.isAnonymous) {
      setLoading(false);
      return;
    }
    fetchFriendsLeaderboard(user.uid)
      .then(setEntries)
      // Without this the rejection became an unhandled promise rejection and the screen quietly rendered the
      // "No friends yet" empty state, which reads as "you have no friends" rather than "this didn't load".
      .catch((e) => {
        console.warn('[chiptally] failed to load leaderboard', e);
        setError(true);
      })
      .finally(() => setLoading(false));
  }, [user]);

  if (user?.isAnonymous) {
    return (
      <View style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <Text style={[styles.emptyTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
          Create an account to see the leaderboard
        </Text>
        <Text style={[styles.emptyHint, { color: theme.textSecondary }]}>
          It ranks you against your friends' lifetime results — both need a permanent account.
        </Text>
        <TouchableOpacity style={[styles.ctaBtn, { backgroundColor: theme.accent }]} onPress={() => navigation.navigate('Profile')}>
          <Text style={[styles.ctaBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Go to Profile</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (loading) {
    return (
      <View style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <Text style={{ color: theme.textSecondary }}>Loading…</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <Text style={[styles.emptyTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>
          Couldn't load the leaderboard
        </Text>
        <Text style={[styles.emptyHint, { color: theme.textSecondary }]}>Check your connection and try again.</Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {entries.length <= 1 ? (
        <View style={styles.centered}>
          <Text style={[styles.emptyTitle, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>No friends yet</Text>
          <Text style={[styles.emptyHint, { color: theme.textSecondary }]}>Add friends to start comparing lifetime results.</Text>
          <TouchableOpacity style={[styles.ctaBtn, { backgroundColor: theme.accent }]} onPress={() => navigation.navigate('Friends')}>
            <Text style={[styles.ctaBtnText, { color: theme.accentText, fontFamily: displayFont, fontWeight: 'normal' }]}>Add Friends</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          contentContainerStyle={styles.list}
          data={entries}
          keyExtractor={(e) => e.uid}
          renderItem={({ item, index }) => (
            <View style={[styles.row, { backgroundColor: item.isMe ? theme.accentSoft : theme.surfaceAlt }]}>
              <Text style={[styles.rank, { color: theme.textSecondary, fontFamily: monoFont }]}>{index + 1}</Text>
              {item.photoURL ? (
                <Image source={{ uri: item.photoURL }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder, { backgroundColor: theme.accent }]}>
                  <Text style={styles.avatarInitial}>{item.displayName.charAt(0).toUpperCase()}</Text>
                </View>
              )}
              <Text style={[styles.name, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]} numberOfLines={1}>
                {item.displayName}{item.isMe ? ' (you)' : ''}
              </Text>
              <Text style={[styles.net, { color: item.totalNet >= 0 ? theme.green : theme.red, fontFamily: monoFont }]}>
                {item.totalNet >= 0 ? '+' : ''}{item.totalNet}
              </Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyTitle: { fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  emptyHint: { fontSize: 14, textAlign: 'center', marginBottom: 24 },
  ctaBtn: { paddingVertical: 13, paddingHorizontal: 28, borderRadius: 8 },
  ctaBtnText: { fontSize: 15, fontWeight: '600' },
  list: { padding: 20 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 10, padding: 12, marginBottom: 8,
  },
  rank: { fontSize: 14, fontWeight: '700', width: 20 },
  avatar: { width: 36, height: 36, borderRadius: 18 },
  avatarPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  name: { flex: 1, fontSize: 15, fontWeight: '600' },
  net: { fontSize: 16, fontWeight: '800' },
});
