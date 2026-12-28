import React from 'react';
import { View, Text, Image, StyleSheet, Pressable } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import { avatarColorFor } from '../lib/avatarColor';

function Seat({ player, isDealer, isSB, isBB, isTurn, isMe, isChipLeader, toCall, onGuestPress, inHand, compact }) {
  const { theme } = useTheme();
  const controls = onGuestPress && player.id.startsWith('guest_');
  const out = !player.isActive || (!inHand && player.stack <= 0);
  const status = out ? 'Out' : !inHand ? 'Ready' : player.isFolded ? 'Folded' : player.isAllIn ? 'All-in' : isTurn ? 'To act' : '';
  const badges = [isDealer && 'D', isSB && 'SB', isBB && 'BB'].filter(Boolean).join('·');
  return <Pressable disabled={!controls} onPress={() => onGuestPress(player.id)}
    accessibilityRole={controls ? 'button' : undefined}
    accessibilityLabel={`${player.displayName}${isMe ? ', you' : ''}, stack ${player.stack} chips, bet ${player.currentStreetBet}, ${status}, ${badges}${isChipLeader ? ', chip leader' : ''}${toCall > 0 ? `, ${Math.min(toCall, player.stack)} to call` : ''}${controls ? ', player controls' : ''}`}
    style={({ pressed }) => [styles.seat, isTurn && { backgroundColor: theme.turnSurface }, pressed && { opacity: 0.75 }]}>
    <View>
      <View style={[styles.avatar, compact && styles.smallAvatar, {
        borderWidth: isTurn ? 4 : 2, borderColor: isTurn ? theme.tableAccent : theme.railLight,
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
      {!!controls && <Text style={[styles.menu, { color: theme.textSecondary }]}>•••</Text>}
    </View>
    <Text numberOfLines={1} style={[styles.name, compact && styles.smallName, { color: theme.text }]}>{player.displayName}</Text>
    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}
      style={[styles.stack, compact && styles.smallStack, { color: out || player.isFolded ? theme.textSecondary : theme.text }]}>
      {player.stack}
    </Text>
    {!!status && <Text numberOfLines={1} style={[styles.status, { color: player.isAllIn ? theme.red : theme.textSecondary },
      isTurn && { backgroundColor: theme.tableAccent, color: theme.tableAccentText, fontWeight: '800' }]}>{status}</Text>}
  </Pressable>;
}

export default React.memo(Seat);

const styles = StyleSheet.create({
  seat: { width: '100%', minHeight: 90, alignItems: 'center', borderRadius: 16 },
  avatar: { width: 42, height: 42, borderRadius: 21, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  smallAvatar: { width: 34, height: 34 },
  photo: { width: '100%', height: '100%' },
  badge: { position: 'absolute', right: -17, bottom: 0, borderRadius: 8, borderWidth: 1,
    paddingHorizontal: 3, fontFamily: monoFont, fontWeight: '700', fontSize: 12, overflow: 'hidden' },
  you: { position: 'absolute', left: -19, top: 0, borderRadius: 8, overflow: 'hidden', fontWeight: '700', fontSize: 12, paddingHorizontal: 3 },
  menu: { position: 'absolute', right: -18, top: 0, fontSize: 11 },
  name: { fontFamily: displayFont, fontSize: 16, lineHeight: 20, maxWidth: '100%' },
  smallName: { fontSize: 14, lineHeight: 18 },
  stack: { fontFamily: monoFont, fontSize: 22, lineHeight: 25, fontWeight: '700', maxWidth: '100%' },
  smallStack: { fontSize: 19, lineHeight: 23 },
  status: { fontSize: 12, lineHeight: 17, borderRadius: 9, paddingHorizontal: 9, overflow: 'hidden' },
});
