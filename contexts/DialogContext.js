import React, { createContext, useCallback, useContext, useState } from 'react';
import { Modal, View, Text, StyleSheet } from 'react-native';
import { useTheme } from './ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useModalOrientations } from '../hooks/useModalOrientations';
import Glass from '../components/Glass';
import Button from '../components/Button';
import { displayFont, monoFont } from '../theme/fonts';
const DialogContext = createContext(null);

// Provides queued, accessible confirmation and error dialogs that work on native devices and browsers.
export function DialogProvider({ children }) {
  const { theme } = useTheme();
  const reduced = useReducedMotion();
  const orientations = useModalOrientations();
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
      <Modal visible={!!dialog} transparent animationType={reduced ? 'none' : 'fade'} supportedOrientations={orientations}
        onRequestClose={() => choose(dialog?.buttons.find((button) => button.style === 'cancel'))}>
        <View style={[styles.overlay, { backgroundColor: theme.dialogOverlay }]}>
          <Glass overlay style={styles.dialog} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={[styles.title, { color: theme.text, fontFamily: displayFont }]}>{dialog?.title}</Text>
            {!!dialog?.message && <Text style={[styles.message, { color: theme.textSecondary }]}>{typeof dialog.message === 'string' ? dialog.message.split(/(\d+)/).map((part, index) =>
              index % 2 ? <Text key={index} style={{ fontFamily: monoFont }}>{part}</Text> : part) : dialog.message}</Text>}
            <View style={styles.buttons}>
              {dialog?.buttons.map((button, index) => (
                <Button key={index} label={button.text} style={styles.button}
                  variant={button.style === 'destructive' ? 'danger' : button.style === 'cancel' ? 'secondary' : 'primary'}
                  onPress={() => choose(button)} />
              ))}
            </View>
          </Glass>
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
  dialog: { width: '100%', maxWidth: 420, padding: 24 },
  title: { fontSize: 20, marginBottom: 12 },
  message: { fontSize: 15, lineHeight: 22, marginBottom: 22 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  button: { flexGrow: 1 },
});
