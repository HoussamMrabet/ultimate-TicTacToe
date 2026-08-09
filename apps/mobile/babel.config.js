/**
 * Babel configuration.
 *
 * `jsxImportSource: 'nativewind'` is what lets `className` work on React Native
 * components; `nativewind/babel` compiles the Tailwind classes. Reanimated's
 * plugin must stay last — it rewrites worklets and expects to see the final
 * output of every other transform.
 */
module.exports = function babelConfig(api) {
  api.cache(true);
  return {
    presets: [['babel-preset-expo', { jsxImportSource: 'nativewind' }], 'nativewind/babel'],
    plugins: ['react-native-reanimated/plugin'],
  };
};
