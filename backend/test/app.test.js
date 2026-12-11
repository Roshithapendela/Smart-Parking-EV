import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { app } from "../src/app.js";
import { spawnSync } from "node:child_process";

let server;
let baseUrl;
before(async () => {
  server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("health endpoint reports the API status", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-powered-by"), null);
  assert.equal((await response.json()).status, "ok");
});

test("unknown routes return a JSON 404", async () => {
  const response = await fetch(`${baseUrl}/api/missing`);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, "NOT_FOUND");
});

test("malformed JSON returns a safe 400", async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    method: "POST", headers: { "content-type": "application/json" }, body: "{",
  });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "INVALID_JSON");
});

test("oversized JSON returns a safe 413", async () => {
  const response = await fetch(`${baseUrl}/api/health`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ value: "x".repeat(1024 * 1024) }),
  });
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, "BODY_TOO_LARGE");
});

test("invalid port values are rejected", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", "import './src/config/environment.js'"], {
    cwd: process.cwd(), env: { ...process.env, PORT: "3000bad" }, encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /PORT must be an integer/);
});
