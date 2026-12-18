import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { MemoryAuthStore } from "../src/auth/auth-store.js";
import { CredentialCrypto } from "../src/auth/credential-crypto.js";
import { WebDkClient, WebDkError } from "../src/integrations/webdk.js";
import { ScheduleService } from "../src/schedule/schedule-service.js";

async function remembered(scenario: "renew" | "denied" | "bad password" | "timeout" | "reject again" | "bad key") {
  const store = new MemoryAuthStore();
  const crypto = new CredentialCrypto(randomBytes(32));
  const expiresAt = Date.now() + 90_000;
  await store.set("42", {
    accessToken: "original", expiresAt,
    rememberedCredentials: crypto.encrypt("42", { email: "student@lntu.edu.ua", password: "example" }),
  });
  const calls: string[] = [];
  const client = new WebDkClient("3.00", async (url, init) => {
    const path = String(url).split("/").at(-1)!;
    calls.push(path);
    if (path === "login") {
      if (scenario === "bad password") return Response.json({}, { status: 401 });
      if (scenario === "timeout") throw new Error("timeout");
      return Response.json({ access_token: "renewed", expires_in: 3600 });
    }
    if (scenario === "denied") return Response.json({}, { status: 403 });
    if (new Headers(init?.headers).get("authorization") === "Bearer original") {
      return Response.json({ errorCode: 20700 }, { status: 400 });
    }
    if (scenario === "reject again") return Response.json({}, { status: 401 });
    return Response.json(path === "studentAnketa2" ? [{ fio: "Student" }] : []);
  });
  const service = new ScheduleService(store, client, scenario === "bad key" ? new CredentialCrypto(randomBytes(32)) : crypto);
  return { calls, store, service, expiresAt, profile: () => service.reads.run("42", token => client.getProfileSummary(token)) };
}

test("schedule and student reads share a single renewal and preserve fixed expiry", async () => {
  const fixture = await remembered("renew");
  const [profile] = await Promise.all([fixture.profile(), fixture.service.get("42", "from", "to")]);
  assert.equal(profile.name, "Student");
  assert.deepEqual(fixture.calls, ["studentAnketa2", "login", "studentAnketa2", "get"]);
  assert.equal((await fixture.store.get("42"))?.expiresAt, fixture.expiresAt);
});

for (const [scenario, kind, expectedCalls, retain] of [
  ["denied", "forbidden", 1, true],
  ["bad password", "unauthorized", 2, false],
  ["timeout", "network", 2, true],
  ["reject again", "unauthorized", 3, false],
  ["bad key", "unauthorized", 1, false],
] as const) {
  test("remembered student read: " + scenario, async () => {
    const fixture = await remembered(scenario);
    await assert.rejects(fixture.profile(), (error: unknown) => error instanceof WebDkError && error.kind === kind);
    assert.equal(fixture.calls.length, expectedCalls);
    assert.equal(Boolean(await fixture.store.get("42")), retain);
  });
}
