import assert from "node:assert/strict";
import { test } from "node:test";
import { httpApi, modsBaseUrl } from "./api.ts";
import { contentSecurityPolicy } from "./csp.ts";
import { blockerButtons, blockerTextKeys } from "./flow.ts";
import { ownHomepage } from "./homepage.ts";

test("the blockers table: buttons, the highlighted one last", () => {
  const table = {
    gameRunning: "cancel recheck*",
    foreignLoader: "cancel folder recheck*",
    unknownBuild: "anyway cancel*",
    offline: "cancel retry*",
    downloadFailed: "cancel retry*",
    attestationMissing: "github close*",
    attestationInvalid: "github close*",
    catalogMismatch: "github close*",
    releaseReplaced: "github close*",
    flagged: "anyway cancel*",
    unscanned: "anyway cancel*",
    interrupted: "close repair*",
  } as const;
  for (const [kind, expected] of Object.entries(table))
    assert.equal(
      blockerButtons(kind as keyof typeof table)
        .map((b) => b.id + (b.primary ? "*" : ""))
        .join(" "),
      expected,
      kind,
    );
  assert.equal(blockerButtons("gameRunning", false).at(-1)?.id, "continue");
});

test("the texts follow what is known about the blocker", () => {
  const unknown = { kind: "unknownBuild", build: "", digest: "x" } as const;
  assert.deepEqual(
    blockerTextKeys({ ...unknown, testedBuilds: ["0.7.21-B1194"] }),
    ["bl.build.h", "bl.build.p"],
  );
  assert.deepEqual(blockerTextKeys({ ...unknown, testedBuilds: [] }), [
    "bl.build.h",
    "bl.build.untested",
  ]);
  assert.deepEqual(blockerTextKeys({ kind: "downloadFailed" }), [
    "bl.download.h",
    "bl.download.p",
  ]);
  assert.deepEqual(blockerTextKeys({ kind: "downloadFailed", missing: true }), [
    "bl.missing.h",
    "bl.missing.p",
  ]);
});

test("a homepage only under the same owner on github.com", () => {
  const repo = "example-garage/motortown-mods";
  assert.equal(
    ownHomepage("https://github.com/Example-Garage/other", repo),
    "https://github.com/Example-Garage/other",
  );
  for (const url of [
    undefined,
    "not a url",
    "http://github.com/example-garage/x",
    "https://github.com/example-garage-evil/x",
    "https://github.com/example-garage/../someone/x",
    "https://github.com.evil.test/example-garage/x",
    "https://user@github.com/example-garage/x",
    "https://evil.test/github.com/example-garage/x",
    "javascript:alert(1)",
  ])
    assert.equal(ownHomepage(url, repo), "", String(url));
});

test("the API address can only be on this computer", () => {
  assert.equal(
    modsBaseUrl("?modsApi=http://127.0.0.1:4100"),
    "http://127.0.0.1:4100",
  );
  assert.equal(modsBaseUrl("", "http://[::1]:4100"), "http://[::1]:4100");
  assert.equal(modsBaseUrl(""), "");
  for (const value of [
    "https://evil.test",
    "http://127.0.0.1.evil.test",
    "http://127.0.0.1:1@evil.test",
    "http://192.168.1.5:80",
    "//evil.test",
  ])
    assert.equal(modsBaseUrl("", value), "", value);
});

test("requests carry the token and go to the given listener", async () => {
  const seen: [string, RequestInit][] = [];
  const api = httpApi(
    { baseUrl: "http://127.0.0.1:4100", token: "secret" },
    async (url, init) => {
      seen.push([String(url), init!]);
      return new Response(JSON.stringify({ error: "notFound" }), {
        status: 422,
      });
    },
  );
  await assert.rejects(api.addRepository("github.com/a/b"), {
    code: "notFound",
    status: 422,
  });
  assert.equal(seen[0][0], "http://127.0.0.1:4100/api/mods/repos");
  assert.deepEqual(seen[0][1].headers, {
    "X-Launcher": "secret",
    "Content-Type": "application/json",
  });
  // An image path must not be able to take the token anywhere else.
  await assert.rejects(api.image("//evil.test/x.png"), {
    code: "badImagePath",
  });
  assert.equal(seen.length, 1);
});

test("the policy lets the page reach only itself and the mods listener", () => {
  const policy = contentSecurityPolicy("http://127.0.0.1:4100");
  assert.match(policy, /default-src 'self'/);
  assert.match(policy, /connect-src 'self' http:\/\/127\.0\.0\.1:4100(;|$)/);
  assert.match(policy, /img-src 'self' data:(;|$)/);
  assert.doesNotMatch(policy, /unsafe-eval|script-src[^;]*unsafe-inline/);
});

test("no screen builds HTML from strings", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const directory = new URL(".", import.meta.url);
  for (const name of await readdir(directory, { recursive: true }))
    if (/\.(vue|ts)$/.test(name) && !name.endsWith(".test.ts"))
      assert.doesNotMatch(
        await readFile(new URL(name, directory), "utf8"),
        /v-html=|innerHTML|insertAdjacentHTML|outerHTML/,
        name,
      );
});
