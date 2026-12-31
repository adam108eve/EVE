import { parseEnv } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { basename } from "node:path";
import { createHash } from "node:crypto";

const base = "https://lrwzfqwigfhyazevycao.supabase.co/storage/v1/";
const bucket = "eve-encrypted-recovery";
const pattern = /^eve-\d{8}-\d{6}-\d{7}\.dpapi$/;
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
  const {size,sha} = await (await api(path + ".manifest")).json();
  if (!Number.isSafeInteger(size) || size < 1 || size > 256*1024*1024) throw new Error("Invalid manifest");
  const parts = [];
  for (let i=0; i*chunkSize<size; i++) parts.push(Buffer.from(await (await api(path+"."+i)).arrayBuffer()));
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
    const [, , mode, file] = process.argv;
    if (!["save","fetch"].includes(mode)) throw new Error();
    const env = parseEnv(readFileSync(".env","utf8"));
    const data = await offsite(env,basename(file),mode === "save" ? readFileSync(file) : undefined);
    if (mode === "fetch") writeFileSync(file,data,{flag:"wx"});
    console.log("Encrypted staging copy verified.");
  } catch {
    console.error("Staging backup failed. Check the separate staging key, bucket privacy and available space.");
    process.exitCode=1;
  }
}
