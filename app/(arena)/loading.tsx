export default function Loading() {
  return <div className="mx-auto max-w-[1440px] px-5 py-9 sm:px-8" role="status">
    <span className="sr-only">Loading page</span>
    <div aria-hidden className="motion-safe:animate-pulse">
      <div className="h-7 w-52 rounded-lg bg-gray-800" />
      <div className="mt-3 mb-7 h-3 w-2/5 rounded bg-gray-800" />
      <div className="mb-5 h-32 rounded-2xl border border-gray-800 bg-gray-900" />
      <div className="h-64 rounded-2xl border border-gray-800 bg-gray-900" />
    </div>
  </div>;
}
