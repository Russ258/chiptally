import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useMySessions } from '../hooks/useMySessions';
import { sessionRoute, sessionTime, formatSessionNet } from '../lib/sessions';
import { displayFont, monoFont } from '../theme/fonts';
import { PhonePage, BottomNav } from '../components/PhoneUI';
import Button from '../components/Button';

// Lists active and completed sessions with final results and direct links to settlement and hand history.
export default function SessionsScreen({
  route,
  navigation
}) {
  const {
    user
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
  const [tab, setTab] = useState(route.params?.tab || 'complete');
  const visible = sessions.filter(session => tab === 'complete' ? session.status === 'complete' : session.status !== 'complete');
  const completed = sessions.filter(session => session.status === 'complete');
  return <PhonePage footer={<BottomNav navigation={navigation} active="Sessions" />}>
    <Text style={[styles.title, {
      color: theme.text,
      fontFamily: displayFont
    }]}>Your sessions</Text>
    <Text style={{
      color: theme.textSecondary,
      lineHeight: 22,
      marginBottom: 24
    }}>Return to a table, or revisit how the night finished.</Text>
    <View style={[styles.summary, {
      backgroundColor: theme.surface
    }]}>
      <View><Text style={{
          color: theme.textSecondary
        }}>Completed</Text><Text style={[styles.amount, {
          color: theme.text,
          fontFamily: monoFont
        }]}>{completed.length}</Text></View>
      <View><Text style={{
          color: theme.textSecondary
        }}>Net across saved sessions</Text><Text style={[styles.amount, {
          color: theme.text,
          fontFamily: monoFont
        }]}>{formatSessionNet(completed.reduce((total, s) => total + s.net, 0))}</Text></View>
    </View>
    <Button variant="secondary" label="See your progress" onPress={()=>navigation.navigate('Progress')} style={{marginBottom:20}} />
    <View style={styles.tabs}>{[['complete', 'Past sessions'], ['active', 'Open tables']].map(([value, label]) => <Pressable key={value} accessibilityRole="tab" accessibilityState={{
        selected: tab === value
      }} onPress={() => setTab(value)} style={[styles.tab, {
        backgroundColor: tab === value ? theme.accentSoft : theme.surface,
        borderColor: tab === value ? theme.accent : theme.border
      }]}><Text style={{
          color: tab === value ? theme.accent : theme.text,
          fontFamily: displayFont
        }}>{label}</Text></Pressable>)}</View>
    {loading && <ActivityIndicator color={theme.accent} style={{
      margin: 20
    }} />}
    {!!error && <View style={styles.empty}><Text accessibilityRole="alert" style={{
        color: theme.red
      }}>Sessions could not load. Check your connection and try again.</Text><Button label="Try again" onPress={retry} /></View>}
    {!loading && !error && !visible.length && <View style={styles.empty}><Text style={{
        color: theme.text,
        fontFamily: displayFont,
        fontSize: 22
      }}>{tab === 'complete' ? 'Your first night is still ahead' : 'No open tables'}</Text><Text style={{
        color: theme.textSecondary,
        lineHeight: 22
      }}>{tab === 'complete' ? 'Finished games you joined with this identity appear here. Older games appear once you reopen them by code.' : 'Create a game or join your friends to get started.'}</Text><Button label="Back to Home" onPress={() => navigation.navigate('Home')} /></View>}
    {!error && visible.map(session => <View key={session.gameCode} style={[styles.session, {
      backgroundColor: theme.surface,
      borderColor: theme.border
    }]}>
      <View style={styles.row}><Text style={{
          color: theme.text,
          fontFamily: displayFont,
          fontSize: 22
        }}>{sessionTime(session) ? new Date(sessionTime(session)).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric'
          }) : 'Saved session'}</Text><Text style={{
          color: session.status === 'complete' ? session.net < 0 ? theme.red : theme.green : theme.accent,
          fontFamily: monoFont,
          fontSize: 22
        }}>{session.status === 'complete' ? formatSessionNet(session.net) : session.onBreak ? 'On break' : session.status === 'lobby' ? 'Lobby' : 'Playing'}</Text></View>
      <Text style={{
        color: theme.textSecondary,
        marginVertical: 12
      }}>Table {session.gameCode} · {session.hands} {session.hands === 1 ? 'hand' : 'hands'} · {session.smallBlind}/{session.bigBlind}</Text>
      {session.status === 'complete' && <View style={styles.row}><Text style={{
          color: theme.textSecondary
        }}>Buy-in <Text style={{
            fontFamily: monoFont,
            color: theme.text
          }}>{session.totalBuyIn}</Text></Text><Text style={{
          color: theme.textSecondary
        }}>Final <Text style={{
            fontFamily: monoFont,
            color: theme.text
          }}>{session.finalStack}</Text></Text></View>}
      <View style={[styles.row, {
        marginTop: 16,
        gap: 10
      }]}><Button style={{
          flex: 1
        }} label={session.status === 'complete' ? 'View results' : 'Resume game'} onPress={() => navigation.navigate(sessionRoute(session), {
          gameCode: session.gameCode
        })} /><Button variant="secondary" label="Hands" onPress={() => navigation.navigate('HandHistory', {
          gameCode: session.gameCode
        })} /></View>
    </View>)}
    {user.isAnonymous && <View style={styles.empty}><Text style={{
        color: theme.textSecondary,
        lineHeight: 21
      }}>Keep these sessions across devices by creating an account with this guest profile.</Text><Button variant="secondary" label="Keep my history" onPress={() => navigation.navigate('Profile', {
        createAccount: true
      })} /></View>}
  </PhonePage>;
}
const styles = StyleSheet.create({
  content: {
    padding: 20,
    paddingBottom: 40
  },
  title: {
    fontSize: 32,
    marginBottom: 8
  },
  summary: {
    padding: 20,
    borderRadius: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 20,
    marginBottom: 20
  },
  amount: {
    fontSize: 24,
    marginTop: 8
  },
  tabs: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16
  },
  tab: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center'
  },
  session: {
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 14
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6
  },
  empty: {
    paddingVertical: 24,
    gap: 16
  }
});
