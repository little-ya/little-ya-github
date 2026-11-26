/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/*.{vue,js,ts,jsx,tsx}",
    "./src/**/*.{vue,js,ts,jsx,tsx}", 1
  ],
  theme: {
    extend: {
      colors: {
        primaryColor: "#ea3f49"
      }
    },
  },
  plugins: [],
  corePlugins: {
    preflight: false,
  },
}

