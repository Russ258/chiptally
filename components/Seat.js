import React from 'react';
import { View, Text, Image, StyleSheet, Pressable } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../contexts/ThemeContext';
import { monoFont, displayFont } from '../theme/fonts';
import { avatarColorFor } from '../lib/avatarColor';

const BADGE_LABELS = { dealer: 'D', sb: 'SB', bb: 'BB' };

// Renders one occupied seat as a horizontal name-plate card: avatar on one side, name/badges/bet/stack on the
// other. The active turn is shown with an amber underline accent and an "acting…"/"your turn" label rather than
// dimming or scaling anything else — the cheapest turn-indicator to render smoothly on a real device, since it's
// just a border-color/text change instead of per-frame opacity or blur work on every other seat.
// `scale` grows or shrinks the whole card so a few players fill the table view as well as a full table does.
// `isChipLeader` shows a small crown badge on the avatar for whoever currently has the largest stack.
// `isLastAggressor` marks whoever set the current bet-to-match (raised or posted the blind everyone must call) —
// their bet amount is colored differently from a matched call, so it's clear at a glance where the bet came from.
// `toCall` (when > 0) renders a small "to call $X" tag so anyone glancing at the table — not just the acting
// player — can see at a glance who still owes money this street, without doing the subtraction themselves.
// `onLongPress`, when supplied, makes the whole card long-press-able — used by the host to open a rebuy for a
// no-phone guest player who has no self-service Rebuy link of their own.
export default function Seat({
  player, isDealer, isSB, isBB, isTurn, isMe, isChipLeader, isLastAggressor, scale = 1, toCall = 0, onLongPress,
}) {
  const { theme } = useTheme();

  if (!player) return null;

  const isOut = !player.isActive;
  const hasBet = player.currentStreetBet > 0 && !isOut;
  const betColor = !hasBet ? theme.textSecondary : isLastAggressor ? theme.badgeBB : theme.accent;
  const initial = player.displayName.trim().charAt(0).toUpperCase() || '?';
  const avatarColor = avatarColorFor(player.displayName, theme.avatarPalette);
  const showToCall = !isOut && !player.isFolded && !player.isAllIn && toCall > 0;

  const badges = [
    isDealer && { key: 'dealer', color: theme.badgeDealer },
    isSB && { key: 'sb', color: theme.badgeSB },
    isBB && { key: 'bb', color: theme.badgeBB },
  ].filter(Boolean);

  const avatarSize = 34 * scale;

  const card = (
    <View
      style={[
        styles.plate,
        {
          backgroundColor: theme.surface,
          borderColor: isTurn ? theme.badgeBB : theme.border,
          borderBottomColor: isTurn ? theme.badgeBB : theme.border,
          borderBottomWidth: isTurn ? 3 * scale : 1,
          paddingHorizontal: 8 * scale,
          paddingVertical: 6 * scale,
          opacity: player.isFolded ? 0.5 : 1,
          shadowColor: theme.shadow,
        },
      ]}
    >
      <View style={{ marginRight: 7 * scale }}>
        <View style={[styles.avatar, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2, backgroundColor: avatarColor }]}>
          <Text style={[styles.avatarText, { fontSize: 13 * scale }]}>{initial}</Text>
          {player.photoURL && (
            <Image
              source={{ uri: player.photoURL }}
              style={[styles.avatarPhoto, { width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }]}
            />
          )}
        </View>
        {isChipLeader && (
          <Text style={[styles.leadBadge, { color: theme.badgeBB, borderColor: theme.badgeBB, backgroundColor: theme.surface, fontSize: 7 * scale }]}>LEAD</Text>
        )}
      </View>

      <View style={{ maxWidth: 108 * scale }}>
        <View style={styles.nameRow}>
          <Text
            style={[styles.name, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal', fontSize: 13 * scale }]}
            numberOfLines={1}
          >
            {player.displayName}{isMe ? ' (you)' : ''}
          </Text>
          {badges.map((b) => (
            <Text key={b.key} style={[styles.badge, { color: b.color, fontSize: 8 * scale }]}>
              {BADGE_LABELS[b.key]}
            </Text>
          ))}
        </View>

        {isOut ? (
          <Text style={[styles.outText, { color: theme.textSecondary, fontSize: 11 * scale }]}>out</Text>
        ) : (
          <>
            <Text style={[styles.betAmount, { color: betColor, fontFamily: monoFont, fontSize: 12 * scale }]}>
              ${player.currentStreetBet}
            </Text>
            <Text style={[styles.stack, { color: theme.textSecondary, fontFamily: monoFont, fontSize: 9 * scale }]}>
              stack ${player.stack}
            </Text>
          </>
        )}
        {showToCall && (
          // A short stack can't be asked for more than they have. The tag used to print the full amount owed
          // ("to call $52") right while the action bar offered "Call $18", which reads like the app disagreeing
          // with itself over a real number. Show what they'd actually put in, and say it's their whole stack.
          <Text style={[styles.toCallTag, { color: theme.textSecondary, fontFamily: monoFont, fontSize: 9 * scale }]}>
            {toCall >= player.stack ? `to call $${player.stack} (all-in)` : `to call $${toCall}`}
          </Text>
        )}
        {isTurn && (
          <Text style={[styles.actingLabel, { color: theme.badgeBB, fontSize: 9 * scale }]}>
            {isMe ? 'your turn' : 'acting…'}
          </Text>
        )}

        {player.isAllIn && <Text style={[styles.allInTag, { color: theme.red, fontSize: 9 * scale }]}>ALL IN</Text>}
        {player.isFolded && <Text style={[styles.foldedTag, { color: theme.textSecondary, fontSize: 9 * scale }]}>Folded</Text>}
      </View>
    </View>
  );

  if (!onLongPress) return card;

  return (
    <Pressable
      onLongPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        onLongPress();
      }}
      delayLongPress={450}
    >
      {card}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  plate: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 10, borderWidth: 1,
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 1, shadowRadius: 4, elevation: 2,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  badge: { fontWeight: '700' },
  // Anchored under the avatar rather than off its top-right corner, where it sat on top of the first characters
  // of the player's name — the two are the same size and the badge won every time, so the chip leader was the
  // one player whose name you couldn't read.
  leadBadge: {
    marginTop: 3, alignSelf: 'center', fontWeight: '700', borderWidth: 1, borderRadius: 3,
    paddingHorizontal: 3, paddingVertical: 1, overflow: 'hidden',
  },
  avatar: { alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#FFFFFF', fontWeight: '700' },
  avatarPhoto: { position: 'absolute', top: 0, left: 0 },
  name: { fontWeight: '600', flexShrink: 1 },
  actingLabel: { fontWeight: '700', marginTop: 1 },
  betAmount: { fontWeight: '700', marginTop: 1 },
  stack: { marginTop: 1 },
  toCallTag: { marginTop: 1 },
  outText: { marginTop: 1 },
  allInTag: { fontWeight: '700', marginTop: 1 },
  foldedTag: { marginTop: 1 },
});
