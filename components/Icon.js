import React from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

const paths = {
  home: 'M3 10 12 3l9 7v10H15v-7H9v7H3Z',
  history: 'M3 5v5h5 M3.5 10a9 9 0 1 1 1 7 M12 7v5l3 2',
  friends: 'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M2 20c0-8 16-8 16 0 M17 5q5 3 0 6 M19 15q3 1 3 5',
  share: 'M12 15V2m-5 5 5-5 5 5 M5 11H3v10h18V11h-2',
  plus: 'M12 4v16 M4 12h16',
  enter: 'M3 12h12m-5-5 5 5-5 5 M14 3h7v18h-7',
  check: 'M4 12l5 5L20 6',
  close: 'M5 5l14 14 M19 5 5 19',
};

export default function Icon({ name, color, size = 20 }) {
  return <View>
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path d={paths[name]} stroke={color} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  </View>;
}
