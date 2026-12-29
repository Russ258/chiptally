// Applied only to the temporary comparison project under .expo.
const path = require('node:path');
const config = require('expo/metro-config').getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, '../../node_modules')];
config.resolver.nodeModulesPaths = config.watchFolders;
const offline = new Set([
  'expo-haptics',
  'firebase/firestore',
  '../firebase',
  '../contexts/AuthContext',
  '../hooks/useMySessions',
  '../hooks/useSessionLink',
  '../lib/profile',
  '../lib/sessions',
  '../lib/leaderboard',
  '../lib/friendships',
  '../lib/social',
]);
config.resolver.resolveRequest = (context, name, platform) => {
  if (offline.has(name)) return { type: 'sourceFile', filePath: path.join(__dirname, 'store.js') };
  if (name.startsWith('firebase/')) throw new Error('The demo cannot use network services.');
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
