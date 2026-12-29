import { useWindowDimensions } from 'react-native';

// Keeps a pop-up facing the same way as the screen under it, so tilting the phone while a sheet is open can't
// turn the table sideways.
export function useModalOrientations() {
  const { width, height } = useWindowDimensions();
  return [width > height ? 'landscape' : 'portrait'];
}
