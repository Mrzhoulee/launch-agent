import "@fontsource-variable/schibsted-grotesk";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./globals.css";
import type { Metadata } from "next";
import Script from "next/script";
import { appUrl } from "@/lib/config";
import { xPixelScript } from "@/lib/x-pixel";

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
    <html lang="en">
      <body>
        {children}
        <Script id="x-pixel" strategy="afterInteractive">
          {xPixelScript()}
        </Script>
      </body>
    </html>
  );
}
