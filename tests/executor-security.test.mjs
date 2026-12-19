import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import { once } from "node:events";

const token = "executor-test-token-0123456789";
let child;
let baseUrl;
let port;

async function freePort() {
  const server = net.createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const value = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return value;
}

before(async () => {
  port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["server.js"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, PORT: String(port), EXEC_TOKEN: token },
    stdio: ["ignore", "pipe", "pipe"]
  });
  let lastError;
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error("Executor exited during startup");
    try {
      const response = await fetch(baseUrl + "/health");
      if (response.ok) return;
    } catch (error) { lastError = error; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  child.kill("SIGKILL");
  throw new Error("Executor did not become healthy: " + String(lastError));
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill("SIGTERM");
    await Promise.race([once(child, "exit"), new Promise(resolve => setTimeout(resolve, 2000))]);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
});

const auth = { Authorization: `Bearer ${token}` };

test("public health endpoint exposes only a minimal readiness result", async () => {
  const response = await fetch(baseUrl + "/health");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
});

test("planner PDF endpoint rejects missing credentials", async () => {
  const response = await fetch(baseUrl + "/planner-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "برنامه", events: [] })
  });
  assert.equal(response.status, 401);
});

test("planner PDF endpoint returns a Persian PDF for authenticated requests", async () => {
  const response = await fetch(baseUrl + "/planner-pdf", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({
      title: "برنامه هفتگی",
      subtitle: "آزمایش خروجی",
      events: [{ title: "مطالعه کتاب", start: "۱۴۰۵/۱۰/۰۱، ۱۰:۰۰", end: "۱۱:۰۰", status: "scheduled", notes: "فصل اول" }]
    })
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, 200, bytes.toString("utf8").slice(0, 1000));
  assert.match(response.headers.get("content-type") || "", /application\/pdf/);
  assert.ok(bytes.length > 500);
  assert.equal(bytes.subarray(0, 5).toString("ascii"), "%PDF-");
});

test("execution endpoint rejects missing credentials", async () => {
  const response = await fetch(baseUrl + "/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}"
  });
  assert.equal(response.status, 401);
});

test("execution endpoint requires JSON", async () => {
  const response = await fetch(baseUrl + "/run", {
    method: "POST",
    headers: { ...auth, "Content-Type": "text/plain" },
    body: "{}"
  });
  assert.equal(response.status, 415);
});

test("execution endpoint rejects malformed JSON", async () => {
  const response = await fetch(baseUrl + "/run", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: "{"
  });
  assert.equal(response.status, 400);
});

test("execution endpoint rejects non-object JSON", async () => {
  const response = await fetch(baseUrl + "/run", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: "[]"
  });
  assert.equal(response.status, 400);
});

test("oversized execution bodies are rejected without taking down the service", async () => {
  const response = await fetch(baseUrl + "/run", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: "x".repeat(300001)
  });
  assert.equal(response.status, 413);
  const health = await fetch(baseUrl + "/health");
  assert.equal(health.status, 200);
});

test("authenticated empty-code requests fail validation before spawning a process", async () => {
  const response = await fetch(baseUrl + "/run", {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ language: "python", code: "" })
  });
  assert.equal(response.status, 400);
});
