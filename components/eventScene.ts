// Keep an event's cover consistent as lists are sorted, filtered or paginated.
export function eventScene(id: string) {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return (["lookout", "beacon", "summit"] as const)[hash % 3];
}
