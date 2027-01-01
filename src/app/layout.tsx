import type { Metadata, Viewport } from "next";
import { CHARACTERS } from "@/lib/settings";
import "./globals.css";

export const metadata: Metadata = {
  title: "RealTalk AI — Voice Assistant",
  description: "Talk with an expressive virtual AI assistant that listens, speaks and lip-syncs in real time.",
  applicationName: "RealTalk AI",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Ava" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#05060c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        {/* Begin fetching the avatar in parallel with the page's scripts so it is ready sooner. */}
        <link rel="preload" as="fetch" href={CHARACTERS.ava.model} crossOrigin="anonymous" />
      </head>
      <body className="bg-[#05060c] text-slate-100 antialiased">{children}</body>
    </html>
  );
}
