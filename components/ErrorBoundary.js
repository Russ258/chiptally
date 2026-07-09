import React from 'react';
import { View, Text, StyleSheet } from 'react-native';

// Catches render/lifecycle errors anywhere below it and shows the message instead of a silent blank screen.
// Uses fixed neutral colors (not the theme) since a crash screen must render even if theming itself is what broke.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[chiptally] render error', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <View style={styles.container}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.message}>{String(this.state.error.message || this.state.error)}</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0E0F12', alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { color: '#F87171', fontSize: 18, fontWeight: '700', marginBottom: 10 },
  message: { color: '#F3F4F6', fontSize: 14, textAlign: 'center' },
});
