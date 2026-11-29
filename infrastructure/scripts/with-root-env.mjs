#!/usr/bin/env node
// Runs a command with the repository-root .env loaded into its environment.
//
//   node ../../infrastructure/scripts/with-root-env.mjs <command> [args...]
//
// Why a wrapper: the monorepo keeps a single .env at the root. Next.js only reads
// env files from its own directory, and Node's --env-file flag is rejected when Next
// forwards it to build workers through NODE_OPTIONS. Variables already set in the
// real environment win over the file, matching dotenv/Next semantics.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const envFile = path.join(root, ".env");

const env = { ...process.env };
if (existsSync(envFile)) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync(envFile, "utf8")))) {
    if (env[key] === undefined) env[key] = value;
  }
}

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("usage: with-root-env.mjs <command> [args...]");
  process.exit(2);
}

// Run through the shell so npm-installed .cmd shims resolve on Windows. The command is passed
// as one pre-quoted string (not command + args), which is what Node requires with shell: true.
const quote = (a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : JSON.stringify(a));
const child = spawn([command, ...args].map(quote).join(" "), {
  stdio: "inherit",
  env,
  shell: true,
});
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code, signal) => process.exit(signal ? 1 : (code ?? 1)));
