import { sessionTime } from './sessions';

// Builds honest session and month summaries in chip units, excluding unfinished games and invalid results.
export function buildProgress(sessions,period='all',now=new Date()) {
  const monthStart=new Date(now.getFullYear(),now.getMonth(),1).getTime();
  const yearStart=new Date(now.getFullYear(),0,1).getTime();
  const cutoff=period==='month'?monthStart:period==='year'?yearStart:0;
  const rows=sessions.filter(s=>s.status==='complete' && s.totalBuyIn>0 && Number.isSafeInteger(s.net) && (!cutoff || sessionTime(s)>=cutoff)).sort((a,b)=>sessionTime(a)-sessionTime(b) || a.gameCode.localeCompare(b.gameCode));
  let net=0;const points=[{net:0,label:'Start'}],months=new Map();
  for (const row of rows) {
    net+=row.net;points.push({net,label:row.gameCode,session:row});
    const date=sessionTime(row)?new Date(sessionTime(row)):null;
    const key=date?`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`:'Undated';
    const value=months.get(key) || {key,label:date?date.toLocaleDateString(undefined,{month:'long',year:'numeric'}):'Undated sessions',net:0,count:0};
    value.net+=row.net;value.count++;months.set(key,value);
  }
  return {rows,points,net,count:rows.length,wins:rows.filter(row=>row.net>0).length,average:rows.length?net/rows.length:0,best:rows.length?Math.max(...rows.map(row=>row.net)):null,months:[...months.values()].reverse()};
}

// Maps cumulative chip totals into a phone-sized plot with a visible zero baseline.
export function progressGeometry(points,width=320,height=160) {
  const values=points.map(p=>p.net),min=Math.min(0,...values),max=Math.max(0,...values),span=max-min || 1;
  // Places a chip total on the chart while keeping zero inside the visible range.
  const y=value=>height-12-(value-min)/span*(height-24);
  return {zeroY:y(0),points:points.map((point,index)=>({...point,x:12+index/Math.max(1,points.length-1)*(width-24),y:y(point.net)}))};
}
