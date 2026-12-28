import React, { useRef, useEffect, useState } from 'react';
import { View, Text, TextInput, Pressable, Image, ScrollView, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../contexts/ThemeContext';
import { avatarColorFor } from '../lib/avatarColor';
import Button from './Button';
import { displayFont, monoFont } from '../theme/fonts';

// Gives portrait screens a consistent phone layout, keyboard behavior, and safe bottom spacing.
export function PhonePage({
  children,
  footer,
  scroll = true
}) {
  const {
    theme
  } = useTheme();
  const insets = useSafeAreaInsets();
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{
    flex: 1,
    backgroundColor: theme.background
  }}>
    {scroll ? <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.page, {
      paddingBottom: footer ? 24 : Math.max(24, insets.bottom + 16)
    }]}>{children}</ScrollView> : <View style={[styles.page, {
      flex: 1
    }]}>{children}</View>}
    {footer && <View style={[styles.footer, {
      borderTopColor: theme.border,
      backgroundColor: theme.surface,
      paddingBottom: Math.max(12, insets.bottom)
    }]}>{footer}</View>}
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
  return <View style={{
    flexDirection: 'row',
    gap: 8
  }}>{['Home', 'Sessions', 'Friends'].map(name => <Pressable key={name} accessibilityRole="tab" accessibilityLabel={name} accessibilityState={{
      selected: active === name
    }} onPress={() => {
      if (active !== name) navigation.popTo(name);
    }} style={{
      flex: 1,
      minHeight: 52,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8
    }}><View style={{
        width: 24,
        height: 2,
        borderRadius: 1,
        backgroundColor: active === name ? theme.accent : theme.surface
      }} /><Text style={{
        color: active === name ? theme.accent : theme.textSecondary,
        fontFamily: displayFont,
        fontSize: 15
      }}>{name}</Text></Pressable>)}</View>;
}
const styles = StyleSheet.create({
  page: {
    padding: 20,
    paddingTop: 24,
    gap: 0
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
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
