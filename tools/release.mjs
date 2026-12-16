#!/usr/bin/env node
/**
 * Publishes the built library for jsDelivr: `npm run release` (add `-- --push` to push the tag).
 *
 * dist/ is git-ignored, so branches never carry build output. This script builds, then makes ONE extra commit
 * on top of HEAD that contains dist/ and tags it `v<package.json version>`. It works on a temporary git index,
 * so the working tree, the current branch and its history stay untouched. jsDelivr then serves
 *   https://cdn.jsdelivr.net/gh/<owner>/<repo>@v<version>/dist/allinone3d.js
 */
import { execFileSync, execSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";

const push = process.argv.includes("--push");
const git = (args, env = process.env) => execFileSync("git", args, { encoding: "utf8", env }).trim();
const fail = (msg) => {
  console.error(`release: ${msg}`);
  process.exit(1);
};

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const tag = `v${version}`;

if (git(["status", "--porcelain", "--untracked-files=no"])) fail("commit or stash your changes first");
if (git(["tag", "--list", tag])) fail(`tag ${tag} already exists; raise the version in package.json`);
if (push && git(["ls-remote", "--tags", "origin", `refs/tags/${tag}`]))
  fail(`tag ${tag} already exists on origin; raise the version in package.json`);

console.log(`release: building ${tag}…`);
// one command string: npm is a .cmd script on Windows and needs a shell; no user input is involved
execSync("npm run build", { stdio: "inherit" });
if (!existsSync("dist/allinone3d.js")) fail("build did not produce dist/allinone3d.js");

// HEAD's tree + dist/, written through a throw-away index
const index = git(["rev-parse", "--git-path", "release-index"]);
const env = { ...process.env, GIT_INDEX_FILE: index };
try {
  git(["read-tree", "HEAD"], env);
  git(["add", "--force", "dist"], env);
  const tree = git(["write-tree"], env);
  const commit = git(["commit-tree", tree, "-p", "HEAD", "-m", `release ${tag} (with built dist/)`]);
  git(["tag", "-a", tag, commit, "-m", tag]);
} finally {
  rmSync(index, { force: true });
}
console.log(`release: tagged ${tag}`);

if (push) {
  execFileSync("git", ["push", "origin", tag], { stdio: "inherit" });
  const remote = git(["remote", "get-url", "origin"]);
  const repo = /github\.com[:/](.+?)(\.git)?$/.exec(remote)?.[1] ?? "<owner>/<repo>";
  const base = `https://cdn.jsdelivr.net/gh/${repo}@${tag}/dist`;
  // jsDelivr can cache a 404 for a file requested while the tag was still arriving: purge, then check
  for (const file of ["allinone3d.js", "allinone3d.iife.js"]) {
    // a CDN that does not answer must not hang the release
    const signal = () => AbortSignal.timeout(20_000);
    await fetch(`https://purge.jsdelivr.net/gh/${repo}@${tag}/dist/${file}`, { signal: signal() })
      .then((r) => r.body?.cancel())
      .catch(() => undefined);
    const res = await fetch(`${base}/${file}`, { signal: signal() }).catch(() => null);
    await res?.body?.cancel(); // an unread body keeps the connection (and the process) alive
    console.log(`release: ${res?.ok ? "ok " : "NOT YET AVAILABLE "} ${base}/${file}`);
  }
  console.log(`\nES module (viewer + editor):\n  ${base}/allinone3d.js`);
  console.log(`Classic <script> (viewer only):\n  ${base}/allinone3d.iife.js`);
} else {
  console.log(`release: push it with  git push origin ${tag}`);
}
