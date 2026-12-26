import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/auth";
import { certificateFor } from "@/lib/awards";
import { loadPlatform } from "@/lib/platformStore";
import Print from "./Print";

export default async function Certificate({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSession();
  if (!user) redirect("/login");
  const { id } = await params;
  const { site } = await loadPlatform();
  const row = await certificateFor(site, user.sub, id);
  if (!row) notFound();
  const { award } = row;
  return <main className="mx-auto max-w-4xl p-5 print:p-0">
    <div className="my-6 flex items-center justify-between print:hidden">
      <Link href="/dashboard">← Dashboard</Link><Print />
    </div>
    <article className="break-inside-avoid break-words border-4 border-double border-amber-500 bg-amber-50 px-6 py-16 text-center text-stone-950">
      <p className="text-sm font-semibold uppercase tracking-[.25em]">{site.name} · {site.label}</p>
      <h1 className="mt-12 font-serif text-4xl sm:text-5xl">Certificate of Achievement</h1>
      <p className="mt-8 text-stone-600">Presented to</p>
      <h2 className="my-5 text-4xl font-semibold">{user.name}</h2>
      <p className="text-lg">Rank #{award.rank} · {row.event.title}</p>
      <p className="mx-auto mt-8 max-w-lg border-t border-amber-600 pt-5">{site.badge} · Outscored {award.percent}% of other ranked participants</p>
      <p className="mt-12 text-xs text-stone-600">Certificate ID · {id}</p>
    </article>
  </main>;
}
