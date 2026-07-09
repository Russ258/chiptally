import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';

// Deterministically picks an avatar color for a player from the theme's palette, so each name gets a stable color identity.
function avatarColorFor(name, palette) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return palette[hash % palette.length];
}

const BADGE_LABELS = { dealer: 'D', sb: 'SB', bb: 'BB' };

// Renders one occupied seat: initials avatar, name, a large prominent current-street bet, and stack.
// The active turn is shown as a soft accent ring/tint rather than a solid fill, and folded players simply dim.
// `scale` grows or shrinks the whole card so a few players fill the table view as well as a full table does.
// `isChipLeader` shows a small crown badge on the avatar for whoever currently has the largest stack.
// `isLastAggressor` marks whoever set the current bet-to-match (raised or posted the blind everyone must call) —
// their bet amount is colored differently from a matched call, so it's clear at a glance where the bet came from.
export default function Seat({ player, isDealer, isSB, isBB, isTurn, isMe, isChipLeader, isLastAggressor, scale = 1 }) {
  const { theme } = useTheme();

  if (!player) return null;

  const isOut = !player.isActive;
  const hasBet = player.currentStreetBet > 0 && !isOut;
  const betColor = !hasBet ? theme.textSecondary : isLastAggressor ? theme.badgeBB : theme.accent;
  const initial = player.displayName.trim().charAt(0).toUpperCase() || '?';
  const avatarColor = avatarColorFor(player.displayName, theme.avatarPalette);

  const badges = [
    isDealer && { key: 'dealer', color: theme.badgeDealer },
    isSB && { key: 'sb', color: theme.badgeSB },
    isBB && { key: 'bb', color: theme.badgeBB },
  ].filter(Boolean);

  const ringSize = 60 * scale;
  const avatarSize = 48 * scale;

  return (
    <View style={[styles.seat, { width: 108 * scale, marginHorizontal: 8 * scale, opacity: player.isFolded ? 0.4 : 1 }]}>
      {badges.length > 0 && (
        <View style={styles.badgeRow}>
          {badges.map((b) => (
            <Text
              key={b.key}
              style={[styles.badge, { color: b.color, borderColor: b.color, fontSize: 9 * scale }]}
            >
              {BADGE_LABELS[b.key]}
            </Text>
          ))}
        </View>
      )}

      <View style={{ marginBottom: 6 * scale }}>
        <View
          style={[
            styles.avatarRing,
            { width: ringSize, height: ringSize, borderRadius: ringSize / 2 },
            isTurn && { borderColor: theme.accent, backgroundColor: theme.accentSoft },
          ]}
        >
          <View style={[styles.avatar, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2, backgroundColor: avatarColor }]}>
            <Text style={[styles.avatarText, { fontSize: 18 * scale }]}>{initial}</Text>
            {player.photoURL && (
              <Image
                source={{ uri: player.photoURL }}
                style={[styles.avatarPhoto, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }]}
              />
            )}
          </View>
        </View>
        {isChipLeader && (
          <Text style={[styles.crown, { fontSize: 16 * scale }]}>👑</Text>
        )}
      </View>

      <Text
        style={[styles.name, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal', fontSize: 13 * scale, maxWidth: 104 * scale }]}
        numberOfLines={1}
      >
        {player.displayName}{isMe ? ' (you)' : ''}
      </Text>

      {isOut ? (
        <Text style={[styles.outText, { color: theme.textSecondary, fontSize: 13 * scale }]}>out</Text>
      ) : (
        <>
          <Text
            style={[
              styles.betAmount,
              { color: betColor, fontFamily: monoFont, fontSize: 24 * scale },
            ]}
          >
            ${player.currentStreetBet}
          </Text>
          <Text style={[styles.stack, { color: theme.textSecondary, fontFamily: monoFont, fontSize: 11 * scale }]}>
            stack ${player.stack}
          </Text>
        </>
      )}

      {player.isAllIn && <Text style={[styles.allInTag, { color: theme.red, fontSize: 10 * scale }]}>ALL IN</Text>}
      {player.isFolded && <Text style={[styles.foldedTag, { color: theme.textSecondary, fontSize: 11 * scale }]}>Folded</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  seat: { alignItems: 'center' },
  badgeRow: { flexDirection: 'row', gap: 4, marginBottom: 4 },
  badge: { fontWeight: '700', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 3, borderWidth: 1 },
  avatarRing: { borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  crown: { position: 'absolute', top: -6, right: -4 },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontWeight: '700' },
  avatarPhoto: { position: 'absolute', top: 0, left: 0 },
  name: { fontWeight: '600', marginBottom: 2 },
  betAmount: { fontWeight: '700' },
  stack: { marginTop: 2 },
  outText: { marginTop: 4 },
  allInTag: { fontWeight: '700', marginTop: 2 },
  foldedTag: { marginTop: 2 },
});
