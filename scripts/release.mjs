// `pnpm release <x.y.z> ["what changes"]`: writes the version where it lives
// (package.json, which tauri.conf.json reads, and the Rust crate), commits it and
// tags it. The tag's message is the release notes vity shows before it updates.
// Nothing is pushed: `git push --follow-tags` starts the release build.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const fail = (message) => {
  console.error(message);
  process.exit(1);
};
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

const [version, notes] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) fail('Usage: pnpm release <x.y.z> ["what changes"]');
if (git("status", "--porcelain")) fail("Commit or set aside your changes first: the release commit holds the version alone.");
if (git("tag", "--list", `v${version}`)) fail(`v${version} already exists.`);

const current = JSON.parse(readFileSync("package.json", "utf8")).version;
const parts = (v) => v.split(".").map(Number);
const newer = parts(version).reduce((cmp, n, i) => cmp || Math.sign(n - parts(current)[i]), 0) > 0;
if (!newer) fail(`${version} is not after the current version, ${current}.`);

/** Puts `to` in place of the one match of `pattern` in `file`. */
function replaceOnce(file, pattern, to) {
  const text = readFileSync(file, "utf8");
  if ((text.match(new RegExp(pattern, `${pattern.flags}g`)) ?? []).length !== 1) fail(`${file}: version not found once by ${pattern}`);
  writeFileSync(file, text.replace(pattern, to));
}
replaceOnce("package.json", /"version": "[^"]+"/, `"version": "${version}"`);
replaceOnce("src-tauri/Cargo.toml", /^version = "[^"]+"/m, `version = "${version}"`);
replaceOnce("src-tauri/Cargo.lock", /(\[\[package\]\]\r?\nname = "vity"\r?\nversion = )"[^"]+"/, `$1"${version}"`);

git("add", "package.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock");
git("commit", "-m", `chore(release): v${version}`);
git("tag", "-a", `v${version}`, "-m", notes?.trim() || `vity ${version}`);
console.log(`v${version} committed and tagged. Push it with: git push --follow-tags`);
