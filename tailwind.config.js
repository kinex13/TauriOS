/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"SF Pro Display"',
          '"Inter Variable"',
          'Inter',
          'system-ui',
          'sans-serif',
        ],
        mono: ['"SF Mono"', 'ui-monospace', 'Consolas', 'monospace'],
      },
      colors: {
        // Semantic theme tokens — values live in src/styles/tokens.css (light + dark)
        canvas: token('canvas'),
        surface: {
          DEFAULT: token('surface'),
          elevated: token('surface-elevated'),
        },
        // Legacy aliases preserved for existing screens
        card: token('card'),
        inset: token('inset'),
        ink: token('ink'),
        muted: token('muted'),
        faint: token('faint'),
        hairline: token('hairline'),
        line: token('line'),
        accent: { DEFAULT: token('accent'), ink: token('accent-ink') },
        focus: token('focus'),
        info: token('info'),
        danger: token('danger'),
        warn: token('warn'),
      },
      borderRadius: {
        card: '20px',
        modal: '24px',
        control: '12px',
      },
      boxShadow: {
        card: '0 1px 2px rgb(0 0 0 / 0.04)',
        pop: '0 12px 32px -12px rgb(0 0 0 / 0.32)',
      },
    },
  },
  plugins: [],
};
