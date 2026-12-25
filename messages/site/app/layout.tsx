import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "turtle-hares",
  description: "Messages and decisions for your projects.",
  icons: {
    icon: "/icon-192.png",
    shortcut: "/icon-192.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
