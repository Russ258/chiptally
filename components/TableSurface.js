import React, { useId } from 'react';
import Svg, { Defs, LinearGradient, RadialGradient, Stop, Pattern, Path, Rect } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';

// Draw at actual dimensions to keep the inlay and weave consistent when the rail turns upright.
function TableSurface({ width, height }) {
  const { theme } = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const rim = Math.min(width, height) < 250 ? 9 : 13;
  const ring = inset => ({
    x: inset, y: inset, width: width - 2 * inset, height: height - 2 * inset,
    rx: Math.min(width, height) / 2 - inset,
  });
  return <Svg width={width} height={height}>
    <Defs>
      <RadialGradient id={id + 'cloth'} cx="50%" cy="45%" r="65%">
        <Stop offset="0" stopColor={theme.feltLight} />
        <Stop offset="1" stopColor={theme.feltDark} />
      </RadialGradient>
      <LinearGradient id={id + 'edge'} x1="0" y1="0" x2="0.1" y2="1">
        <Stop offset="0" stopColor={theme.railLight} />
        <Stop offset="0.25" stopColor={theme.railDark} />
        <Stop offset="0.78" stopColor={theme.railDark} />
        <Stop offset="1" stopColor={theme.railLight} />
      </LinearGradient>
      <Pattern id={id + 'weave'} width="4" height="4" patternUnits="userSpaceOnUse">
        <Path d="M0 1L1 0M1 4L4 1M0 3L1 4M1 0L4 3" stroke={theme.text} opacity={0.045} strokeWidth={0.6} />
      </Pattern>
    </Defs>
    <Rect {...ring(1)} fill={`url(#${id}edge)`} stroke={theme.feltSeam} />
    <Rect {...ring(rim - 4)} fill={theme.background} stroke={theme.feltSeam} />
    <Rect {...ring(rim)} fill={`url(#${id}cloth)`} stroke={theme.accentEdge} />
    <Rect {...ring(rim + 1)} fill={`url(#${id}weave)`} />
    <Rect {...ring(rim + 14)} fill="none" stroke={theme.feltSeam} />
  </Svg>;
}

export default React.memo(TableSurface);
