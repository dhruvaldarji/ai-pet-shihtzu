import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "..", "scripts", "pr-check.ts");
let root: string;

function git(...args: string[]) {
  const result = Bun.spawnSync(["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.test", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.toString()}`);
}

async function commit(file: string, text: string, message: string) {
  await writeFile(join(root, file), text);
  git("add", file);
  git("commit", "-q", "-m", message);
}

function check(...args: string[]) {
  const result = Bun.spawnSync(["bun", script, ...args], { cwd: root, stdout: "pipe", stderr: "pipe" });
  return { code: result.exitCode, out: result.stdout.toString() + result.stderr.toString() };
}

// Fork layout: upstream/main is ahead of the fork's stale origin/main by one merged commit (A).
// The branch is based on upstream/main and adds one commit (B).
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "pr-check-"));
  git("init", "-q", "-b", "main");
  await commit("base.txt", "base\n", "chore: base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  await commit("merged.txt", "merged\n", "feat: already merged upstream");
  git("update-ref", "refs/remotes/upstream/main", "HEAD");
  git("switch", "-q", "-c", "contrib");
  await commit("change.txt", "change\n", "fix: contributor change");
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

test("a stale fork origin counts the merged upstream commit and fails by default", () => {
  const result = check();
  expect(result.code).toBe(1);
  expect(result.out).toContain("Keep one Conventional Commit");
});

test("the fetched upstream base passes for a one-commit branch", () => {
  const result = check("upstream/main");
  expect(result.code).toBe(0);
  expect(result.out).toContain("pr-check: ok");
});

test("the chosen base still rejects a second commit", async () => {
  await commit("extra.txt", "extra\n", "fix: second commit");
  const result = check("upstream/main");
  expect(result.code).toBe(1);
  expect(result.out).toContain("against upstream/main");
  git("reset", "-q", "--hard", "HEAD~1");
});

test("the chosen base still rejects trailing whitespace in the PR range", async () => {
  await commit("space.txt", "trailing \n", "fix: whitespace");
  git("reset", "-q", "--soft", "upstream/main");
  git("commit", "-q", "-m", "fix: contributor change");
  const result = check("upstream/main");
  expect(result.code).not.toBe(0);
  expect(result.out).toContain("trailing whitespace");
});

test("a missing base ref explains how to fetch it", () => {
  const result = check("nope/main");
  expect(result.code).toBe(1);
  expect(result.out).toContain("git fetch upstream");
});
