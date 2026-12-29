import React, { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';
import { useIsFocused } from '@react-navigation/native';
import { useReducedMotion } from '../hooks/useReducedMotion';

const still = require('../assets/spade.png');

// A single atlas of 36 Blender frames. Only the logo updates during the one-second spin.
export default function ChipLogo({ size = 160 }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  return <View style={{ width: '100%', alignItems: 'center', justifyContent: 'center', height: size * 1.4 }}>
    <View pointerEvents="none" style={{ position: 'absolute', width: size * 2.2, height: size * 2.2 }}>
      <Svg width="100%" height="100%" viewBox="0 0 360 360">
        <Defs>
          <RadialGradient id="aura">
            <Stop offset="0" stopColor={theme.spotlight} />
            <Stop offset="1" stopColor={theme.spotlight} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Circle cx="180" cy="180" r="180" fill="url(#aura)" />
        <Circle cx="180" cy="180" r="94" stroke={theme.accentEdge} opacity={0.52} strokeWidth={0.8} fill="none" />
        <Circle cx="180" cy="180" r="102" stroke={theme.accent} strokeWidth={5} strokeDasharray="1 7.01" opacity={0.4} fill="none" />
      </Svg>
    </View>
    <SpinningChip size={size} animate={focused && !reduced} />
  </View>;
}

function SpinningChip({ size, animate }) {
  const [ready, setReady] = useState(false);
  const [spin, setSpin] = useState(0);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!animate || !ready) return;
    let start, request;
    function tick(time) {
      start ??= time;
      const index = Math.floor((time - start) * 30 / 1000);
      setFrame(index < 36 ? index : 0);
      if (index < 36) request = requestAnimationFrame(tick);
    }
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [animate, ready, spin]);
  const active = animate && ready && frame > 0;
  return <Pressable disabled={!animate} onPress={() => setSpin(n => n + 1)}
    accessibilityRole={animate ? 'button' : 'image'} accessibilityLabel={animate ? 'Spin the chip' : 'ChipTally spade chip'}>
    <View style={{ width: size, height: size, overflow: 'hidden' }}>
      <Image source={still} fadeDuration={0} style={{ width: size, height: size, opacity: active ? 0 : 1 }} />
      {animate && <Image source={require('../assets/spin.png')} onLoad={() => setReady(true)}
        fadeDuration={0} style={{ position: 'absolute', width: size * 6, height: size * 6, opacity: active ? 1 : 0,
          left: -(frame % 6) * size, top: -Math.floor(frame / 6) * size }} />}
    </View>
  </Pressable>;
}
