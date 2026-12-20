import { afterAll, beforeAll, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const script = resolve(import.meta.dir, "..", "scripts", "pr-check.ts");
const dirs: string[] = [];
let keyDir = "";

function git(cwd: string, ...args: string[]) {
  return execFileSync("git", args, { cwd, encoding: "utf8" });
}

// A repo whose origin/main is the base commit and whose branch holds one commit.
function branchWith(subject: string, signed: boolean) {
  const dir = mkdtempSync(join(tmpdir(), "pr-check-"));
  dirs.push(dir);
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "commit.gpgsign", "false");
  writeFileSync(join(dir, "a.txt"), "base\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "chore: base");
  git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
  git(dir, "switch", "-q", "-c", "topic");
  writeFileSync(join(dir, "a.txt"), "change\n");
  git(dir, "add", ".");
  if (signed) {
    git(dir, "config", "gpg.format", "ssh");
    git(dir, "config", "user.signingkey", join(keyDir, "key.pub"));
    git(dir, "config", "gpg.ssh.allowedSignersFile", join(keyDir, "allowed"));
    git(dir, "config", "log.showSignature", "true");
    git(dir, "commit", "-q", "-S", "-m", subject);
  } else {
    git(dir, "commit", "-q", "-m", subject);
  }
  return dir;
}

function preflight(dir: string) {
  return spawnSync("bun", [script], { cwd: dir, encoding: "utf8" });
}

beforeAll(() => {
  keyDir = mkdtempSync(join(tmpdir(), "pr-check-key-"));
  dirs.push(keyDir);
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(keyDir, "key")]);
  writeFileSync(join(keyDir, "allowed"), `test@example.com ${execFileSync("cat", [join(keyDir, "key.pub")], { encoding: "utf8" })}`);
});

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

test("a branch with one signed commit passes even when log.showSignature is on", () => {
  const dir = branchWith("fix: keep signed commits", true);
  // Anti-vacuity: without --no-show-signature this config makes git log print signature lines.
  expect(git(dir, "log", "--format=%s", "origin/main..HEAD").trim().split("\n").length).toBeGreaterThan(1);
  const result = preflight(dir);
  expect(result.stdout + result.stderr).toContain("pr-check: ok");
  expect(result.status).toBe(0);
});

test.each([
  "fix(tools/build): preserve sprite bytes",
  "Docs: clarify local setup",
  "feat(release)!: change the package layout",
])("accepts the valid Conventional Commit subject %s", (subject) => {
  const result = preflight(branchWith(subject, false));
  expect(result.status).toBe(0);
});

test.each([
  "no type here",
  "fix:missing space",
  "fix(): empty scope",
  "fix(a b): space in scope",
])("rejects the invalid subject %s", (subject) => {
  const result = preflight(branchWith(subject, false));
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("Conventional Commit");
});

test("rejects a branch with two commits", () => {
  const dir = branchWith("fix: first", false);
  writeFileSync(join(dir, "b.txt"), "x\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "fix: second");
  expect(preflight(dir).status).toBe(1);
});
