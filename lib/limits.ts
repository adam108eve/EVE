import { isIP } from "node:net";

export function clientIp(headers: Headers, vercel = process.env.VERCEL === "1") {
  const ip = vercel ? headers.get("x-vercel-forwarded-for") ?? "" : "";
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) === 6 && !ip.includes("%")) return new URL("http://[" + ip + "]").hostname;
  return "unknown";
}

const uploads = new Set<string>();
export function reserveUpload(id: string) {
  if (uploads.size >= 2 || uploads.has(id)) return null;
  uploads.add(id);
  return () => uploads.delete(id);
}

export class BodyError extends Error {
  constructor(readonly status: number) { super("Request body rejected"); }
}

export async function boundedBody(input: Request | Response, max: number, ms = 15000) {
  if (!input.body) throw new BodyError(400);
  const reader = input.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  let expired = false;
  const timer = setTimeout(() => {
    expired = true;
    void reader.cancel().catch(() => {});
  }, ms);
  try {
    while (true) {
      const part = await reader.read();
      if (expired) throw new BodyError(408);
      if (part.done) return Buffer.concat(chunks, size);
      size += part.value.length;
      if (size > max || chunks.length >= 16384) {
        void reader.cancel().catch(() => {});
        throw new BodyError(413);
      }
      chunks.push(Buffer.from(part.value));
    }
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
}
