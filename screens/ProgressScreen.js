import React,{useState} from 'react';
import { View,Text } from 'react-native';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { useMySessions } from '../hooks/useMySessions';
import { buildProgress } from '../lib/progress';
import { formatSessionNet,sessionTime } from '../lib/sessions';
import { PhonePage,PageHeading,Segments,Metric,Notice } from '../components/PhoneUI';
import ProgressChart from '../components/ProgressChart';
import Button from '../components/Button';
import { displayFont } from '../theme/fonts';

// Shows cumulative results, monthly totals and individual nights using confirmed completed session balances.
export default function ProgressScreen({navigation,route}) {
  const {user}=useAuth(),{theme}=useTheme(),{sessions,loading,error,retry}=useMySessions(user.uid),[period,setPeriod]=useState('all');
  const source=route.params?.groupId?sessions.filter(s=>s.groupId===route.params.groupId):sessions;
  const data=buildProgress(source,period),card={backgroundColor:theme.surface,padding:20,borderRadius:18,gap:20,marginBottom:18};
  return <PhonePage><PageHeading title={route.params?.groupName?`${route.params.groupName} · your results`:'Your progress'} detail="Completed games, measured in chip units. Each point is one night, not a daily estimate." />
    <Segments value={period} onChange={setPeriod} options={[["all","All time"],["year","This year"],["month","This month"]]} />
    {loading?<Notice message="Loading your completed nights…" />:error?<><Notice error message="Your results could not load." /><Button label="Try again" onPress={retry} /></>:!data.count?<><Notice message="Finish a game to start your chart. No completed sessions in this period yet." /><Button label="Back to sessions" onPress={()=>navigation.navigate('Sessions')} /></>:<>
      <View style={card}><Metric label="Net result · chips" value={formatSessionNet(data.net)} color={data.net<0?theme.red:theme.green} /><ProgressChart points={data.points} /><View style={{flexDirection:'row',gap:16}}><Metric label="Nights played" value={data.count} /><Metric label="Winning nights" value={`${data.wins}/${data.count}`} /></View><View style={{flexDirection:'row',gap:16}}><Metric label="Average per night" value={`${data.average<0?'−':'+'}${Math.abs(data.average).toFixed(1)}`} /><Metric label="Best night" value={formatSessionNet(data.best)} /></View></View>
      <Text style={{color:theme.text,fontFamily:displayFont,fontSize:23,marginVertical:16}}>Month by month</Text>{data.months.map(month=><View key={month.key} style={card}><Text style={{color:theme.text,fontFamily:displayFont,fontSize:20}}>{month.label}</Text><Metric label={`${month.count} ${month.count===1?'night':'nights'} · chips`} value={formatSessionNet(month.net)} color={month.net<0?theme.red:theme.green} /></View>)}
      <Text style={{color:theme.text,fontFamily:displayFont,fontSize:23,marginVertical:16}}>Nights behind the numbers</Text>{[...data.rows].reverse().map(row=><View key={row.gameCode} style={card}><Metric label={sessionTime(row)?new Date(sessionTime(row)).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'Undated session'} value={formatSessionNet(row.net)} color={row.net<0?theme.red:theme.green} /><Button variant="secondary" label={`View table ${row.gameCode}`} onPress={()=>navigation.navigate('Settlement',{gameCode:row.gameCode})} /></View>)}
    </>}
    <Notice message="Includes games attached to your current identity. Chip values may differ between tables; these totals do not convert chips to cash." />
  </PhonePage>;
}
