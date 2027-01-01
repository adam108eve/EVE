import { getSession } from "@/lib/auth";
import { dbOne } from "@/lib/supabase-db";
import type { HackathonRow } from "@/lib/db-types";
import { redirect, notFound } from "next/navigation";
import HackathonForm from "@/components/HackathonForm";

type Props = { params: Promise<{ id: string }> };

export default async function EditHackathonPage({ params }: Props) {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") redirect("/login");

  const { id } = await params;
  const hackathon = await dbOne<HackathonRow>("hackathons", { id });
  if (!hackathon) notFound();

  return (
    <div className="flex flex-col">
      <HackathonForm
        isEdit
        initialData={{
          id: hackathon.id,
          isPilot: hackathon.isPilot,
          title: hackathon.title,
          description: hackathon.description,
          rules: hackathon.rules,
          startAt: hackathon.startAt,
          endAt: hackathon.endAt,
          status: hackathon.status,
          prizePoolPaise: hackathon.prizePoolPaise,
          maxRealParticipants: hackathon.maxRealParticipants,
          registrationFeePaise: hackathon.registrationFeePaise,
        }}
      />
    </div>
  );
}
