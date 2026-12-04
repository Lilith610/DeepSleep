/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"MiSans"', '"HarmonyOS Sans SC"', '"PingFang SC"', '"Noto Sans SC"', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: '#4D6BFE',
        ink: '#171717',
        panel: '#0F0F0F',
      },
      transitionTimingFunction: {
        silk: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
}
