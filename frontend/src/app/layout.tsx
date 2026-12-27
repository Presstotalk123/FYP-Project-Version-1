import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ColorSchemeScript } from "@mantine/core";
import { Providers } from "./providers";
import { HeaderNav } from "@/components/HeaderNav";
import "@mantine/core/styles.css";
import "@mantine/notifications/styles.css";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Akela",
  description: "SQL Learning Platform with ER Diagram Practice",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // data-scroll-behavior: globals.css makes <html> scroll smoothly; this tells
    // Next.js so it can turn smoothing off during route changes (otherwise it warns).
    <html lang="en" suppressHydrationWarning data-scroll-behavior="smooth">
      <head>
        <ColorSchemeScript defaultColorScheme="light" />
        {/* Re-apply the admin "Hide names and emails" demo toggle before first
            paint, so a reload never flashes real student data. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('dbassist-hide-identities')==='1')document.documentElement.classList.add('hide-pii')}catch(e){}",
          }}
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable}`}>
        <Providers>
          <HeaderNav />
          {children}
        </Providers>
      </body>
    </html>
  );
}
