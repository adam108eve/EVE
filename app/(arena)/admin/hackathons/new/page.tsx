import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import HackathonForm from "@/components/HackathonForm";

export default async function NewHackathonPage() {
  const session = await getSession();
  if (!session || session.role !== "ADMIN") redirect("/login");

  return (
    <div className="flex flex-col">
      <HackathonForm />
    </div>
  );
}
