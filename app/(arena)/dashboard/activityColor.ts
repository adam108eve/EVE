export function activityColor(count: number | null) {
  if (count === null) return "bg-transparent";
  if (count === 0) return "bg-gray-800";
  if (count === 1) return "bg-[var(--chart-1)]";
  if (count === 2) return "bg-[var(--chart-2)]";
  if (count <= 4) return "bg-[var(--chart-3)]";
  return "bg-[var(--chart-4)]";
}
