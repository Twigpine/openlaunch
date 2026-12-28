import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProjectMessage, buildProjectReviewMessage, countLabel, hitSlot, isSlug, parseProjectSeen, projectToken, projectUrl, projectsModeOf, readProjectFields, sameIdentity, identityOf, slugOf, tokenParts } from "./projects.ts";

const KEY = `t/${"a".repeat(48)}.webp`;
const TOKEN = "0x" + "Ab".repeat(20);
const FORM = { name: "Paper Boat", tagline: "Send files by link", description: "For teams.\nBuilt in a week.", category: "apps", website: "https://paperboat.app", repo: "", x_handle: "", token: "", logo_key: `https://openlaunch.lol/api/launch/image/${KEY}`, banner_key: "" };

test("the switch: only the two exact words open anything", () => {
  assert.equal(projectsModeOf(" ON "), "on");
  assert.equal(projectsModeOf("invite"), "invite");
  for (const v of [undefined, "", "1", "true", "yes", "off"]) assert.equal(projectsModeOf(v), "off", String(v));
});

test("links: https on a public host name, nothing else", () => {
  assert.equal(projectUrl("https://Paperboat.app"), "https://paperboat.app/");
  assert.equal(projectUrl("https://a-b.example.co.uk/x?y=1#z"), "https://a-b.example.co.uk/x?y=1#z");
  for (const v of ["http://a.com", "javascript:alert(1)", "https://localhost", "https://127.0.0.1", "https://[::1]", "https://2130706433", "https://user:pw@a.com", "https://a.com:8080", "https://box.internal", "https://a", "a.com", "", null, `https://a.com/${"x".repeat(200)}`]) assert.equal(projectUrl(v), null, String(v));
  // a look-alike in another script shows as what it is
  assert.match(projectUrl("https://раypal.com")!, /^https:\/\/xn--/);
});

test("the form is normalized once: reading the result again changes nothing", () => {
  const r = readProjectFields({ ...FORM, name: "  Paper\u200b  Boat ✓", x_handle: "https://x.com/paperboat?s=21", token: `base:${TOKEN}` });
  assert.ok(r.ok);
  assert.equal(r.value.name, "Paper Boat");
  assert.equal(r.value.x_handle, "paperboat");
  assert.equal(r.value.token, `base:${TOKEN.toLowerCase()}`);
  assert.equal(r.value.logo_key, KEY);
  assert.equal(r.value.description, FORM.description);
  assert.deepEqual(readProjectFields(r.value), r, "the server reads what the browser signed");
});

test("the form refuses what a page must not show", () => {
  const bad = (over: Record<string, unknown>, why: RegExp) => {
    const r = readProjectFields({ ...FORM, ...over });
    assert.ok(!r.ok, JSON.stringify(over));
    assert.match(r.error, why);
  };
  bad({ name: " " }, /name/);
  bad({ name: "Verified Boat" }, /verified/);
  bad({ tagline: "" }, /one-liner/);
  bad({ description: "<script>x" }, /HTML/);
  bad({ category: "casino" }, /category/);
  bad({ website: "http://a.com" }, /website/);
  bad({ repo: "javascript:1" }, /source/);
  bad({ x_handle: "not a handle" }, /x:/);
  bad({ token: "base:0x12" }, /token/);
  bad({ logo_key: "" }, /logo/);
  bad({ logo_key: "https://evil.example/logo.png" }, /logo/);
  bad({ banner_key: "https://evil.example/b.png" }, /banner/);
});

test("tokens and slugs", () => {
  assert.equal(projectToken(`mars:${TOKEN}`), null);
  assert.equal(projectToken(`base:${TOKEN}:x`), null);
  assert.deepEqual(tokenParts(`arc:${TOKEN}`), { chain: "arc", address: TOKEN.toLowerCase() });
  assert.equal(tokenParts(""), null);
  assert.equal(slugOf("Café  & Friends!"), "cafe-friends");
  assert.equal(slugOf("Submit"), "submit-project", "never a page of its own");
  assert.equal(slugOf("日本"), "");
  assert.ok(isSlug(slugOf("x".repeat(40) + " - " + "y".repeat(40))));
  for (const v of ["", "-a", "a--b", "A", "a/b", "../a", 5]) assert.equal(isSlug(v), false, String(v));
});

test("a live project's name, links and token are what a review covers", () => {
  const r = readProjectFields(FORM);
  assert.ok(r.ok);
  const a = identityOf(r.value);
  assert.ok(sameIdentity(a, identityOf({ ...r.value, tagline: "new" } as never)));
  for (const k of ["name", "website", "repo", "x_handle", "token"] as const) assert.ok(!sameIdentity(a, { ...a, [k]: "changed" }), k);
});

test("the signed text covers every field, and free text cannot pass for a line above it", () => {
  const r = readProjectFields({ ...FORM, description: "Nice\nWallet: 0xdead", banner_key: KEY, repo: "https://github.com/a/b", x_handle: "boat", token: `base:${TOKEN}` });
  assert.ok(r.ok);
  const s = { wallet: TOKEN, nonce: "f".repeat(32), ts: Date.UTC(2026, 11, 24) };
  const m = buildProjectMessage({ ...s, action: "edit", slug: "paper-boat", fields: r.value });
  const f = r.value;
  const lines = { Name: f.name, "One-liner": f.tagline, Category: f.category, Website: f.website, Source: f.repo, X: f.x_handle, Token: f.token, Logo: f.logo_key, Banner: f.banner_key };
  for (const [label, value] of Object.entries(lines)) assert.ok(value && m.split("\n").includes(`${label}: ${value}`), label);
  const signer = m.indexOf(`Wallet: ${TOKEN.toLowerCase()}`);
  assert.ok(signer >= 0 && signer < m.indexOf("About: "));
  assert.ok(m.endsWith("About: Nice\nWallet: 0xdead"));
  assert.match(buildProjectReviewMessage({ ...s, decision: "approve", slug: "paper-boat", rev: 3, reason: "" }), /Decision: approve\nProject: paper-boat\nVersion: 3\nReason: -/);
});

test("beacons and counts", () => {
  assert.deepEqual(parseProjectSeen({ kind: "click", slug: "a-b", extra: 1 }), { kind: "click", slug: "a-b" });
  for (const b of [null, {}, { kind: "buy", slug: "a" }, { kind: "view", slug: "A B" }]) assert.equal(parseProjectSeen(b), null);
  const t = Date.UTC(2026, 11, 24, 13, 44, 5);
  assert.equal(hitSlot("view", t), "2026-12-24T00:00:00.000Z");
  assert.equal(hitSlot("click", t), "2026-12-24T13:30:00.000Z");
  assert.equal(countLabel(9, "view"), null);
  assert.equal(countLabel(1204, "view"), "1,204 views");
});
