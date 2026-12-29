import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable } from 'react-native';
import { useReducedMotion } from '../hooks/useReducedMotion';

const native = Platform.OS !== 'web';
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export function Touch({ children, style, ...props }) {
  const reduced = useReducedMotion();
  const [pressed, setPressed] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;
  const press = down => {
    if (reduced) return setPressed(down);
    Animated.timing(scale, {
      toValue: down ? 0.96 : 1, duration: down ? 75 : 135, useNativeDriver: native,
    }).start();
  };
  return <AnimatedPressable {...props} onPressIn={() => press(true)} onPressOut={() => press(false)}
    style={[style, reduced ? pressed && { opacity: 0.75 } : { transform: [{ scale }] }]}>{children}</AnimatedPressable>;
}

// Animate only the element that changed. Display the actual ledger value from the first frame.
export function Arrival({ children, style, change, x = 0, y = 10, delay = 0 }) {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1, duration: 300, delay, easing: Easing.out(Easing.cubic), useNativeDriver: native,
    });
    animation.start();
    return () => animation.stop();
  }, [change, reduced, progress, delay]);
  const offset = distance => progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] });
  return <Animated.View style={[style, !reduced && {
    opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
    transform: [{ translateX: offset(x) }, { translateY: offset(y) }],
  }]}>{children}</Animated.View>;
}
