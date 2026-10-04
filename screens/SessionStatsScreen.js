import React, { useEffect, useState, useMemo } from 'react';
import { View, Text, ScrollView } from 'react-native';
import { collection, getDocsFromServer, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';
import { useLiveGame } from '../hooks/useLiveGame';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { excludeUndoneActions, sortActionLog } from '../lib/handHistory';
import { computeSessionAwards, computeVpipPfr, computeShowdownWinRate, computeWinRatePostflop, computeHeadToHead } from '../lib/sessionStats';
import { PhonePage, PageHeading, Segments, Avatar, Notice } from '../components/PhoneUI';
import Button from '../components/Button';
import { displayFont, monoFont } from '../theme/fonts';

// Gives session statistics a dedicated portrait screen with honest samples and separate player and matchup views.
export default function SessionStatsScreen({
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
    game,
    players,
    error: gameError,
    retry
  } = useLiveGame(gameCode);
  const [actions, setActions] = useState([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(null),
    [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState('highlights'),
    [selected, setSelected] = useState(user.uid),
    [matchupPlayer, setMatchupPlayer] = useState(user.uid);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getDocsFromServer(query(collection(db, 'games', gameCode, 'actions'), orderBy('createdAt', 'asc'))).then(snap => {
      if (active) setActions(excludeUndoneActions(sortActionLog(snap.docs.map(d => ({
        id: d.id,
        ...d.data()
      })))));
    }).catch(e => {
      if (active) setError(e);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [gameCode, attempt]);
  const stats = useMemo(() => ({
    awards: computeSessionAwards(actions),
    vpip: computeVpipPfr(actions),
    showdown: computeShowdownWinRate(actions, players),
    flop: computeWinRatePostflop(actions, players),
    pairs: computeHeadToHead(actions, players)
  }), [actions, players]);
  const choices = [...players];
  [...stats.vpip, ...stats.showdown, ...stats.flop].forEach(p => {
    if (!choices.some(c => c.id === p.playerId)) choices.push({
      id: p.playerId,
      displayName: p.displayName
    });
  });
  const selectedId = choices.some(p => p.id === selected) ? selected : choices[0]?.id;
  const person = choices.find(p => p.id === selectedId);
  const v = stats.vpip.find(p => p.playerId === selectedId),
    s = stats.showdown.find(p => p.playerId === selectedId),
    f = stats.flop.find(p => p.playerId === selectedId);
  const awards = [['Biggest pot', stats.awards.biggestPot], ['Biggest all-in win', stats.awards.comeback], ['Most raises', stats.awards.mostAggressive], ['Most folds', stats.awards.mostFolds], ['Most rebuys', stats.awards.mostRebuys]].filter(([, a]) => a);
  return <PhonePage>
    <PageHeading eyebrow={`TABLE ${gameCode}`} title="The night in numbers" detail={`${game?.currentHandNumber || 0} ${(game?.currentHandNumber || 0) === 1 ? 'hand' : 'hands'} logged · ${game?.status === 'complete' ? 'Final session stats' : 'Stats so far'}`} />
    <Segments options={[["highlights", "Highlights"], ["players", "Players"], ["matchups", "Matchups"]]} value={tab} onChange={setTab} />
    {(error || gameError) && <><Notice error message="Stats could not load. Your results are still available." /><Button label="Try again" onPress={() => {
        retry();
        setAttempt(n => n + 1);
      }} /></>}
    {loading && <Notice message="Gathering the night’s highlights…" />}
    {!loading && !error && !gameError && <>
      {tab === 'highlights' && <>{awards.length ? awards.map(([label, a]) => <View key={label} style={{
          padding: 20,
          borderRadius: 16,
          backgroundColor: theme.surface,
          marginBottom: 12,
          gap: 8
        }}><Text style={{
            color: theme.textSecondary,
            fontSize: 13
          }}>{label}</Text><Text style={{
            color: theme.text,
            fontFamily: displayFont,
            fontSize: 23
          }}>{a.displayName || 'Player'}</Text><Text style={{
            color: theme.accent,
            fontFamily: monoFont,
            fontSize: 22
          }}>{a.amount != null ? a.amount : `${a.count} ${label === 'Most raises' ? a.count === 1 ? 'raise' : 'raises' : label === 'Most folds' ? a.count === 1 ? 'fold' : 'folds' : a.count === 1 ? 'rebuy' : 'rebuys'}`}</Text>{a.handNumber != null && <Button variant="secondary" label={`View hand ${a.handNumber}`} onPress={() => navigation.navigate('HandHistory', {
            gameCode,
            handNumber: a.handNumber
          })} />}</View>) : <Notice message="Highlights appear after the first recorded hand." />}<Notice message="Biggest all-in win means the largest pot won in a hand where a winner went all-in. It does not measure recovery from a low stack." /></>}
      {tab === 'players' && <><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{
          gap: 8,
          paddingBottom: 20
        }}>{choices.map(p => <Button key={p.id} variant={selectedId === p.id ? 'primary' : 'secondary'} label={p.displayName} onPress={() => setSelected(p.id)} />)}</ScrollView>{person && <View style={{
          flexDirection: 'row',
          gap: 12,
          alignItems: 'center',
          marginBottom: 24
        }}><Avatar name={person.displayName} photoURL={person.photoURL} size={48} /><Text style={{
            color: theme.text,
            fontFamily: displayFont,
            fontSize: 22,
            flex: 1
          }}>{person.displayName}</Text></View>}
        <StatBlock label="VPIP · voluntary participation" value={v ? `${Math.round(v.vpip * 100)}%` : '—'} detail={v ? `${v.hands} ${v.hands === 1 ? 'hand' : 'hands'} with a logged preflop decision` : 'No logged preflop decisions'} explanation="How often this player voluntarily called, raised, went all-in or straddled before the flop." />
        <StatBlock label="PFR · preflop raising" value={v ? `${Math.round(v.pfr * 100)}%` : '—'} detail={v ? `${v.hands} ${v.hands === 1 ? 'hand' : 'hands'} with a logged preflop decision` : 'No logged preflop decisions'} explanation="Uses the same decision sample as VPIP. Forced blinds alone do not count." />
        <StatBlock label="Showdown win rate" value={s ? `${Math.round(s.winRate * 100)}%` : '—'} detail={s ? `${s.handsWon} won / ${s.handsReached} reached showdown` : 'No showdowns recorded'} explanation="Hands won after reaching showdown. Fold-out wins are excluded." />
        <StatBlock label="Postflop win rate" value={f ? `${Math.round(f.winRate * 100)}%` : '—'} detail={f ? `${f.handsWon} won / ${f.handsSawFlop} saw the flop` : 'No flop hands recorded'} explanation="Includes showdown and fold-out wins in hands where this player saw the flop." />
        <Notice message="Small samples can swing sharply. One hand at 100% is one recorded decision, not a long-term trend." />
      </>}
      {tab === 'matchups' && <><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{
          gap: 8,
          paddingBottom: 12
        }}>{choices.map(p => <Button key={p.id} variant={matchupPlayer === p.id ? 'primary' : 'secondary'} label={p.id === user.uid ? 'Your matchups' : p.displayName} onPress={() => setMatchupPlayer(p.id)} />)}<Button variant={matchupPlayer === 'all' ? 'primary' : 'secondary'} label="All matchups" onPress={() => setMatchupPlayer('all')} /></ScrollView><Notice message="Showdown records count wins for each contested pot layer. These are not amounts won from another player; side pots can create multiple results in one hand." />{stats.pairs.filter(p => matchupPlayer === 'all' || p.playerA === matchupPlayer || p.playerB === matchupPlayer).length ? stats.pairs.filter(p => matchupPlayer === 'all' || p.playerA === matchupPlayer || p.playerB === matchupPlayer).map(p => <View key={`${p.playerA}:${p.playerB}`} style={{
          padding: 18,
          borderRadius: 16,
          backgroundColor: theme.surface,
          marginBottom: 12,
          gap: 12
        }}><Text style={{
            color: theme.text,
            fontFamily: displayFont,
            fontSize: 18
          }}>{p.nameA} vs {p.nameB}</Text><Text style={{
            color: theme.accent,
            fontFamily: monoFont,
            fontSize: 28
          }}>{p.aWins} – {p.bWins}</Text><Text style={{
            color: theme.textSecondary
          }}>Contested pot-layer wins</Text></View>) : <Notice message="No contested showdown matchups yet. Wins when everyone folds do not count here." />}</>}
    </>}
  </PhonePage>;
}
// Shows a statistic with its sample and definition in a readable phone-sized block.
function StatBlock({
  label,
  value,
  detail,
  explanation
}) {
  const {
    theme
  } = useTheme();
  return <View style={{
    padding: 20,
    borderRadius: 16,
    backgroundColor: theme.surface,
    marginBottom: 12,
    gap: 10
  }}><Text style={{
      color: theme.textSecondary,
      fontSize: 13
    }}>{label}</Text><Text style={{
      color: theme.accent,
      fontFamily: monoFont,
      fontSize: 34
    }}>{value}</Text><Text style={{
      color: theme.text,
      fontSize: 14
    }}>{detail}</Text><Text style={{
      color: theme.textSecondary,
      fontSize: 13,
      lineHeight: 20
    }}>{explanation}</Text></View>;
}
