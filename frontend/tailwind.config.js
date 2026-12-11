/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        tv: {
          canvas: '#FFF7EE',
          card: '#FFFFFF',
          soft: '#F3EDE3',
          border: '#E2E8F0',
          navy: '#0B2D55',
          teal: '#00A6A6',
          'teal-dark': '#008C8C',
          green: '#15803D',
          amber: '#F59E0B',
          red: '#DC2626',
        },
        navy: '#0C2D57',
        'trust-teal': '#00A99D',
        'light-teal': '#DFF7F4',
        'warm-cream': '#FFF7EC',
        'success-green': '#1E7A4B',
        'caution-amber': '#F59E0B',
        'alert-red': '#E53935',
        'border-grey': '#E5E7EB',
      },
      fontFamily: {
        sans: [
          'Manrope',
          '"Noto Sans Devanagari"',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
      },
      boxShadow: {
        card: '0 2px 12px -2px rgba(11, 45, 85, 0.06), 0 1px 3px 0 rgba(11, 45, 85, 0.04)',
      },
    },
  },
  plugins: [],
};
