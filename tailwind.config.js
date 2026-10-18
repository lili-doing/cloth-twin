/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: '#FBFAFD',
        surface: '#FFFFFF',
        ink: '#17151F',
        muted: '#6F6B7B',
        faint: '#A5A0B2',
        line: '#EDEAF3',
        accent: '#6C5CE7',
        'accent-soft': '#EFEDFE',
        mint: '#0FB98A',
        'mint-soft': '#E2F7F1',
        warn: '#E8930C',
        danger: '#E5484D',
        studio: '#F3F0FA',
      },
      fontFamily: {
        sans: [
          '"Inter"',
          '"PingFang SC"',
          '"Microsoft YaHei"',
          '"Noto Sans SC"',
          'system-ui',
          'sans-serif',
        ],
        mono: ['"JetBrains Mono"', '"SFMono-Regular"', 'Consolas', 'monospace'],
      },
      borderRadius: {
        xl: '14px',
        '2xl': '22px',
        '3xl': '28px',
        '4xl': '34px',
      },
      boxShadow: {
        card: '0 2px 6px -2px rgba(23,21,31,0.05), 0 14px 34px -22px rgba(23,21,31,0.20)',
        float: '0 18px 50px -18px rgba(72,58,140,0.30)',
        nav: '0 -10px 34px -20px rgba(23,21,31,0.24)',
        pill: '0 6px 18px -8px rgba(108,92,231,0.55)',
      },
    },
  },
  plugins: [],
}
