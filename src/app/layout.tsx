import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";
import type { Metadata } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import { appUrl } from "@/lib/config";
import { xPixelScript } from "@/lib/x-pixel";

/**
 * BBH Hegarty, for headings on the public pages. Its license is next to it. It has one very heavy weight, given here as
 * a range, so a name in Thai or another script it does not cover falls back to a bold font and not a thin one.
 */
const hegarty = localFont({ src: "./fonts/bbh-hegarty.woff2", variable: "--font-hegarty", weight: "400 900", display: "swap", adjustFontFallback: false });

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: {
    default: "Ignita: find people who need your product",
    template: "%s | Ignita",
  },
  description:
    "Paste your link. Ignita finds people posting about the problem you solve, writes a first message about each one, and plans your posts. You approve everything.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={hegarty.variable}>
      <body>
        {children}
        <Script id="x-pixel" strategy="afterInteractive">
          {xPixelScript()}
        </Script>
      </body>
    </html>
  );
}
