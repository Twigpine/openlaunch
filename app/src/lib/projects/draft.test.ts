import { test } from "node:test";
import assert from "node:assert/strict";
import { applyUpload, newDraft, nextOwner } from "./draft.ts";

test("an upload changes only the draft it started under", () => {
  const a = newDraft({ name: "A" });
  const b = newDraft({ name: "B", logo_key: "b.webp" });
  assert.notEqual(a.gen, b.gen);
  assert.equal(applyUpload(a, a.gen, { logo_key: "a.webp" }).logo_key, "a.webp");
  assert.equal(applyUpload(b, a.gen, { logo_key: "a.webp", logo_busy: false }), b);
});

test("connecting keeps the draft; another wallet starts afresh", () => {
  const none = { wallet: null, key: 0 };
  const a = nextOwner(none, "0xa");
  assert.deepEqual(a, { wallet: "0xa", key: 0 });
  assert.equal(nextOwner(a, undefined), a, "a disconnect alone clears nothing");
  assert.equal(nextOwner(a, "0xa"), a);
  assert.deepEqual(nextOwner(a, "0xb"), { wallet: "0xb", key: 1 });
});
