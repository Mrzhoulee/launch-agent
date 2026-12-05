import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";
import type { Metadata } from "next";
import { appUrl } from "@/lib/config";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: {
    default: "Ignita: Claude prepares and runs your launch",
    template: "%s | Ignita",
  },
  description:
    "Connect the tools you launch with and tell Claude what you are launching. Ignita plans the work, prepares everything and sends every post, email and invite you approve, with your laptop closed.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
