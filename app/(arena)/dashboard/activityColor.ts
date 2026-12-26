export function activityColor(count: number | null) {
  if (count === null) return "bg-transparent";
  if (count === 0) return "bg-gray-800";
  if (count === 1) return "bg-amber-950";
  if (count === 2) return "bg-amber-800";
  if (count <= 4) return "bg-amber-600";
  return "bg-amber-400";
}
