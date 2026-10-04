import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';

const EDGE_SECTION = 'M 82 16 Q 100 12 118 16 L 116 28 Q 100 33 84 28 Z';
const SPADE = 'M 100 57 C 89 74 69 87 69 104 C 69 122 89 131 99 112 C 98 127 95 133 86 138 L 114 138 C 105 133 102 127 101 112 C 111 131 131 122 131 104 C 131 87 111 74 100 57 Z';

// Draws the selected spade-chip emblem as a sharp, theme-aware vector at any screen size.
export default function ChipLogo({ size = 96 }) {
  const { theme } = useTheme();
  return <View accessible accessibilityRole="image" accessibilityLabel="ChipTally spade chip logo" style={{width:size,height:size}}>
    <Svg width={size} height={size} viewBox="0 0 200 200" accessible={false}>
      <Circle cx="100" cy="100" r="86" fill={theme.feltDark} stroke={theme.tableAccent} strokeWidth="4" />
      <Circle cx="100" cy="100" r="66" fill="none" stroke={theme.tableAccent} strokeWidth="3" />
      <G fill={theme.tableAccent}>
        <Path d={EDGE_SECTION} />
        <Path d={EDGE_SECTION} transform="rotate(90 100 100)" />
        <Path d={EDGE_SECTION} transform="rotate(180 100 100)" />
        <Path d={EDGE_SECTION} transform="rotate(270 100 100)" />
        <Path d={SPADE} />
      </G>
    </Svg>
  </View>;
}
