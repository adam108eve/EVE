import { publicPlatform } from "@/lib/platformStore";
import LivePlatform from "@/components/LivePlatform";
import { connection } from "next/server";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { ConnectionNotice } from "@/components/Controls";
import "./globals.css";



export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const { site } = await publicPlatform();
  return { title: { default:site.name + " · " + site.label, template:"%s · "+site.name }, description: site.intro };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const { site } = await publicPlatform();
  return (
    <html lang="en" data-theme={(await cookies()).get("appearance")?.value === "light" ? "light" : "dark"}>
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <ConnectionNotice />
        <LivePlatform name={site.name} seconds={site.refresh}>{children}</LivePlatform>
      </body>
    </html>
  );
}
