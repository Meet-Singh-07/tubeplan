import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TubePlan — Turn YouTube Playlists into Daily Study Plans",
  description:
    "Convert any YouTube playlist or long video into a structured, day-by-day study schedule with a distraction-free viewing workspace.",
};

const themeInitScript = `
(function() {
  try {
    var stored = localStorage.getItem('tubeplan_theme');
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (stored === 'dark' || (!stored && prefersDark)) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
