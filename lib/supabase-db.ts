import "server-only";
import { assertProductionServiceKey, supabaseHeaders } from "./supabase-headers";

type Filter = string | number | boolean | null;

function configuration() {
  const url = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  assertProductionServiceKey(key);
  if (!url || !key) throw new Error("Supabase database configuration is missing.");
  return { url, key };
}

function filterValue(value: Filter) {
  if (value === null) return "is.null";
  return `eq.${String(value)}`;
}

async function monitoredFetch(url: string, init: RequestInit) {
  const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) })
    .catch(async error => {
      if (!init.signal?.aborted && !url.includes("/rpc/consume_rate_limit")) {
        const { alertAdmin } = await import("./alerts");
        alertAdmin("database");
      }
      throw error;
    });
  if (response.status >= 500 && !url.includes("/rpc/consume_rate_limit")) {
    const { alertAdmin } = await import("./alerts");
    alertAdmin("database");
  }
  return response;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { url, key } = configuration();
  const response = await monitoredFetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: {
      ...supabaseHeaders(key),
      "Content-Type": "application/json",
      ...init.headers,
    },
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { code?: string; message?: string } | null;
    const error = new Error(`Supabase database request failed (${response.status}).`) as Error & { code?: string; status?: number };
    error.code = body?.code;
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export async function dbSelect<T>(table: string, query: Record<string, string> = {}, signal?: AbortSignal) {
  const params = new URLSearchParams({ select: "*", ...query });
  return request<T[]>(`${encodeURIComponent(table)}?${params}`, signal ? { signal } : {});
}

export async function dbOne<T>(table: string, filters: Record<string, Filter>, select = "*", signal?: AbortSignal) {
  const query: Record<string, string> = { select, limit: "1" };
  for (const [column, value] of Object.entries(filters)) query[column] = filterValue(value);
  const rows = await dbSelect<T>(table, query, signal);
  return rows[0] ?? null;
}

export function dbInsert<T>(table: string, values: Record<string, unknown>): Promise<T>;
export function dbInsert<T>(table: string, values: Record<string, unknown>[]): Promise<T[]>;
export async function dbInsert<T>(table: string, values: Record<string, unknown> | Record<string, unknown>[]): Promise<T | T[]> {
  const rows = await request<T[]>(encodeURIComponent(table), {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values),
  });
  if (!rows[0]) throw new Error("Supabase insert returned no row.");
  return Array.isArray(values) ? rows : rows[0];
}

export async function dbUpdate<T>(table: string, filters: Record<string, Filter>, values: Record<string, unknown>) {
  if (!Object.keys(filters).length) throw new Error("Update requires a record filter.");
  const params = new URLSearchParams();
  for (const [column, value] of Object.entries(filters)) {
    // Only the refund claim can request a multi-state match. Browser values
    // and identifiers are always treated as literals.
    const claim = table === "registration_payment_orders" && column === "status" && value === "in.(CREATED,FAILED)";
    params.set(column, claim ? value : filterValue(value));
  }
  const rows = await request<T[]>(`${encodeURIComponent(table)}?${params}`, {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify(values),
  });
  return rows;
}

export async function dbUpsert<T>(table: string, values: Record<string, unknown> | Record<string, unknown>[], conflictColumns: string[]) {
  const params = new URLSearchParams({ on_conflict: conflictColumns.join(",") });
  const rows = await request<T[]>(`${encodeURIComponent(table)}?${params}`, {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=representation" },
    body: JSON.stringify(values),
  });
  return rows;
}

export async function dbDelete(table: string, filters: Record<string, Filter>) {
  const params = new URLSearchParams();
  for (const [column, value] of Object.entries(filters)) params.set(column, filterValue(value));
  await request<void>(`${encodeURIComponent(table)}?${params}`, { method: "DELETE" });
}

export async function dbRpc<T>(name: string, args: Record<string, unknown>) {
  const rows = await request<T>(`rpc/${encodeURIComponent(name)}`, { method: "POST", body: JSON.stringify(args) });
  return rows;
}

export async function dbCount(table: string, filters: Record<string, Filter> = {}) {
  const params = new URLSearchParams({ select: "id" });
  for (const [column, value] of Object.entries(filters)) params.set(column, filterValue(value));
  const { url, key } = configuration();
  const response = await monitoredFetch(`${url}/rest/v1/${encodeURIComponent(table)}?${params}`, {
    headers: { ...supabaseHeaders(key), Prefer: "count=exact", Range: "0-0" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Supabase count request failed (${response.status}).`);
  const contentRange = response.headers.get("content-range");
  const count = contentRange?.split("/")[1];
  if (!count || !/^\d+$/.test(count) || !Number.isSafeInteger(Number(count))) {
    throw new Error("Database count unavailable.");
  }
  return Number(count);
}

export function dbEq(value: Filter) {
  return filterValue(value);
}

export function dbIn(values: Array<string | number>) {
  const items = values.map((value) => `"${String(value).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`);
  return `in.(${items.join(",")})`;
}
