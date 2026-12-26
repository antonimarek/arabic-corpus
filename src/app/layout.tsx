import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Noto_Naskh_Arabic } from "next/font/google";

import { getSiteUrl } from "@/lib/env";
import { START_IMAGES } from "@/lib/start-images";

import "./globals.css";

const instrumentSans = Instrument_Sans({
  variable: "--font-instrument-sans",
  subsets: ["latin", "latin-ext"],
  display: "swap",
});

const notoNaskh = Noto_Naskh_Arabic({
  variable: "--font-noto-naskh",
  subsets: ["arabic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Levantine corpus",
  applicationName: "عربي",
  appleWebApp: {
    capable: true,
    title: "عربي",
    statusBarStyle: "default",
    startupImage: START_IMAGES.map(({ name, media }) => ({
      url: `/start-image/${name}`,
      media,
    })),
  },
  formatDetection: { telephone: false },
  description: "Levantine Arabic corpus for study and retrieval",
  metadataBase: new URL(getSiteUrl()),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f2ec" },
    { media: "(prefers-color-scheme: dark)", color: "#141311" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${instrumentSans.variable} ${notoNaskh.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
