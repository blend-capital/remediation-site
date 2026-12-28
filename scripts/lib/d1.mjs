// D1 through the wrangler CLI.
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const DATABASE = "blend-remediation";

function wrangler(args) {
  return execFileSync("npx", ["wrangler", "d1", "execute", DATABASE, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const target = (remote) => (remote ? "--remote" : "--local");

/** Runs one SELECT and returns its rows. */
export function query(sql, { remote = false } = {}) {
  const out = wrangler([target(remote), "--json", "--command", sql]);
  const parsed = JSON.parse(out.slice(out.indexOf("[")));
  if (!Array.isArray(parsed) || !parsed[0]?.success) throw new Error("wrangler d1 execute did not succeed");
  return parsed[0].results;
}

export function executeFile(path, { remote = false } = {}) {
  wrangler([target(remote), "--yes", "--file", path]);
}

/** `--name value` and bare `--flag` arguments. */
export function parseArgs(argv, known) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const kind = known[a];
    if (!kind) throw new Error(`unknown argument ${a}`);
    if (kind === "flag") out[a.slice(2)] = true;
    else {
      if (argv[i + 1] === undefined) throw new Error(`${a} needs a value`);
      out[a.slice(2)] = argv[++i];
    }
  }
  return out;
}
