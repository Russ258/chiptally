// Arranges fixed seats clockwise around a compact landscape table without shrinking their touch targets.
export function buildTableLayout(total, width, height) {
  const seatWidth = Math.min(112, Math.max(88, width * 0.14));
  const seatHeight = height < 300 ? 94 : 107;
  const topCount = Math.floor((total - 2) / 2);
  const bottomCount = total - 2 - topCount;
  const positions = [];
  // Places one rail row between the two end seats and keeps its betting markers toward the felt.
  function addRow(count, bottom) {
    for (let i = 0; i < count; i++) {
      const fraction = (i + 1) / (count + 1);
      const centerX = seatWidth + fraction * (width - seatWidth * 2);
      // Reserve the middle for the two-line pot and keep adjacent markers apart.
      const offset = centerX - width / 2;
      const outer = count >= 3 && (i === 0 || i === count - 1);
      const distance = Math.max(Math.abs(offset), outer ? 148 : 94);
      positions.push({left:centerX-seatWidth/2,top:bottom?height-seatHeight:0,
        betLeft:width/2+(offset < 0 ? -distance : distance)-22,
        betTop:bottom?height-seatHeight-23:seatHeight+3});
    }
  }
  addRow(topCount, false);
  positions.push({left:width-seatWidth,top:(height-seatHeight)/2,betLeft:width-seatWidth-48,betTop:height/2-12});
  const bottomStart = positions.length;
  addRow(bottomCount, true);
  positions.splice(bottomStart, bottomCount, ...positions.slice(bottomStart).reverse());
  positions.push({left:0,top:(height-seatHeight)/2,betLeft:seatWidth+4,betTop:height/2-12});
  return {positions,seatWidth,seatHeight};
}
