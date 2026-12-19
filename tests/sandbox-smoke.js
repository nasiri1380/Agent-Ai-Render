"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const launcher = "/usr/local/bin/run-as-sandbox";
const docsRoot = path.join(os.tmpdir(), "agent-docs");
fs.mkdirSync(docsRoot, { recursive: true, mode: 0o711 });
fs.chmodSync(docsRoot, 0o711);

const dir = path.join(docsRoot, "smoke-" + crypto.randomBytes(6).toString("hex"));
fs.mkdirSync(dir, { mode: 0o1733 });
fs.chmodSync(dir, 0o1733);
const input = path.join(dir, "input.txt");
const output = path.join(dir, ".text.txt");
fs.writeFileSync(input, "sandbox-parser-ok", { mode: 0o644 });

const env = { PATH: process.env.PATH, HOME: os.tmpdir(), TMPDIR: os.tmpdir(), LANG: "C.UTF-8" };
const run = (args) => spawnSync(launcher, args, { encoding: "utf8", env, timeout: 10000 });

const parser = run([
  "python3", "-c",
  "import sys; data=open(sys.argv[1], encoding='utf-8').read(); open(sys.argv[2], 'w', encoding='utf-8').write(data)",
  input, output
]);
assert.equal(parser.status, 0, "sandbox parser must read the uploaded file and create its output: " + parser.stderr);
assert.equal(fs.readFileSync(output, "utf8"), "sandbox-parser-ok");

const listing = run(["python3", "-c", "import os,sys; os.listdir(sys.argv[1])", docsRoot]);
assert.notEqual(listing.status, 0, "sandbox must not list other document IDs");

const serverRead = run(["python3", "-c", "open('/app/server.js').read()"]);
assert.notEqual(serverRead.status, 0, "sandbox must not read the API server source");

const scriptRead = run(["python3", "-c", "assert open('/app/extract.py').read()"]);
assert.equal(scriptRead.status, 0, "sandbox must be able to read the trusted parser script: " + scriptRead.stderr);

fs.rmSync(docsRoot, { recursive: true, force: true });
console.log("sandbox parser permissions: ok");
