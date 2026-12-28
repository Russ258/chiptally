import { buildTableLayout } from './tableLayout';

// Reports whether two layout rectangles overlap so crowding regressions fail at phone dimensions.
function overlaps(a,b) {
  return a.left<b.left+b.width && a.left+a.width>b.left && a.top<b.top+b.height && a.top+a.height>b.top;
}

describe('landscape table seats', () => {
  test.each([[620,248],[667,260],[844,260],[932,280],[1366,600]])('keeps every configured seat visible and distinct at %sx%s', (width,height) => {
    for(let count=2;count<=9;count++) {
      const {positions,seatWidth,seatHeight}=buildTableLayout(count,width,height);
      expect(positions).toHaveLength(count);
      const boxes=positions.map(p=>({...p,width:seatWidth,height:seatHeight}));
      for(let i=0;i<count;i++) {
        expect(boxes[i].left).toBeGreaterThanOrEqual(0);
        expect(boxes[i].top).toBeGreaterThanOrEqual(0);
        expect(boxes[i].left+seatWidth).toBeLessThanOrEqual(width);
        expect(boxes[i].top+seatHeight).toBeLessThanOrEqual(height);
        expect(seatWidth).toBeGreaterThanOrEqual(44);
        for(let j=i+1;j<count;j++) expect(overlaps(boxes[i],boxes[j])).toBe(false);
        const bet={left:positions[i].betLeft,top:positions[i].betTop,width:44,height:22};
        for (const other of positions.slice(i + 1)) {
          expect(overlaps(bet, { left: other.betLeft, top: other.betTop, width: 44, height: 22 })).toBe(false);
        }
        for(const box of boxes) expect(overlaps(bet,box)).toBe(false);
        expect(overlaps(bet,{left:width/2-72,top:height/2-35,width:144,height:70})).toBe(false);
      }
    }
  });
});
