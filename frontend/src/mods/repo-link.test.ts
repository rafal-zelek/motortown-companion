import assert from "node:assert/strict";
import { test } from "node:test";
import { parseRepoLink } from "./repo-link.ts";

test("accepted links", () => {
  for (const link of [
    "github.com/a/b",
    "https://github.com/a/b",
    "http://www.github.com/a/b/",
    "  https://github.com/A/B.git ",
    "github.com/a/b/tree/main/mod",
    "github.com/a/b?tab=readme",
    "github.com/a/b#install",
  ])
    assert.equal(parseRepoLink(link), "a/b", link);
  assert.equal(parseRepoLink("github.com/a/b.c_d-e"), "a/b.c_d-e");
});

test("rejected links", () => {
  for (const link of [
    "",
    "not-a-link",
    "a/b",
    "github.com/a",
    "https://example.com/cool-mods",
    "https://github.com.example.com/a/b",
    "https://example.com/github.com/a/b",
    "https://user@github.com/a/b",
    "github.com/-a/b",
    "github.com/a/..",
    "github.com/a/b c",
  ])
    assert.equal(parseRepoLink(link), "", link);
});
