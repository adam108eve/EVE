import { parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

const base = "https://lrwzfqwigfhyazevycao.supabase.co/storage/v1/";
const bucket = "eve-encrypted-recovery";
const pattern = /^eve-\d{8}-\d{6}-\d{7}\.(?:dpapi|cms)$/;
const chunkSize = 4 * 1024 * 1024;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

export async function offsite(env, name, bytes, request = fetch) {
  const key = env.EVE_STAGING_KEY;
  if (!pattern.test(name) || !key?.startsWith("sb_secret_") || key === env.SUPABASE_SERVICE_ROLE_KEY)
    throw new Error("A separate staging secret and valid snapshot name are required.");
  async function api(path, method = "GET", data, optional = false) {
    const binary = Buffer.isBuffer(data);
    const res = await request(base + path, {
      method, redirect: "error", signal: AbortSignal.timeout(60000),
      headers: { apikey: key, "Content-Type": binary ? "application/octet-stream" : "application/json" },
      body: binary ? data : JSON.stringify(data),
    });
    if (optional && [400,404].includes(res.status) && String((await res.clone().json()).statusCode) === "404") return null;
    if (!res.ok) throw new Error("Staging storage returned " + res.status);
    return res;
  }
  const info = () => api("bucket/" + bucket,"GET",undefined,true);
  if (!await info() && bytes) await api("bucket","POST",{id:bucket,name:bucket,public:false,
    file_size_limit:chunkSize,allowed_mime_types:["application/octet-stream"]});
  if ((await (await info()).json()).public !== false) throw new Error("Private bucket required");
  const path = "object/" + bucket + "/" + name;
  if (bytes) {
    if (!bytes.length || bytes.length > 256*1024*1024) throw new Error("Invalid snapshot size");
    for (let i=0; i*chunkSize<bytes.length; i++)
      await api(path + "." + i,"POST",bytes.subarray(i*chunkSize,(i+1)*chunkSize));
    await api(path + ".manifest","POST", Buffer.from(JSON.stringify({size:bytes.length,sha:hash(bytes)})));
  }
  async function bounded(response, limit) {
    const parts = [];
    let length = 0;
    for await (const part of response.body) {
      length += part.byteLength;
      if (length > limit) throw new Error("Remote object too large");
      parts.push(part);
    }
    return Buffer.concat(parts);
  }
  const {size,sha} = JSON.parse((await bounded(await api(path + ".manifest"),512)).toString());
  if (!Number.isSafeInteger(size) || size < 1 || size > 256*1024*1024) throw new Error("Invalid manifest");
  const parts = [];
  for (let i=0; i*chunkSize<size; i++) parts.push(await bounded(await api(path+"."+i),Math.min(chunkSize,size-i*chunkSize)));
  const restored = Buffer.concat(parts);
  if (restored.length !== size || hash(restored)!==sha || (bytes && !restored.equals(bytes)))
    throw new Error("Offsite verification failed");
  if (bytes) {
    const expired = [];
    for (let offset=0; ;offset+=100) {
      const rows = await (await api("object/list/"+bucket,"POST",{prefix:"",offset,limit:100,sortBy:{column:"name",order:"asc"}})).json();
      for (const row of rows) {
        const prefix = row.name.replace(/\.(manifest|\d{1,2})$/,"");
        if (prefix !== name && pattern.test(prefix) && prefix !== row.name &&
            Date.parse(row.created_at) < Date.now()-14*86400000) expired.push(row.name);
      }
      if (rows.length < 100) break;
    }
    while (expired.length) await api("object/"+bucket,"DELETE",{prefixes:expired.splice(0,100)});
  }
  return restored;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [, , mode, name] = process.argv;
    if (!["save","fetch"].includes(mode) || !pattern.test(name)) throw new Error();
    const env = parseEnv(readFileSync(".env","utf8"));
    // The trusted PowerShell wrapper supplies signed, encrypted CMS over a pipe.
    // Never accept a path to read or choose a destination for network content.
    if (mode === "save") {
      if (!name.endsWith(".cms")) throw new Error();
      const chunks = [];
      for await (const chunk of process.stdin) chunks.push(chunk);
      const bytes = Buffer.from(Buffer.concat(chunks).toString("ascii").trim(), "base64");
      if (bytes[0] !== 0x30 || !bytes.subarray(0,24).includes(Buffer.from("06092a864886f70d010702","hex"))) throw new Error();
      await offsite(env,name,bytes);
    } else {
      if (process.stdout.isTTY) throw new Error();
      process.stdout.write((await offsite(env,name)).toString("base64"));
    }
  } catch {
    console.error("Staging backup failed. Check the separate staging key, bucket privacy and available space.");
    process.exitCode=1;
  }
}
