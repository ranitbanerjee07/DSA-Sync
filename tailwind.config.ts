import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/popup/**/*.{html,ts,tsx}',
    './src/options/**/*.{html,ts,tsx}',
    './src/components/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        surface: {
          base: '#0B0F14',
          card: '#111821',
          elevated: '#17202B',
          hover: '#1D2836',
        },
        border: {
          subtle: '#223042',
          strong: '#31445C',
        },
        accent: {
          emerald: '#22C55E',
          blue: '#38BDF8',
          amber: '#F59E0B',
          rose: '#F43F5E',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
