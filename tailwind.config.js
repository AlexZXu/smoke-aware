/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ground: "#1b1e20",
        dim: "#c3cacd",
        space: "#0a1013",
      },
    },
  },
  plugins: [],
};
