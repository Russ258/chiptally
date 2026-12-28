// Seat zero in this drawing is always the viewer. Only presentation rotates, never dealer or action order.
export function buildTableLayout(total, width, height, viewer = 0) {
  const portrait = width < 560 || width < height;
  const compact = height < (portrait ? 480 : 320);
  const seatWidth = Math.min(portrait ? 116 : 126, width * (portrait ? 0.24 : 0.15));
  const seatHeight = compact ? 52 : 62;
  const positions = [];
  const mid = width / 2;
  const end = seatHeight / 2 + (compact ? 12 : 16);
  const betOffset = seatHeight / 2 + (compact ? 13 : 17);
  const sideCount = total === 2 ? 0 : total <= 4 ? 1 : total <= 7 ? 2 : 3;
  const northCount = total - 1 - sideCount * 2;

  function place(x, y, betX, betY) {
    positions.push({
      index: (viewer + positions.length) % total,
      left: x - seatWidth / 2, top: y - seatHeight / 2,
      betLeft: betX - 28, betTop: betY - 11,
    });
  }

  function side(right) {
    const edge = Math.max(seatWidth / 2 + 10, width * (portrait ? 0.15 : 0.13));
    const x = right ? width - edge : edge;
    const inset = portrait ? Math.min(18, mid - edge - 102) : seatWidth / 2 + 38;
    const spread = portrait ? 0.25 : sideCount === 3 ? 0.31 : 0.225;
    for (let i = 0; i < sideCount; i++) {
      const offset = (i - (sideCount - 1) / 2) * (right ? 1 : -1);
      const y = height * (0.5 + offset * spread * (sideCount === 2 ? 2 : 1));
      const verticalBet = sideCount === 2 && offset > 0 ? y - betOffset - 10 : y + betOffset;
      const betY = portrait ? verticalBet : height / 2 + (y - height / 2) * 0.72;
      place(x, y, x + (right ? -inset : inset), betY);
    }
  }

  // Leave room for the active pill above the bottom seat even when the big blind checks.
  const tight = height < 282;
  place(mid, height - end, tight ? mid + 65 : mid, height - end - betOffset - (tight ? 0 : 11));
  side(false);
  for (let i = 0; i < northCount; i++) {
    const x = mid + (i - (northCount - 1) / 2) * (seatWidth + 22);
    place(x, end, portrait ? mid + (x - mid) * 0.65 : x, end + betOffset);
  }
  side(true);
  return { positions, seatWidth, seatHeight, portrait, compact };
}
