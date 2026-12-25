import "./globals.css";

export const metadata = {
  title: "Smoke Aware",
  description: "Wildfire smoke and air quality across North America, every day since 2010, on one map.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" translate="no">
      <body>{children}</body>
    </html>
  );
}
