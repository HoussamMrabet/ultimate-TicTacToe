const { colors } = require('@utt/tokens');

/**
 * NativeWind uses Tailwind v3 (v4's CSS-first engine has no React Native
 * target yet), so the palette is imported from `@utt/tokens` rather than
 * restated. One source of truth for colour across both apps.
 *
 * @type {import('tailwindcss').Config}
 */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors,
      fontFamily: {
        display: ['Archivo_700Bold'],
        body: ['Inter_400Regular'],
        data: ['JetBrainsMono_500Medium'],
      },
    },
  },
  plugins: [],
};
