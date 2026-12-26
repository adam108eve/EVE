"use client";

export default function Print() {
  return <button onClick={() => window.print()} className="rounded-lg bg-amber-400 px-5 py-2 text-black">Print or save PDF</button>;
}
