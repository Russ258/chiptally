import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useMySessions } from '../hooks/useMySessions';
import { PhonePage, PageHeading, Avatar, Metric, Notice, Segments } from '../components/PhoneUI';
import ProgressChart from '../components/ProgressChart';
import { buildProgress } from '../lib/progress';
import Button from '../components/Button';
import { sessionTime, formatSessionNet, fetchSharedSessions } from '../lib/sessions';
import { displayFont } from '../theme/fonts';

// Compares final results only in saved completed games where both friends participated.
export default function FriendProfileScreen({
  route,
  navigation
}) {
  const {
    friendUid,
    name,
    photoURL
  } = route.params;
  const {
      user
    } = useAuth(),
    {
      theme
    } = useTheme();
  const {
    sessions,
    loading: sessionLoading,
    error: sessionError,
    retry
  } = useMySessions(user.uid);
  const [shared, setShared] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(null),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (sessionLoading || sessionError) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchSharedSessions(friendUid, sessions).then(rows => {
      if (active) setShared(rows.filter(Boolean));
    }).catch(e => {
      if (active) setError(e);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [sessions, sessionLoading, sessionError, friendUid, attempt]);
  const [period,setPeriod]=useState('all'),[chartPerson,setChartPerson]=useState('me');
  const progress=buildProgress(shared,period),visible=progress.rows;
  const friendProgress=buildProgress(shared.map(session=>({...session,net:session.friendNet})),period);
  return <PhonePage><View style={{
      alignItems: 'center',
      marginBottom: 24,
      gap: 14
    }}><Avatar name={name} photoURL={photoURL} size={72} /><Text style={{
        color: theme.text,
        fontFamily: displayFont,
        fontSize: 28
      }}>{name}</Text></View><PageHeading title="Nights played together" detail="Your net results in saved completed games you both joined. These amounts are not money won directly from each other." />
    <Segments options={[["all","All time"],["year","This year"],["month","This month"]]} value={period} onChange={setPeriod} />
    {(sessionError || error) && <><Notice error message="Shared history could not load." /><Button label="Try again" onPress={() => {
        retry();
        setAttempt(n => n + 1);
      }} /></>}
    {(sessionLoading || loading) && <Notice message="Finding your shared sessions…" />}
    {!sessionLoading && !loading && !error && !sessionError && <><View style={{
        padding: 20,
        borderRadius: 16,
        backgroundColor: theme.surface,
        gap: 20,
        marginBottom: 24
      }}><Metric label="Shared completed sessions" value={visible.length} /><View style={{
          flexDirection: 'row',
          gap: 16
        }}><Metric label="Your net" value={formatSessionNet(visible.reduce((n, s) => n + s.net, 0))} /><Metric label={`${name}'s net`} value={formatSessionNet(visible.reduce((n, s) => n + s.friendNet, 0))} /></View></View>{visible.length ? <><Segments options={[["me","Your trend"],["friend",`${name}’s trend`]]} value={chartPerson} onChange={setChartPerson} /><ProgressChart points={chartPerson==='me'?progress.points:friendProgress.points} />{visible.map(s => <View key={s.gameCode} style={{
        backgroundColor: theme.surface,
        borderRadius: 16,
        padding: 18,
        marginBottom: 12,
        gap: 14
      }}><Text style={{
          color: theme.text,
          fontFamily: displayFont,
          fontSize: 19
        }}>{sessionTime(s) ? new Date(sessionTime(s)).toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric'
          }) : 'Saved session'}</Text><View style={{
          flexDirection: 'row',
          gap: 18
        }}><Metric label="You" value={formatSessionNet(s.net)} color={s.net < 0 ? theme.red : theme.green} /><Metric label={name} value={formatSessionNet(s.friendNet)} color={s.friendNet < 0 ? theme.red : theme.green} /></View><Button variant="secondary" label={`View table ${s.gameCode}`} onPress={() => navigation.navigate('Settlement', {
          gameCode: s.gameCode
        })} /></View>)}</> : <Notice message="No saved completed sessions together in this period yet. Finish a game together to start this history." />}</>}
    <Notice message="This view includes sessions saved to your current identity. Older sessions appear after you reopen them by game code." />
  </PhonePage>;
}
