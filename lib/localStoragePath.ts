import path from "node:path";

/** Resolve a legacy local upload path without allowing it to escape uploads/. */
export function resolveLocalStoragePath(relativePath: string, cwd = process.cwd()): string {
  const root = path.resolve(cwd, "uploads");
  const target = path.resolve(cwd, relativePath);
  const relativeToRoot = path.relative(root, target);

  if (
    !relativeToRoot ||
    relativeToRoot === ".." ||
    relativeToRoot.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativeToRoot)
  ) {
    throw new Error("Legacy storage path must point to a file inside uploads/.");
  }

  return target;
}
