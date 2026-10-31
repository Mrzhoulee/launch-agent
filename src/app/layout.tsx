import "@fontsource-variable/schibsted-grotesk";
import "./globals.css";
import type { Metadata } from "next";
import { appUrl } from "@/lib/config";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: {
    default: "Launch Agent: your launch runs overnight",
    template: "%s | Launch Agent",
  },
  description:
    "Connect the tools you launch with, set a date, and wake up to a launch that is already running. Every post, email and invite drafted overnight, approved by you in the morning.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
