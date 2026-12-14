import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppProvider } from "@/components/app-provider";
import { BottomNav } from "@/components/bottom-nav";

export const metadata: Metadata = {
  title: "Istiqamah OS",
  description: "Prayer-Anchored Life & Productivity OS",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", apple: "/icon.svg" },
  appleWebApp: { capable: true, title: "Istiqamah", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#3e6a52",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body>
        <AppProvider>
          <main className="mx-auto min-h-dvh max-w-md px-4 pb-28 pt-[max(env(safe-area-inset-top),1rem)]">
            {children}
          </main>
          <BottomNav />
        </AppProvider>
      </body>
    </html>
  );
}
