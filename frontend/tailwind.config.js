/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        mono: ['"JetBrains Mono"', 'monospace'],
        display: ['"Syne"', 'sans-serif'],
        body: ['"DM Sans"', 'sans-serif'],
      },
      colors: {
        surface: { DEFAULT: '#0d0f14', 1: '#12151c', 2: '#181c26', 3: '#1e2333' },
        accent: { red: '#ff3b3b', orange: '#ff8c00', green: '#00e676', blue: '#4fc3f7' },
        muted: '#4a5568',
      },
      animation: {
        'pulse-red': 'pulse-red 1s cubic-bezier(0.4,0,0.6,1) infinite',
        'slide-in': 'slide-in 0.3s ease-out',
        'fade-in': 'fade-in 0.4s ease-out',
      },
      keyframes: {
        'pulse-red': {
          '0%,100%': { boxShadow: '0 0 0 0 rgba(255,59,59,0.4)' },
          '50%': { boxShadow: '0 0 0 12px rgba(255,59,59,0)' },
        },
        'slide-in': {
          from: { transform: 'translateX(100%)', opacity: 0 },
          to: { transform: 'translateX(0)', opacity: 1 },
        },
        'fade-in': {
          from: { opacity: 0, transform: 'translateY(8px)' },
          to: { opacity: 1, transform: 'translateY(0)' },
        },
      }
    }
  },
  plugins: []
}
