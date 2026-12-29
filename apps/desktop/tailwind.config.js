/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cv: {
          bg: 'rgb(var(--cv-bg) / <alpha-value>)',
          rail: 'rgb(var(--cv-rail) / <alpha-value>)',
          panel: 'rgb(var(--cv-panel) / <alpha-value>)',
          elevated: 'rgb(var(--cv-elevated) / <alpha-value>)',
          border: 'rgb(var(--cv-border) / <alpha-value>)',
          accent: 'rgb(var(--cv-accent) / <alpha-value>)',
          text: 'rgb(var(--cv-text) / <alpha-value>)',
          muted: 'rgb(var(--cv-muted) / <alpha-value>)',
        },
      },
    },
  },
  plugins: [],
};
