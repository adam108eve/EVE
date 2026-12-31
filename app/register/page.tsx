"use client";

import { Brand } from "@/components/UI";
import { ThemeToggle } from "@/components/Controls";
import { useBrand } from "@/components/LivePlatform";

import { safeRedirectPath } from "@/lib/safeRedirect";
import { Suspense, useState } from "react";
import { useRouter,useSearchParams } from "next/navigation";
import Link from "next/link";

function RegisterForm() {
  const redirect = safeRedirectPath(useSearchParams().get("redirect"));
  const router = useRouter();
  const brand = useBrand();
  const [form, setForm] = useState({ name: "", email: "", password: "", college: "" });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (!res.ok) {
        const validationErrors = data.error && typeof data.error === "object"
          ? Object.values(data.error).flat().filter((message): message is string => typeof message === "string")
          : [];
        setError(typeof data.error === "string" ? data.error : validationErrors[0] ?? "Registration failed.");
      } else {
        if (data.confirmationRequired) {
          setNotice("Check your inbox for a confirmation link. If you already have an account, sign in.");
          return;
        }
        router.push(redirect);
        router.refresh();
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main id="main" tabIndex={-1} className="auth min-h-screen flex items-center justify-center px-4"><ThemeToggle/>
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Brand name={brand}/>
          <h1 className="text-3xl font-bold text-white">Create your account</h1>
          <p className="text-gray-400 mt-2">Join {brand} to compete in solo hackathons.</p>
        </div>

        <div className="panel p-8">
          {error && (
            <div role="alert" className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-lg px-4 py-3 mb-6 text-sm">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 rounded-lg px-4 py-3 mb-6 text-sm">
              {notice}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="name" className="block text-sm font-medium text-gray-300 mb-1.5">Full Name</label>
              <input id="name" autoComplete="name" minLength={2} maxLength={100}
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                placeholder="Your full name"
              />
            </div>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-300 mb-1.5">Email</label>
              <input id="email" autoComplete="email" maxLength={254}
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label htmlFor="password" className="block text-sm font-medium text-gray-300 mb-1.5">Password</label>
              <input id="password" autoComplete="new-password"
                type="password"
                required
                minLength={8} maxLength={100}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                placeholder="Min. 8 characters"
              />
            </div>
            <div>
              <label htmlFor="organization" className="block text-sm font-medium text-gray-300 mb-1.5">College / Institution <span className="text-gray-500">(optional)</span></label>
              <input id="organization" autoComplete="organization" maxLength={200}
                type="text"
                value={form.college}
                onChange={(e) => setForm({ ...form, college: e.target.value })}
                className="w-full bg-gray-800 border border-gray-700 rounded-lg px-4 py-2.5 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent"
                placeholder="Your college or institution"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-semibold py-2.5 rounded-lg transition-colors"
            >
              {loading ? "Creating account..." : "Create Account"}
            </button>
          </form>

          <p className="text-center text-gray-400 text-sm mt-6">
            Already have an account?{" "}
            <Link href={"/login?redirect="+encodeURIComponent(redirect)} className="text-amber-400 hover:text-amber-300 font-medium">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </main>
  );
}

export default function RegisterPage(){
  return <Suspense fallback={<p role="status">Loading registration…</p>}><RegisterForm/></Suspense>;
}
