import React, { createContext, useContext, useState, useEffect } from 'react';
import { Appearance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LightTheme, DarkTheme } from '../theme/colors';

const ThemeContext = createContext();

// Provides the active light/dark theme, defaulting to the system preference and persisting any manual override.
export function ThemeProvider({ children }) {
  const [isDark, setIsDark] = useState(Appearance.getColorScheme() !== 'light');

  useEffect(() => {
    AsyncStorage.getItem('chiptally-theme').then((val) => {
      if (val === 'dark') setIsDark(true);
      if (val === 'light') setIsDark(false);
    });
  }, []);

  // Flips the active theme and persists the choice so it survives app restarts.
  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    AsyncStorage.setItem('chiptally-theme', next ? 'dark' : 'light');
  };

  const theme = isDark ? DarkTheme : LightTheme;

  return (
    <ThemeContext.Provider value={{ theme, isDark, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

// Reads the active theme object and toggle function from ThemeContext.
export const useTheme = () => useContext(ThemeContext);
