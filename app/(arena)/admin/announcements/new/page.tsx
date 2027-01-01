import { getSession } from "@/lib/auth";
import { dbSelect } from "@/lib/supabase-db";
import { redirect } from "next/navigation";
import Link from "next/link";
import AnnouncementForm from "./AnnouncementForm";

export default async function NewAnnouncementPage() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") redirect("/login");
  const hackathons = await dbSelect<{ id: string; title: string }>("hackathons", { select: "id,title", order: "createdAt.desc" });

  return (
    <div className="flex flex-col">
      <main id="main" tabIndex={-1} className="w-full max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <Link href="/admin" className="text-gray-400 hover:text-amber-400 text-sm">← Admin panel</Link>
        <h1 className="text-3xl font-semibold tracking-tight text-white mt-3">Post an announcement</h1>
        <p className="text-gray-400 mt-2 mb-7">Keep names, attendance figures, rankings and prize totals out of announcements.</p>
        <AnnouncementForm hackathons={hackathons} />
      </main>
    </div>
  );
}
