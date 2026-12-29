import { registerRootComponent } from 'expo';
import { modern, scene } from './store';

const App = modern ? require('./after/App').default : require('./before/App').default;
localStorage.setItem(
  'chiptally-theme',
  new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark',
);
localStorage.setItem('chiptally-table-orientation', scene === 'portrait' ? 'portrait' : 'landscape');
registerRootComponent(App);
