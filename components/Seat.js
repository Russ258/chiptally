import React from 'react';
import { View, Text, Image, StyleSheet, Pressable } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import { LinearGradient } from 'expo-linear-gradient';
import { Arrival } from './Motion';
import { avatarColorFor } from '../lib/avatarColor';

function Seat({ player, isDealer, isSB, isBB, isTurn, isMe, isChipLeader, toCall, onGuestPress, inHand, compact, grid }) {
  const { theme } = useTheme();
  const controls = onGuestPress && player.id.startsWith('guest_');
  const out = !player.isActive || (!inHand && player.stack <= 0);
  const status = out ? 'Out' : !inHand ? '' : player.isFolded ? 'Folded' : player.isAllIn ? 'All-in' : isTurn ? 'To act' : '';
  const badges = [isDealer && 'D', isSB && 'SB', isBB && 'BB'].filter(Boolean).join('·');
  return <Pressable disabled={!controls} onPress={() => onGuestPress(player.id)}
    accessibilityRole={controls ? 'button' : undefined}
    accessibilityLabel={`${player.displayName}${isMe ? ', you' : ''}, stack ${player.stack} chips, bet ${player.currentStreetBet}, ${status}, ${badges}${isChipLeader ? ', chip leader' : ''}${toCall > 0 ? `, ${Math.min(toCall, player.stack)} to call` : ''}${controls ? ', player controls' : ''}`}
    style={({ pressed }) => [styles.seat, grid && styles.grid, pressed && { opacity: 0.75 }]}>
    <LinearGradient pointerEvents="none" colors={isTurn ? theme.glint : theme.sheen}
      style={[styles.plate, {
        backgroundColor: isTurn ? theme.turnSurface : theme.surface,
        borderColor: isTurn ? theme.tableAccent : theme.border,
        bottom: grid ? 0 : status ? 4 : 9,
      }]} />
    <View>
      <View style={[styles.avatar, compact && styles.smallAvatar, {
        borderWidth: isTurn ? 4 : 1, borderColor: isTurn ? theme.tableAccent : theme.railLight,
        backgroundColor: avatarColorFor(player.displayName, theme.avatarPalette),
      }]}>
        {player.photoURL ? <Image source={{ uri: player.photoURL }} style={styles.photo} /> :
          <Text style={{ color: theme.tableAvatarText, fontFamily: displayFont, fontSize: compact ? 17 : 22 }}>
            {player.displayName.trim().charAt(0).toUpperCase() || '?'}
          </Text>}
      </View>
      {isMe && <Text style={[styles.you, { color: theme.tableAccent, backgroundColor: theme.surface }]}>You</Text>}
      {!!badges && <Text style={[styles.badge, {
        backgroundColor: theme.surfaceAlt, borderColor: theme.border,
        color: isBB ? theme.badgeBB : isSB ? theme.badgeSB : theme.text,
      }]}>{badges}</Text>}
    </View>
    <Text numberOfLines={1} style={[styles.name, compact && styles.smallName, { color: theme.text }]}>{player.displayName}</Text>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
      style={[styles.stack, compact && styles.smallStack, { color: out || player.isFolded ? theme.textSecondary : theme.text }]}>
      {player.stack}
    </Text>
    {!!status && <Arrival change={status} y={-5}><Text numberOfLines={1} style={[styles.status, { color: player.isAllIn ? theme.red : theme.textSecondary },
      isTurn && { backgroundColor: theme.tableAccent, color: theme.tableAccentText, fontWeight: '800' }]}>{status}</Text></Arrival>}
    {grid && !!player.currentStreetBet && <Arrival change={player.currentStreetBet} y={-4}>
      <Text style={[styles.bet, { color: theme.tableAccent }]}>Bet {player.currentStreetBet}</Text>
    </Arrival>}
  </Pressable>;
}

export default React.memo(Seat);

const styles = StyleSheet.create({
  seat: { width: '100%', minHeight: 90, alignItems: 'center' },
  grid: { minHeight: 112, paddingBottom: 6 },
  bet: { fontFamily: monoFont, fontSize: 12, marginTop: 3 },
  plate: { position: 'absolute', top: 16, bottom: 0, left: 2, right: 2, borderRadius: 18, borderWidth: 1 },
  avatar: { width: 42, height: 42, borderRadius: 21, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  smallAvatar: { width: 32, height: 32 },
  photo: { width: '100%', height: '100%' },
  badge: { position: 'absolute', right: -17, bottom: 0, borderRadius: 8, borderWidth: 1,
    paddingHorizontal: 3, fontFamily: monoFont, fontWeight: '700', fontSize: 12, overflow: 'hidden' },
  you: { position: 'absolute', left: -26, top: 4, borderRadius: 8, overflow: 'hidden', fontWeight: '700', fontSize: 11, paddingHorizontal: 3 },
  name: { fontFamily: displayFont, fontSize: 16, lineHeight: 20, maxWidth: '90%' },
  smallName: { fontSize: 14, lineHeight: 18 },
  stack: { fontFamily: monoFont, fontSize: 20, lineHeight: 24, fontWeight: '700', maxWidth: '100%' },
  smallStack: { fontSize: 18, lineHeight: 22 },
  status: { fontSize: 12, lineHeight: 18, borderRadius: 9, paddingHorizontal: 9, overflow: 'hidden' },
});
