import React, { createContext, useCallback, useContext, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from './ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { displayFont, monoFont } from '../theme/fonts';
const DialogContext = createContext(null);

// Provides queued, accessible confirmation and error dialogs that work on native devices and browsers.
export function DialogProvider({ children }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const [queue, setQueue] = useState([]);
  const alert = useCallback((title, message, buttons = [{ text: 'OK' }]) => {
    setQueue((current) => [...current, { title, message, buttons }]);
  }, []);
  const dialog = queue[0];
  // Dismisses the current dialog before executing a selected action and reports asynchronous failures.
  const choose = (button) => {
    setQueue((current) => current.slice(1));
    Promise.resolve().then(() => button?.onPress?.()).catch((error) => alert('Could not complete action', error.message));
  };
  return (
    <DialogContext.Provider value={{ alert }}>
      {children}
      <Modal visible={!!dialog} transparent animationType={reduced ? 'none' : 'fade'} supportedOrientations={['portrait', 'landscape']}
        onRequestClose={() => choose(dialog?.buttons.find((button) => button.style === 'cancel'))}>
        <View style={[styles.overlay, { backgroundColor: theme.dialogOverlay }]}>
          <View style={[styles.dialog, { backgroundColor: theme.surface }]} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text, fontFamily: displayFont }]}>{dialog?.title}</Text>
            {!!dialog?.message && <Text style={[styles.message, { color: theme.textSecondary }]}>{typeof dialog.message === 'string' ? dialog.message.split(/(\d+)/).map((part, index) =>
              index % 2 ? <Text key={index} style={{ fontFamily: monoFont }}>{part}</Text> : part) : dialog.message}</Text>}
            <View style={styles.buttons}>
              {dialog?.buttons.map((button, index) => (
                <TouchableOpacity key={index} accessibilityRole="button" accessibilityLabel={button.text}
                  style={[styles.button, { backgroundColor: button.style === 'cancel' || button.style === 'destructive' ? theme.surfaceAlt : theme.accent }]}
                  onPress={() => choose(button)}>
                  <Text style={{ color: button.style === 'destructive' ? theme.red : button.style === 'cancel' ? theme.text : theme.accentText,
                    fontFamily: displayFont }}>{button.text}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      </Modal>
    </DialogContext.Provider>
  );
}

// Returns the application's cross-platform dialog interface.
export function useDialog() {
  const value = useContext(DialogContext);
  if (!value) throw new Error('Dialogs must be used inside DialogProvider.');
  return value;
}
const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 420, borderRadius: 12, padding: 24 },
  title: { fontSize: 20, marginBottom: 12 },
  message: { fontSize: 15, lineHeight: 22, marginBottom: 22 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  button: { minHeight: 48, flexGrow: 1, paddingHorizontal: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
});
