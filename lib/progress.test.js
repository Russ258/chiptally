import { buildProgress,progressGeometry } from './progress';
jest.mock('./sessions',()=>({sessionTime:session=>session.time || 0}));
// Creates a dated chip result without any Firebase or device dependency.
function night(gameCode,net,time,status='complete') {return {gameCode,net,time,status,totalBuyIn:100};}
test('progress excludes open games and observers, orders real nights and includes the break-even origin',()=>{
  const result=buildProgress([night('BBBB',-10,20),night('AAAA',25,10),night('CCCC',500,30,'active'),{...night('DDDD',0,40),totalBuyIn:0}]);
  expect(result.count).toBe(2);expect(result.net).toBe(15);expect(result.wins).toBe(1);expect(result.average).toBe(7.5);
  expect(result.points.map(point=>point.net)).toEqual([0,25,15]);
});
test('monthly and yearly filters use actual session dates rather than revisits',()=>{
  const now=new Date(2026,9,3),rows=[night('AAAA',10,new Date(2026,8,30).getTime()),night('BBBB',-20,new Date(2026,9,1).getTime()),night('CCCC',5,new Date(2025,9,1).getTime())];
  expect(buildProgress(rows,'month',now).net).toBe(-20);expect(buildProgress(rows,'year',now).net).toBe(-10);
  expect(buildProgress(rows,'all',now).months.map(month=>month.net)).toEqual([-20,10,5]);
});
test('all losing sessions keep zero visible and empty or flat charts never produce invalid geometry',()=>{
  for(const values of [[0,-10,-20],[0,0,0],[0]]){
    const chart=progressGeometry(values.map(net=>({net})),280,160);
    expect(chart.zeroY).toBeGreaterThanOrEqual(12);expect(chart.zeroY).toBeLessThanOrEqual(148);
    for(const point of chart.points){expect(Number.isFinite(point.x)).toBe(true);expect(Number.isFinite(point.y)).toBe(true);}
  }
});
