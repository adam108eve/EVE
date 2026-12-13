import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { resolveLocalStoragePath } from "../../lib/localStoragePath.ts";

test("allows files under the legacy uploads directory", () => {
  const cwd = path.resolve("test-project");
  assert.equal(
    resolveLocalStoragePath(path.join("uploads", "hackathon", "submission.zip"), cwd),
    path.join(cwd, "uploads", "hackathon", "submission.zip")
  );
});

test("rejects paths that escape uploads or point at the uploads directory", () => {
  const cwd = path.resolve("test-project");
  assert.throws(() => resolveLocalStoragePath(path.join("uploads", "..", "secret.txt"), cwd));
  assert.throws(() => resolveLocalStoragePath(path.join("..", "secret.txt"), cwd));
  assert.throws(() => resolveLocalStoragePath("uploads", cwd));
});
