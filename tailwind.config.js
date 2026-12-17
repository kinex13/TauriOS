/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Urbanist Variable"',
          'Urbanist',
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
      },
      colors: {
        // Semantic theme tokens — values live in src/index.css (light + dark)
        canvas: token('canvas'),
        card: token('card'),
        inset: token('inset'),
        ink: token('ink'),
        muted: token('muted'),
        faint: token('faint'),
        line: token('line'),
        accent: { DEFAULT: token('accent'), ink: token('accent-ink') },
        info: token('info'),
        danger: token('danger'),
        warn: token('warn'),
      },
      borderRadius: {
        card: '20px',
      },
      boxShadow: {
        card: '0 1px 2px rgb(0 0 0 / 0.03)',
        pop: '0 12px 32px -12px rgb(0 0 0 / 0.35)',
      },
    },
  },
  plugins: [],
};
