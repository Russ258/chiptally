import React, { useState, useCallback } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import LoadState from '../components/LoadState';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { displayFont, monoFont } from '../theme/fonts';
import { Avatar, PageHeading } from '../components/PhoneUI';
import { fetchFriendsLeaderboard } from '../lib/leaderboard';

// Ranks friends by all recorded lifetime results and identifies the scope explicitly.
export default function LeaderboardScreen({
  navigation
}) {
  const {
    user
  } = useAuth();
  const {
    theme
  } = useTheme();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    if (!user || user.isAnonymous) {
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    setError(null);
    fetchFriendsLeaderboard(user.uid).then(setEntries)
    // Without this the rejection became an unhandled promise rejection and the screen quietly rendered the
    // "No friends yet" empty state, which reads as "you have no friends" rather than "this didn't load".
    .catch(e => {
      console.warn('[chiptally] failed to load leaderboard', e);
      setError(e);
    }).finally(() => setLoading(false));
  }, [user?.uid, user?.isAnonymous, attempt]));
  if (user?.isAnonymous) {
    return <View style={[styles.container, styles.centered, {
      backgroundColor: theme.background
    }]}>
        <Text style={[styles.emptyTitle, {
        color: theme.text,
        fontFamily: displayFont,
        fontWeight: 'normal'
      }]}>
          Create an account to see the leaderboard
        </Text>
        <Text style={[styles.emptyHint, {
        color: theme.textSecondary
      }]}>
          It ranks you against your friends' lifetime results — both need a permanent account.
        </Text>
        <TouchableOpacity style={[styles.ctaBtn, {
        backgroundColor: theme.accent
      }]} onPress={() => navigation.navigate('Profile', {
        createAccount: true
      })}>
          <Text style={[styles.ctaBtnText, {
          color: theme.accentText,
          fontFamily: displayFont,
          fontWeight: 'normal'
        }]}>Create account</Text>
        </TouchableOpacity>
      </View>;
  }
  if (loading && !entries.length) {
    return <View style={[styles.container, styles.centered, {
      backgroundColor: theme.background
    }]}>
        <Text style={{
        color: theme.textSecondary
      }}>Loading…</Text>
      </View>;
  }
  if (error) return <LoadState error={error} onRetry={() => setAttempt(value => value + 1)} />;
  return <View style={[styles.container, {
    backgroundColor: theme.background
  }]}>
      {entries.length <= 1 ? <View style={styles.centered}>
          <Text style={[styles.emptyTitle, {
        color: theme.text,
        fontFamily: displayFont,
        fontWeight: 'normal'
      }]}>No friends yet</Text>
          <Text style={[styles.emptyHint, {
        color: theme.textSecondary
      }]}>Add friends to start comparing lifetime results.</Text>
          <TouchableOpacity style={[styles.ctaBtn, {
        backgroundColor: theme.accent
      }]} onPress={() => navigation.navigate('Friends')}>
            <Text style={[styles.ctaBtnText, {
          color: theme.accentText,
          fontFamily: displayFont,
          fontWeight: 'normal'
        }]}>Add Friends</Text>
          </TouchableOpacity>
        </View> : <FlatList contentContainerStyle={styles.list} ListHeaderComponent={<PageHeading title="Friends leaderboard" detail="Lifetime net across all recorded games. This includes games played separately, not just games together." />} data={entries} keyExtractor={e => e.uid} renderItem={({
      item,
      index
    }) => <View style={[styles.row, {
      backgroundColor: item.isMe ? theme.accentSoft : theme.surfaceAlt
    }]}>
              <Text style={[styles.rank, {
        color: theme.textSecondary,
        fontFamily: monoFont
      }]}>{index + 1}</Text>
              <Avatar name={item.displayName} photoURL={item.photoURL} size={40} />
              <Text style={[styles.name, {
        color: theme.text,
        fontFamily: displayFont,
        fontWeight: 'normal'
      }]} numberOfLines={1}>
                {item.displayName}{item.isMe ? ' (you)' : ''}
              </Text>
              <Text style={[styles.net, {
        color: item.totalNet >= 0 ? theme.green : theme.red,
        fontFamily: monoFont
      }]}>
                {item.totalNet >= 0 ? '+' : ''}{item.totalNet}
              </Text>
            </View>} />}
    </View>;
}
const styles = StyleSheet.create({
  container: {
    flex: 1
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8
  },
  emptyHint: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24
  },
  ctaBtn: {
    paddingVertical: 13,
    paddingHorizontal: 28,
    borderRadius: 8
  },
  ctaBtnText: {
    fontSize: 15,
    fontWeight: '600'
  },
  list: {
    padding: 20
  },
  row: {
    minHeight: 80,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    padding: 16,
    marginBottom: 8
  },
  rank: {
    fontSize: 14,
    fontWeight: '700',
    width: 20
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18
  },
  avatarPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarInitial: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700'
  },
  name: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600'
  },
  net: {
    fontSize: 16,
    fontWeight: '800'
  }
});
