import { execFileSync } from "node:child_process";

const range = "origin/main...HEAD";
const subjects = execFileSync("git", ["log", "--format=%s", "origin/main..HEAD"], { encoding: "utf8" }).trim().split("\n");
if (subjects.length !== 1 || !/^[a-z]+(?:\([\w.-]+\))?!?: \S/.test(subjects[0])) {
  console.error("Keep one Conventional Commit in the PR. Example: docs: clarify installation");
  process.exit(1);
}
for (const args of [[range], [], ["--cached"]]) {
  execFileSync("git", ["diff", "--check", ...args], { stdio: "inherit" });
}
console.log("pr-check: ok");
