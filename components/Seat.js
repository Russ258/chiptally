import React, { useEffect, useRef } from 'react';
import { Animated, Platform, View, Text, StyleSheet, Pressable } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../contexts/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { monoFont, displayFont } from '../theme/fonts';
import { Arrival } from './Motion';

function Seat({ player, isDealer, isSB, isBB, isTurn, isMe, isChipLeader, toCall, onGuestPress, inHand, compact, narrow, small, awarded }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const controls = onGuestPress && player.id.startsWith('guest_');
  const out = !player.isActive || (!inHand && player.stack <= 0);
  const folded = inHand && player.isFolded;
  const status = isTurn ? 'To act' : awarded ? 'Won' : out ? 'Out' : folded ? 'Folded' : inHand && player.isAllIn ? 'All-in' : '';
  const blind = isSB ? 'SB' : isBB ? 'BB' : '';
  const lit = isTurn || awarded;
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const target = folded ? 0.63 : 1;
    if (reduced) return opacity.setValue(target);
    const animation = Animated.timing(opacity, { toValue: target, duration: 190, useNativeDriver: Platform.OS !== 'web' });
    animation.start();
    return () => animation.stop();
  }, [folded, reduced, opacity]);

  return <Pressable disabled={!controls} onPress={() => onGuestPress(player.id)}
    accessibilityRole={controls ? 'button' : undefined}
    accessibilityLabel={`${player.displayName}${isMe ? ', you' : ''}, stack ${player.stack} chips, bet ${player.currentStreetBet}, ${status}, ${blind}${isDealer ? ', dealer' : ''}${isChipLeader ? ', chip leader' : ''}${toCall > 0 ? `, ${Math.min(toCall, player.stack)} to call` : ''}${controls ? ', player controls' : ''}`}
    style={({ pressed }) => [styles.seat, pressed && { opacity: 0.76 }]}>
    {lit && <View style={[styles.ring, { borderColor: theme.turnRing }]} />}
    <Animated.View style={{ flex: 1, opacity }}>
      <LinearGradient colors={lit ? theme.glint : theme.sheen} end={{ x: 0.76, y: 1 }}
        style={[styles.plate, {
          backgroundColor: lit ? theme.turnSurface : theme.seatGlass,
          borderColor: lit ? theme.tableAccent : theme.railLight,
        }]}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
          style={[styles.name, { color: theme.text, fontSize: small ? 14 : narrow ? 15 : 16 },
            !small && (blind || isDealer) && styles.clearOfBadges]}>
          {isMe ? 'You' : player.displayName}
        </Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}
          style={[styles.stack, { color: lit ? theme.tableAccent : theme.text, fontSize: compact ? 17 : 20 }]}>
          {player.stack.toLocaleString('en-US')}
        </Text>
      </LinearGradient>
    </Animated.View>
    {!!status && <Arrival change={status} y={-4} style={styles.status}>
      <Text style={[styles.pill, small && { paddingHorizontal: 5 }, {
        backgroundColor: lit ? theme.tableAccent : theme.surfaceAlt,
        color: lit ? theme.tableAccentText : player.isAllIn ? theme.red : theme.textSecondary,
      }]}>{status}</Text>
    </Arrival>}
    {!!blind && <Text style={[styles.blind, {
      color: theme.tableAccentText, backgroundColor: isSB ? theme.badgeSB : theme.badgeBB,
    }]}>{blind}</Text>}
  </Pressable>;
}

export default React.memo(Seat);

const styles = StyleSheet.create({
  seat: { flex: 1, minHeight: 44 },
  plate: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderWidth: 1, borderRadius: 16 },
  ring: { ...StyleSheet.absoluteFill, margin: -4, borderWidth: 4, borderRadius: 20 },
  name: { fontFamily: displayFont, lineHeight: 20, maxWidth: '100%' },
  clearOfBadges: { paddingHorizontal: 12 },
  stack: { fontFamily: monoFont, maxWidth: '100%', letterSpacing: -0.5 },
  status: { position: 'absolute', alignSelf: 'center', top: -12 },
  pill: { fontFamily: displayFont, fontSize: 12, lineHeight: 18, borderRadius: 10, paddingHorizontal: 8, overflow: 'hidden' },
  blind: { position: 'absolute', right: -10, top: -12, width: 24, lineHeight: 24, borderRadius: 12, overflow: 'hidden',
    textAlign: 'center', fontSize: 12, fontFamily: monoFont },
});
