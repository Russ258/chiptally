import React,{useState} from 'react';
import { View,Text } from 'react-native';
import Svg,{Polyline,Line,Circle} from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';
import { progressGeometry } from '../lib/progress';
import { monoFont } from '../theme/fonts';

// Draws an accessible cumulative chip-result chart that fits the phone's available width.
export default function ProgressChart({points}) {
  const {theme}=useTheme(),[width,setWidth]=useState(320),height=164;
  const chart=progressGeometry(points,width,height),net=points[points.length-1]?.net || 0;
  return <View onLayout={event=>setWidth(Math.max(120,event.nativeEvent.layout.width))} accessible accessibilityLabel={`Cumulative result across ${Math.max(0,points.length-1)} ${points.length===2?'session':'sessions'}: ${net} chip units. Each point is one completed session.`}>
    <Svg width={width} height={height}><Line x1={12} x2={width-12} y1={chart.zeroY} y2={chart.zeroY} stroke={theme.textSecondary} strokeDasharray="4 5" strokeOpacity={.4} /><Polyline points={chart.points.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke={theme.accent} strokeWidth={2.5} />{chart.points.length<=40 && chart.points.map((p,i)=><Circle key={i} cx={p.x} cy={p.y} r={3} fill={theme.accent} />)}</Svg>
    <View style={{flexDirection:'row',justifyContent:'space-between'}}><Text style={{color:theme.textSecondary,fontSize:12}}>First session</Text><Text style={{color:theme.textSecondary,fontFamily:monoFont,fontSize:12}}>0 = break-even</Text><Text style={{color:theme.textSecondary,fontSize:12}}>Latest</Text></View>
  </View>;
}
