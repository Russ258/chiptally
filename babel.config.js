// Metro (the Expo/RN bundler) and Jest both read this file, so it must stay safe for the app itself, not just
// tests — the app always gets babel-preset-expo (JSX, RN syntax, etc.); Jest additionally gets @babel/preset-env
// so plain ESM import/export works when running pure-JS test files like lib/pokerLogic.test.js under Node.
module.exports = function (api) {
  const isTest = api.env('test');
  api.cache.using(() => isTest);
  return {
    presets: [
      'babel-preset-expo',
      ...(isTest ? [['@babel/preset-env', { targets: { node: 'current' } }]] : []),
    ],
  };
};
