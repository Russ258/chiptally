import React from 'react';
import { Modal, View, Text, Pressable, ScrollView, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useModalOrientations } from '../hooks/useModalOrientations';
import Glass from './Glass';
import Icon from './Icon';
import { Arrival } from './Motion';
import { displayFont } from '../theme/fonts';

// Presents a scrollable, keyboard-aware control sheet with an explicit close button and native back handling.
export default function Sheet({
  visible,
  title,
  onClose,
  children,
  footer
}) {
  const {
    theme
  } = useTheme();
  const reduced = useReducedMotion();
  const orientations = useModalOrientations();
  return <Modal visible={visible} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={onClose} supportedOrientations={orientations}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.overlay, {
      backgroundColor: theme.dialogOverlay
    }]}>
      <Arrival style={styles.sheet} y={24}>
        <Glass overlay style={{ flexShrink: 1 }} accessibilityViewIsModal>
          <View style={styles.header}>
            <Text accessibilityRole="header" style={[styles.title, {
              color: theme.text,
              fontFamily: displayFont
            }]}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel={`Close ${title}`} onPress={onClose} style={styles.close}>
              <Icon name="close" color={theme.textSecondary} />
            </Pressable>
          </View>
          <ScrollView key={title} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>{children}</ScrollView>
          {footer && <View style={{
            padding: 16,
            borderTopWidth: 1,
            borderTopColor: theme.border
          }}>{footer}</View>}
        </Glass>
      </Arrival>
    </KeyboardAvoidingView>
  </Modal>;
}
const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '96%'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 20,
    paddingRight: 8,
    paddingTop: 8
  },
  title: {
    fontSize: 22,
    flex: 1
  },
  close: {
    minWidth: 64,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center'
  },
  content: {
    padding: 20,
    paddingTop: 12,
    gap: 12
  }
});
