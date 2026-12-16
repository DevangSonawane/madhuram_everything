/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'sans-serif'],
        sans: ['Inter', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        ink: {
          950: '#0B0E1A',
          900: '#131729',
          800: '#1B2036',
          700: '#262C47',
          600: '#3A4066',
          500: '#565D85',
          300: '#9CA3C4',
        },
        canvas: {
          50: '#FAFAF8',
          100: '#F4F4F1',
          200: '#EBEBE6',
        },
        brand: {
          50: '#EEF1FF',
          100: '#DCE1FF',
          200: '#B9C4FF',
          300: '#8E9FFF',
          400: '#6478F5',
          500: '#4A5FE0',
          600: '#3B4AC2',
          700: '#2F3B9C',
          800: '#262F79',
          900: '#1D2459',
        },
        clay: {
          400: '#F0A868',
          500: '#E0894A',
          600: '#C56F35',
        },
        moss: {
          400: '#7BC49A',
          500: '#4FA377',
          600: '#3A8560',
        },
        rose: {
          400: '#F2879A',
          500: '#E15C74',
          600: '#C43F58',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(11,14,26,0.04), 0 8px 24px -8px rgba(11,14,26,0.08)',
        popover: '0 12px 40px -12px rgba(11,14,26,0.25)',
      },
      borderRadius: {
        xl: '14px',
        '2xl': '20px',
      },
    },
  },
  plugins: [],
}
