import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text } from 'react-native';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';
import { useTheme } from '../contexts/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { monoFont } from '../theme/fonts';

const native = Platform.OS !== 'web';

// Keep markers mounted as the turn and dealer move. Reduced motion snaps into place.
function Marker({ x, y, children, style }) {
  const reduced = useReducedMotion();
  const point = useRef(new Animated.ValueXY({ x, y })).current;
  useEffect(() => {
    if (reduced) return point.setValue({ x, y });
    const motion = Animated.timing(point, {
      toValue: { x, y }, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: native,
    });
    motion.start();
    return () => motion.stop();
  }, [point, x, y, reduced]);
  return <Animated.View pointerEvents="none" style={[styles.overlay, style, { transform: point.getTranslateTransform() }]}>
    {children}
  </Animated.View>;
}

export function TurnLight({ x, y }) {
  const { theme } = useTheme();
  return <Marker x={x - 118} y={y - 118}>
    <Svg width={236} height={236}>
      <Defs><RadialGradient id="turnGlow">
        <Stop offset="0" stopColor={theme.glow} stopOpacity={0.29} />
        <Stop offset="1" stopColor={theme.glow} stopOpacity={0} />
      </RadialGradient></Defs>
      <Circle cx={118} cy={118} r={118} fill="url(#turnGlow)" />
    </Svg>
  </Marker>;
}

export function Dealer({ x, y }) {
  const { theme } = useTheme();
  return <Marker x={x - 12} y={y - 12}>
    <Text style={[styles.dealer, { backgroundColor: theme.text, color: theme.background }]}>D</Text>
  </Marker>;
}

export function ChipFlight({ type, from, to }) {
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const motion = Animated.timing(t, {
      toValue: 1, duration: type === 'award' || type === 'rebuy' ? 440 : 320, easing: Easing.inOut(Easing.quad), useNativeDriver: native,
    });
    motion.start();
    return () => motion.stop();
  }, [t, type]);
  const single = type === 'call' || type === 'sweep';
  const arc = type === 'raise' ? 26 : 9;
  const size = single ? 22 : 36;
  return <Animated.Image source={single ? require('../assets/spade.png') : require('../assets/chip-stack.png')}
    pointerEvents="none" fadeDuration={0} resizeMode="contain" style={[styles.overlay, {
      width: size, height: size, margin: -size / 2,
      opacity: t.interpolate({ inputRange: [0, 0.1, 0.8, 1], outputRange: [0, 1, 1, 0] }),
      transform: [
        { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [from.x, to.x] }) },
        { translateY: t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [from.y, (from.y + to.y) / 2 - arc, to.y] }) },
        { scale: t.interpolate({ inputRange: [0, 0.52, 1], outputRange: [0.65, 1.15, 0.9] }) },
      ],
    }]} />;
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0 },
  dealer: { width: 24, lineHeight: 24, borderRadius: 12, overflow: 'hidden', textAlign: 'center', fontFamily: monoFont, fontSize: 13 },
});
