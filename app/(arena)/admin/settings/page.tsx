import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/auth";
import { dbSelect } from "@/lib/supabase-db";
import { loadPlatform } from "@/lib/platformStore";
import SettingsEditor from "./SettingsEditor";

export default async function PlatformSettings({ searchParams }: { searchParams: Promise<{ event?: string }> }) {
  const session = await getSession();
  if (session?.role !== "ADMIN") redirect("/login");
  const [settings, events] = await Promise.all([
    loadPlatform(), dbSelect<{ id: string; title: string }>("hackathons", { select: "id,title", order: "startAt.desc" }),
  ]);
  const { event } = await searchParams;
  return <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-5 py-10">
    <Link href="/admin" className="text-sm text-amber-400">← Admin panel</Link>
    <h1 className="mb-2 mt-5 text-3xl font-semibold">Platform settings</h1>
    <p className="mb-7 text-gray-400">Publish changes to the whole site. Open pages update on the next refresh cycle.</p>
    <SettingsEditor {...settings} events={events} selected={events.find(e => e.id === event)?.id} />
  </main>;
}
