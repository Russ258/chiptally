import React, { useId } from 'react';
import Svg, { Defs, LinearGradient, RadialGradient, Stop, Ellipse, Rect, Pattern, Circle } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';

// Draws the Midnight room's layered felt and bevelled rail with native SVG and theme-aware colors.
export default function TableSurface({ oval = false }) {
  const { theme } = useTheme();
  const uniqueId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const feltId = `felt-${uniqueId}`;
  const grainId = `grain-${uniqueId}`;
  const railId = `rail-${uniqueId}`;
  return <Svg width="100%" height="100%" viewBox="0 0 1000 600" preserveAspectRatio="none">
    <Defs>
      <RadialGradient id={feltId} cx="48%" cy="38%" r="75%"><Stop offset="0" stopColor={theme.feltLight} /><Stop offset="1" stopColor={theme.feltDark} /></RadialGradient>
      <LinearGradient id={railId} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={theme.railLight} /><Stop offset="0.5" stopColor={theme.railDark} /><Stop offset="1" stopColor={theme.railLight} /></LinearGradient>
      <Pattern id={grainId} width="7" height="7" patternUnits="userSpaceOnUse"><Circle cx="1" cy="2" r="0.6" fill={theme.feltSeam} opacity="0.2" /><Circle cx="5" cy="6" r="0.5" fill={theme.text} opacity="0.06" /></Pattern>
    </Defs>
    {oval ? <><Ellipse cx="500" cy="300" rx="475" ry="275" fill={`url(#${railId})`} /><Ellipse cx="500" cy="300" rx="463" ry="263" fill={`url(#${feltId})`} stroke={theme.feltSeam} strokeWidth="2" /><Ellipse cx="500" cy="300" rx="463" ry="263" fill={`url(#${grainId})`} /></>
      : <Rect width="1000" height="600" rx="28" fill={`url(#${feltId})`} />}
  </Svg>;
}
