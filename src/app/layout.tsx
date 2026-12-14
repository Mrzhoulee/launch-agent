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
    default: "Ignita: Claude does your distribution for you",
    template: "%s | Ignita",
  },
  description:
    "Launching soon or already live, connect your tools and tell Claude about your product. Ignita plans your distribution, writes every post, email and reply, and sends what you approve, with your laptop closed.",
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
