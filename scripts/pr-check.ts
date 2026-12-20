import { execFileSync } from "node:child_process";

const base = process.argv[2] ?? "origin/main";
try {
  execFileSync("git", ["rev-parse", "--verify", "--quiet", `${base}^{commit}`], { stdio: "ignore" });
} catch {
  console.error(`Base ref ${base} not found. Fetch it first. From a fork: git fetch upstream, then bun run pr:check upstream/main`);
  process.exit(1);
}
const subjects = execFileSync("git", ["log", "--format=%s", `${base}..HEAD`], { encoding: "utf8" }).trim().split("\n");
if (subjects.length !== 1 || !/^[a-z]+(?:\([\w.-]+\))?!?: \S/.test(subjects[0])) {
  console.error(`Keep one Conventional Commit in the PR against ${base}. Example: docs: clarify installation`);
  process.exit(1);
}
for (const args of [[`${base}...HEAD`], [], ["--cached"]]) {
  execFileSync("git", ["diff", "--check", ...args], { stdio: "inherit" });
}
console.log("pr-check: ok");
