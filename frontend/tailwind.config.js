/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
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
        sans: ['"Manrope"', '"Noto Sans Devanagari"', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
