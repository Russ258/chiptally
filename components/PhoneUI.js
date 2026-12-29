import React, { useRef, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, Image, ScrollView, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { avatarColorFor } from '../lib/avatarColor';
import Glass from './Glass';
import Icon from './Icon';
import Button from './Button';
import { displayFont, monoFont } from '../theme/fonts';

// Gives portrait screens a consistent phone layout, keyboard behavior, and safe bottom spacing.
export function PhonePage({ children, footer }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [dockHeight, setDockHeight] = useState(0);
  const bottom = Math.max(10, insets.bottom);
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    style={{ flex: 1, backgroundColor: theme.background }}>
    <View style={{ flex: 1 }}>
      <LinearGradient pointerEvents="none" colors={[theme.background, theme.surface, theme.background]}
        style={StyleSheet.absoluteFill} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.page, {
        paddingBottom: bottom + 16 + (footer ? dockHeight : 0),
      }]}>{children}</ScrollView>
      {footer && <Glass overlay style={[styles.footer, { bottom }]}
        onLayout={event => setDockHeight(event.nativeEvent.layout.height)}>
        {footer}
      </Glass>}
    </View>
  </KeyboardAvoidingView>;
}
// Renders a readable screen heading and a short supporting sentence.
export function PageHeading({
  title,
  detail,
  eyebrow
}) {
  const {
    theme
  } = useTheme();
  return <View style={{
    marginBottom: 24,
    gap: 8
  }}>{eyebrow && <Text style={{
      color: theme.accent,
      fontFamily: monoFont,
      fontSize: 12,
      letterSpacing: 1
    }}>{eyebrow}</Text>}<Text accessibilityRole="header" style={{
      color: theme.text,
      fontFamily: displayFont,
      fontSize: 30,
      lineHeight: 38
    }}>{title}</Text>{detail && <Text style={{
      color: theme.textSecondary,
      fontSize: 15,
      lineHeight: 22
    }}>{detail}</Text>}</View>;
}
// Renders a labeled, accessible phone-sized text field with an inline hint or error.
export function Field({
  label,
  hint,
  error,
  numeric,
  style,
  ...props
}) {
  const {
    theme
  } = useTheme();
  const inputRef = useRef(null);
  useEffect(() => {
    if (error) inputRef.current?.focus();
  }, [error]);
  return <View style={[{
    gap: 8,
    marginBottom: 18
  }, style]}><Text style={{
      color: theme.textSecondary,
      fontSize: 13,
      fontWeight: '500'
    }}>{label}</Text><TextInput ref={inputRef} accessibilityLabel={label} autoCorrect={false} placeholderTextColor={theme.textSecondary} returnKeyType="done" {...props} style={[styles.input, {
      borderColor: error ? theme.red : theme.border,
      backgroundColor: theme.inputBg,
      color: theme.text,
      fontFamily: numeric ? monoFont : undefined
    }]} />{(error || hint) && <Text accessibilityRole={error ? 'alert' : undefined} style={{
      color: error ? theme.red : theme.textSecondary,
      fontSize: 13,
      lineHeight: 19
    }}>{error || hint}</Text>}</View>;
}
// Shows the same photo or stable slate initials avatar throughout the app.
export function Avatar({
  name = '',
  photoURL,
  size = 40
}) {
  const {
    theme
  } = useTheme();
  const color = avatarColorFor(name, theme.avatarPalette);
  return photoURL ? <Image accessibilityLabel={`${name} profile photo`} source={{
    uri: photoURL
  }} style={{
    width: size,
    height: size,
    borderRadius: size / 2
  }} /> : <View style={{
    width: size,
    height: size,
    borderRadius: size / 2,
    backgroundColor: color,
    alignItems: 'center',
    justifyContent: 'center'
  }}><Text style={{
      color: theme.tableAvatarText,
      fontSize: size * .36,
      fontWeight: '600'
    }}>{name.trim().charAt(0).toUpperCase() || 'G'}</Text></View>;
}
// Provides a touch-friendly segmented choice with explicit selected state.
export function Segments({
  options,
  value,
  onChange
}) {
  const {
    theme
  } = useTheme();
  return <View style={styles.segments}>{options.map(([id, label]) => <Pressable key={id} accessibilityRole="tab" accessibilityState={{
      selected: id === value
    }} onPress={() => onChange(id)} style={[styles.segment, {
      backgroundColor: id === value ? theme.accentSoft : theme.surfaceAlt,
      borderColor: id === value ? theme.accent : theme.border
    }]}><Text style={{
        color: id === value ? theme.accent : theme.textSecondary,
        fontSize: 14,
        fontWeight: '600',
        textAlign: 'center'
      }}>{label}</Text></Pressable>)}</View>;
}
// Displays a short inline failure or success message without interrupting navigation.
export function Notice({
  message,
  error = false
}) {
  const {
    theme
  } = useTheme();
  return message ? <Text accessibilityLiveRegion="polite" accessibilityRole={error ? 'alert' : undefined} style={{
    color: error ? theme.red : theme.textSecondary,
    lineHeight: 21,
    marginVertical: 12
  }}>{message}</Text> : null;
}
// Presents a small supporting metric with aligned numerals.
export function Metric({
  label,
  value,
  color
}) {
  const {
    theme
  } = useTheme();
  return <View style={{
    flex: 1,
    gap: 8
  }}><Text style={{
      color: theme.textSecondary,
      fontSize: 12
    }}>{label}</Text><Text style={{
      color: color || theme.text,
      fontFamily: monoFont,
      fontSize: 22
    }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.65}>{value}</Text></View>;
}
// Copies an invitation code to the phone clipboard and confirms completion inline.
export function CopyCode({
  code
}) {
  const [copied, setCopied] = useState(false),
    [error, setError] = useState(false);
  // Writes the supplied code without reading or replacing any other app data.
  const copy = async () => {
    try {
      const success = await Clipboard.setStringAsync(code);
      setCopied(success);
      setError(!success);
    } catch (_) {
      setCopied(false);
      setError(true);
    }
  };
  return <><Button variant="secondary" label={copied ? 'Code copied' : 'Copy code'} onPress={copy} disabled={!code} /><Notice error message={error ? 'Could not copy. Press and hold the code to copy it.' : null} /></>;
}
// Switches between the three main phone destinations without building up duplicate screens.
export function BottomNav({
  navigation,
  active
}) {
  const {
    theme
  } = useTheme();
  return <View style={{ flexDirection: 'row' }}>
    {Object.entries({ Home: 'home', Sessions: 'history', Friends: 'friends' }).map(([name, icon]) => {
      const selected = active === name;
      const color = selected ? theme.accent : theme.textSecondary;
      return <Pressable key={name} accessibilityRole="tab" accessibilityLabel={name}
        accessibilityState={{ selected }} onPress={() => { if (!selected) navigation.popTo(name); }}
        style={[styles.tab, selected && { backgroundColor: theme.accentSoft }]}>
        <Icon name={icon} color={color} />
        <Text style={{ color, fontFamily: displayFont, fontSize: 13 }}>{name}</Text>
      </Pressable>;
    })}
  </View>;
}
const styles = StyleSheet.create({
  tab: { flex: 1, minHeight: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 3 },
  page: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    padding: 20,
    paddingTop: 24,
    gap: 0
  },
  footer: {
    position: 'absolute',
    padding: 7,
    maxWidth: 624,
    alignSelf: 'center',
    width: '94%',
    gap: 10
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16
  },
  segments: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20,
    flexWrap: 'wrap'
  },
  segment: {
    flex: 1,
    minWidth: 80,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10
  }
});
