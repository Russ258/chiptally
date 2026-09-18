import React, { useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, ScrollView } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { getDefaultRemainderSeat, splitPot, computeSidePots } from '../lib/pokerLogic';
import { monoFont, displayFont } from '../theme/fonts';

const LAYER_LABELS = ['Main Pot', 'Side Pot 1', 'Side Pot 2', 'Side Pot 3', 'Side Pot 4'];

// Modal for the host to declare the pot winner(s) at showdown. Almost always there's just one pot layer (rendered
// exactly like a plain "who won?" picker); when someone went all-in for less than a full call this hand, the pot
// splits into a main pot plus one or more side pots, each with its own narrower eligible-winner list, and the host
// picks winners layer by layer before confirming all of them at once.
export default function AwardPotModal({ visible, pot, players, dealerSeatIndex, seatCount, onConfirm, onCancel }) {
  const { theme } = useTheme();
  const sidePots = computeSidePots(players);
  const [layerSelections, setLayerSelections] = useState([]);

  useEffect(() => {
    if (visible) {
      setLayerSelections(sidePots.map(() => ({ selectedIds: [], remainderSeat: null })));
    }
    // sidePots is derived fresh from `players` every render; only re-seed selections when the modal opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const toggleWinner = (layerIndex, playerId) => {
    setLayerSelections((prev) => prev.map((sel, i) => (i !== layerIndex
      ? sel
      : {
        selectedIds: sel.selectedIds.includes(playerId)
          ? sel.selectedIds.filter((x) => x !== playerId)
          : [...sel.selectedIds, playerId],
        remainderSeat: null,
      })));
  };

  const setRemainderSeat = (layerIndex, seatIndex) => {
    setLayerSelections((prev) => prev.map((sel, i) => (i === layerIndex ? { ...sel, remainderSeat: seatIndex } : sel)));
  };

  const allLayersHaveWinners = sidePots.length > 0
    && sidePots.every((_, i) => layerSelections[i]?.selectedIds.length > 0);

  const confirm = () => {
    if (!allLayersHaveWinners) return;
    const potAwards = sidePots.map((sidePot, i) => {
      const { selectedIds, remainderSeat } = layerSelections[i];
      const winnerSeatIndices = players.filter((p) => selectedIds.includes(p.id)).map((p) => p.seatIndex);
      const defaultRemainderSeat = getDefaultRemainderSeat(dealerSeatIndex, winnerSeatIndices, seatCount);
      return { winnerIds: selectedIds, remainderSeatOverride: remainderSeat ?? defaultRemainderSeat };
    });
    onConfirm(potAwards);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
    >
      <View style={styles.overlay}>
        <View style={[styles.modal, { backgroundColor: theme.surface }]}>
          <Text style={[styles.title, { color: theme.accent, fontFamily: displayFont, fontWeight: 'normal' }]}>
            Award Pot (<Text style={{ fontFamily: monoFont }}>${pot}</Text>)
          </Text>

          <ScrollView style={styles.scrollArea}>
            {sidePots.map((sidePot, layerIndex) => {
              const eligible = players.filter((p) => sidePot.eligibleSeatIndices.includes(p.seatIndex));
              const selection = layerSelections[layerIndex] || { selectedIds: [], remainderSeat: null };
              const winnerSeatIndices = eligible
                .filter((p) => selection.selectedIds.includes(p.id))
                .map((p) => p.seatIndex);
              const hasRemainder = winnerSeatIndices.length > 0 && sidePot.amount % winnerSeatIndices.length !== 0;
              const defaultRemainderSeat = hasRemainder
                ? getDefaultRemainderSeat(dealerSeatIndex, winnerSeatIndices, seatCount) : null;
              const payouts = winnerSeatIndices.length > 0
                ? splitPot(sidePot.amount, winnerSeatIndices, dealerSeatIndex, seatCount, selection.remainderSeat ?? defaultRemainderSeat)
                : {};

              return (
                <View key={layerIndex} style={sidePots.length > 1 && styles.layerBlock}>
                  {sidePots.length > 1 && (
                    <Text style={[styles.layerTitle, { color: theme.textSecondary }]}>
                      {LAYER_LABELS[layerIndex] || `Side Pot ${layerIndex}`} (<Text style={{ fontFamily: monoFont }}>${sidePot.amount}</Text>)
                    </Text>
                  )}
                  <Text style={[styles.subtitle, { color: theme.textSecondary, fontFamily: displayFont, fontWeight: 'normal' }]}>Who won?</Text>

                  {eligible.map((p) => {
                    const selected = selection.selectedIds.includes(p.id);
                    return (
                      <TouchableOpacity
                        key={p.id}
                        style={[
                          styles.playerRow,
                          { backgroundColor: theme.surfaceAlt, borderColor: selected ? theme.accent : 'transparent' },
                        ]}
                        onPress={() => toggleWinner(layerIndex, p.id)}
                      >
                        <Text style={[styles.playerName, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>{p.displayName}</Text>
                        {selected && (
                          <Text style={[styles.payout, { color: theme.accent, fontFamily: monoFont }]}>+${payouts[p.seatIndex] || 0}</Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}

                  {hasRemainder && (
                    <View style={[styles.remainderBox, { backgroundColor: theme.surfaceAlt }]}>
                      <Text style={[styles.remainderLabel, { color: theme.textSecondary }]}>Odd chip goes to:</Text>
                      <View style={styles.remainderChips}>
                        {eligible.filter((p) => selection.selectedIds.includes(p.id)).map((p) => {
                          const active = (selection.remainderSeat ?? defaultRemainderSeat) === p.seatIndex;
                          return (
                            <TouchableOpacity
                              key={p.id}
                              style={[
                                styles.remainderChip,
                                { backgroundColor: theme.border },
                                active && { borderColor: theme.accent, borderWidth: 2 },
                              ]}
                              onPress={() => setRemainderSeat(layerIndex, p.seatIndex)}
                            >
                              <Text style={[styles.remainderChipText, { color: theme.text, fontFamily: displayFont, fontWeight: 'normal' }]}>{p.displayName}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.btnRow}>
            <TouchableOpacity onPress={onCancel}>
              <Text style={[styles.cancelText, { color: theme.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.confirmBtn, { backgroundColor: allLayersHaveWinners ? theme.accent : theme.border }]}
              onPress={confirm}
              disabled={!allLayersHaveWinners}
            >
              <Text style={[styles.confirmText, { color: allLayersHaveWinners ? theme.accentText : theme.textSecondary, fontFamily: displayFont, fontWeight: 'normal' }]}>Award</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.55)', padding: 24 },
  // Bounded so the modal can never exceed the screen (critical on a short landscape phone); the button row is a
  // sibling AFTER the flex-shrinking ScrollView rather than inside it, so Cancel/Award always stay on-screen and
  // only the pot/winner list scrolls when there isn't room for everything.
  modal: { borderRadius: 10, padding: 22, maxHeight: '92%' },
  scrollArea: { flexGrow: 0, flexShrink: 1 },
  title: { fontSize: 19, fontWeight: '700', marginBottom: 4 },
  subtitle: { fontSize: 14, marginBottom: 12 },
  layerBlock: { marginBottom: 16 },
  layerTitle: { fontSize: 13, fontWeight: '700', marginBottom: 2 },
  playerRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 12, paddingHorizontal: 12, borderRadius: 8, marginBottom: 6, borderWidth: 2,
  },
  playerName: { fontSize: 15, fontWeight: '600' },
  payout: { fontWeight: '700' },
  remainderBox: { marginTop: 10, padding: 10, borderRadius: 8 },
  remainderLabel: { fontSize: 12, marginBottom: 6 },
  remainderChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  remainderChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  remainderChipText: { fontSize: 12, fontWeight: '600' },
  btnRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 },
  cancelText: { fontSize: 15 },
  confirmBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
  confirmText: { fontWeight: '700' },
});
