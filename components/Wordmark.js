import React from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';

// Draw the lettering at both sizes from one outline, with a little extra space around the round caps.
const lettering = `
  M61 21 C42 2 8 13 8 44 C8 75 42 86 61 67
  M84 9 V77 M84 54 C84 25 125 22 125 51 V77
  M150 32 V77 M150 7 v0.5
  M175 32 V98 M175 54.5 a23 23 0 1 1 46 0 a23 23 0 1 1 -46 0
  M228 12 H278 M253 12 V77
  M324 32 V77 M324 54.5 a23 23 0 1 1 -46 0 a23 23 0 1 1 46 0
  M349 9 V77 M374 9 V77
  M397 32 L417 76 M441 32 L416 83 Q409 98 396 98
`;

export default function Wordmark({ width }) {
  const { theme } = useTheme();
  return <View accessible accessibilityRole="header" accessibilityLabel="ChipTally">
    <Svg width={width} height={width * 110 / 452} viewBox="-2 -2 452 110" accessible={false}>
      <Path d={lettering} fill="none" stroke={theme.text} strokeWidth={14.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  </View>;
}
