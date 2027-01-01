"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

export default function AdminHackathonActions({ hackathonId, ready }: { hackathonId: string; ready: boolean }) {
  const modal=useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function publish() {
    if(busy || !ready) return;
    modal.current?.close();
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/hackathons/${hackathonId}/publish`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ publish: true }),
      });
      const result = await response.json();
      if (!response.ok) setError(result.error ?? "Publication failed.");
      router.refresh();
    } catch {
      setError("Publication unconfirmed. Refresh to check the results.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="max-w-sm">
    <dialog className="commands panel" ref={modal} aria-labelledby="confirm-publication">
      <h2 id="confirm-publication">Publish final results?</h2>
      <p>Publishing locks all scores and releases each participant’s private result. This cannot be undone. No money moves.</p>
      <div className="cluster mt-5">
        <button onClick={()=>modal.current?.close()}>Cancel</button>
        <button className="btn" onClick={publish}>Confirm publication</button>
      </div>
    </dialog>
    <button onClick={()=>modal.current?.showModal()} disabled={!ready || busy}
      className="rounded-lg bg-green-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
      {busy ? "Publishing…" : "Publish final results"}
    </button>
    {error && <p role="alert" className="mt-2 text-sm text-red-300">{error}</p>}
  </div>;
}
