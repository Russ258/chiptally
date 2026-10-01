import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';

// Catches render/lifecycle errors anywhere below it and shows the message instead of a silent blank screen.
// Uses fixed neutral colors (not the theme) since a crash screen must render even if theming itself is what broke.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, generation: 0 };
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
          <TouchableOpacity accessibilityRole="button" style={{minHeight:48,justifyContent:'center',marginTop:20}} onPress={() => this.setState({error:null,generation:this.state.generation+1})}>
            <Text style={styles.message}>Try Again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return <React.Fragment key={this.state.generation}>{this.props.children}</React.Fragment>;
  }
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0E0F12', alignItems: 'center', justifyContent: 'center', padding: 24 },
  title: { color: '#F87171', fontSize: 18, fontWeight: '700', marginBottom: 10 },
  message: { color: '#F3F4F6', fontSize: 14, textAlign: 'center' },
});
