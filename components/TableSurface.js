import React, { useId } from 'react';
import Svg, { Defs, LinearGradient, RadialGradient, Stop, Pattern, Circle, Rect } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';

function TableSurface() {
  const { theme } = useTheme();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return <Svg width="100%" height="100%" viewBox="0 0 1000 440" preserveAspectRatio="none">
    <Defs>
      <RadialGradient id={id + 'cloth'} cx="50%" cy="40%" r="64%">
        <Stop offset="0" stopColor={theme.feltLight} />
        <Stop offset="1" stopColor={theme.feltDark} />
      </RadialGradient>
      <LinearGradient id={id + 'edge'} x1="0" y1="0" x2="0" y2="1">
        <Stop offset="0" stopColor={theme.railLight} />
        <Stop offset="0.32" stopColor={theme.railDark} />
        <Stop offset="0.82" stopColor={theme.railDark} />
        <Stop offset="1" stopColor={theme.railLight} />
      </LinearGradient>
      <Pattern id={id + 'grain'} width="6" height="6" patternUnits="userSpaceOnUse">
        <Circle cx="2" cy="2" r="0.8" fill={theme.text} opacity="0.1" />
      </Pattern>
    </Defs>
    <Rect x="2" y="2" width="996" height="436" rx="218" fill={`url(#${id}edge)`} stroke={theme.feltSeam} strokeWidth="2" />
    <Rect x="13" y="16" width="974" height="408" rx="204" fill={`url(#${id}cloth)`} stroke={theme.accentEdge} strokeWidth="2" />
    <Rect x="14" y="17" width="972" height="406" rx="203" fill={`url(#${id}grain)`} />
    <Rect x="38" y="46" width="924" height="348" rx="174" fill="none" stroke={theme.feltSeam} strokeWidth="1.5" />
  </Svg>;
}

export default React.memo(TableSurface);
