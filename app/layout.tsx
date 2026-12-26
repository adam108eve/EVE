import { publicPlatform } from "@/lib/platformStore";
import LivePlatform from "@/components/LivePlatform";
import { connection } from "next/server";
import type { Metadata } from "next";
import { Fredoka } from "next/font/google";
import "./globals.css";

const fredoka = Fredoka({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const { site } = await publicPlatform();
  return { title: site.name + " · " + site.label, description: site.intro };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const { site } = await publicPlatform();
  return (
    <html lang="en">
      <body className={`${fredoka.className} bg-gray-950 text-gray-100 min-h-screen`}>
        <LivePlatform name={site.name} seconds={site.refresh}>{children}</LivePlatform>
      </body>
    </html>
  );
}
