// The canonicalize copies outside the SDKs and an array slot with no JSON value: the playground
// (playground/js/core/hash.js) and the scaffold templates (templates/{langchain,openai}/index.js and their copies in
// packages/create-{langchain,openai}/template/). JSON.stringify writes a hole, an undefined, a function and a symbol
// in an array as null, and leaves out an object member with any of the last three; each copy must write the same, so
// that a receiver that parses the value gets the sender's hash. A value with no such slot or member must keep the
// bytes it had: each copy is compared with the function as it was.
// Runs in Node, no network: a template is a program that calls a model when imported, so its canonicalize, the only
// one its text defines, is read from the source text.
//
//   node --test tools/demo-canonicalize.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const ROOT = new URL("../", import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, ROOT), "utf8");
/** A template and the copy that `npm create @dcp-ai/<name>` scaffolds. */
const PAIRS = ["langchain", "openai"].map((n) => [`templates/${n}/index.js`, `packages/create-${n}/template/index.js`]);

function fromSource(p) {
  const text = read(p);
  assert.equal(text.split("function canonicalize(").length - 1, 1, `${p}: one function canonicalize`);
  const m = /^function canonicalize\(obj\) \{\n(?:.*\n)*?\}\n/m.exec(text);
  assert.ok(m, `${p}: function canonicalize(obj) not found`);
  return new Function(`${m[0]}return canonicalize;`)();
}

const COPIES = [
  ["playground/js/core/hash.js", (await import(new URL("playground/js/core/hash.js", ROOT).href)).canonicalize],
  ...PAIRS.flat().map((p) => [p, fromSource(p)]),
];

/** The function as it was before the change: its bytes for a value with no such slot are the reference. */
function before(obj) {
  if (obj === null || typeof obj !== "object") return JSON.stringify(obj);
  if (Array.isArray(obj)) return "[" + obj.map(before).join(",") + "]";
  const sorted = Object.keys(obj).sort();
  return "{" + sorted.map((k) => JSON.stringify(k) + ":" + before(obj[k])).join(",") + "}";
}

/* eslint-disable no-sparse-arrays */
const SLOTS = [
  ["a hole between elements", [1, , 3], "[1,null,3]"],
  ["an explicit undefined", [1, undefined, 3], "[1,null,3]"],
  ["a hole as the only element", [,], "[null]"],
  ["an undefined as the only element", [undefined], "[null]"],
  ["a hole at the end", [1, ,], "[1,null]"],
  ["an array of holes only", new Array(3), "[null,null,null]"],
  ["a hole in a nested array", { p: [[1, , 3]] }, '{"p":[[1,null,3]]}'],
  ["a function and a symbol", [() => 1, Symbol("s")], "[null,null]"],
];
/* eslint-enable no-sparse-arrays */

// An object member with no JSON value: JSON.stringify leaves it out.
const MEMBERS = [
  ["an undefined member", { a: undefined, b: 1 }, '{"b":1}'],
  ["an undefined member as the only one", { a: undefined }, "{}"],
  ["an undefined member between two others", { c: 3, b: undefined, a: 1 }, '{"a":1,"c":3}'],
  ["a function member", { f() {}, b: 1 }, '{"b":1}'],
  ["a symbol member", { s: Symbol("s"), b: 1 }, '{"b":1}'],
  ["an undefined member of a nested object", { o: { a: undefined, c: [] } }, '{"o":{"c":[]}}'],
  ["an undefined member of an object in an array", [{ a: undefined }, 1], "[{},1]"],
];

// Values with no such slot or member, with their bytes written out: the falsy elements, which are not null, and empty
// containers.
const KEPT = [
  ["zero, minus zero, false and the empty string", [0, -0, false, "", null, 1], '[0,0,false,"",null,1]'],
  ["falsy members of an object", { z: 0, f: false, e: "", n: null }, '{"e":"","f":false,"n":null,"z":0}'],
  ["empty containers", [[], {}, [[]], [{}], { b: {}, a: [] }], '[[],{},[[]],[{}],{"a":[],"b":{}}]'],
  [
    "sorted members and nesting",
    { b: [1, "a", null, { d: 1, c: 2 }, []], a: true },
    '{"a":true,"b":[1,"a",null,{"c":2,"d":1},[]]}',
  ],
];

// JSON values, as JSON.parse returns them or as a program builds them, compared with the function as it was.
const nested = (depth, leaf) => (depth === 0 ? leaf : [nested(depth - 1, leaf), { k: nested(depth - 1, leaf) }]);
const JSON_VALUES = [
  ...[null, true, false, 0, -0, 1, -1, 1.5, 1e21, 5e-324, Number.MAX_SAFE_INTEGER],
  ...["", "0", "null", 'q"\\\n\u2028é𝄞'],
  ...[[], {}, [[]], [{}], [null], [0], [-0], [false], [""], [[0], [false], [""], [null], []]],
  ...KEPT.map(([, value]) => value),
  { "": 0, A: [0], a: "", é: null, "\u0000": false, 10: [], 9: {} },
  Array.from({ length: 2000 }, (_, i) =>
    i % 7 === 0 ? 0 : i % 5 === 0 ? "" : i % 3 === 0 ? false : i % 11 === 0 ? null : i,
  ),
  Array.from({ length: 300 }, (_, i) => {
    return { i, empty: [], none: {}, flag: i % 2 === 0, text: i % 4 === 0 ? "" : String(i) };
  }),
  ...[0, false, "", null, [], {}].map((leaf) => nested(6, leaf)),
];

for (const [path, canonicalize] of COPIES) {
  for (const [name, value, canonical] of SLOTS) {
    test(`${path}: ${name} in an array is null`, () => {
      assert.equal(canonicalize(value), canonical);
    });
  }

  test(`${path}: an array with holes is canonicalized like its JSON round trip`, () => {
    const deleted = [1, 2, 3];
    delete deleted[1];
    const extended = [1];
    extended[3] = 4;
    for (const p of [deleted, extended, new Array(2), [undefined, "a"]]) {
      const sent = JSON.parse(JSON.stringify({ p }));
      assert.equal(canonicalize({ p }), canonicalize(sent));
      assert.deepEqual(JSON.parse(canonicalize({ p })), sent);
    }
  });

  for (const [name, value, canonical] of MEMBERS) {
    test(`${path}: ${name} is left out`, () => {
      assert.equal(canonicalize(value), canonical);
    });
  }

  test(`${path}: a value with such members is canonicalized like its JSON round trip`, () => {
    const values = [
      { a: undefined, b: [undefined, () => 1], c: { d: undefined } },
      { o: { f() {}, s: Symbol("s") }, l: [{ u: undefined, n: null }, new Array(1)] },
    ];
    for (const value of values) {
      const sent = JSON.parse(JSON.stringify(value));
      assert.equal(canonicalize(value), canonicalize(sent));
      assert.deepEqual(JSON.parse(canonicalize(value)), sent);
    }
  });

  for (const [name, value, canonical] of KEPT) {
    test(`${path}: ${name} keep their bytes`, () => {
      assert.equal(canonicalize(value), canonical);
    });
  }

  test(`${path}: a JSON value has the bytes the function gave before, alone and as an element or a member`, () => {
    for (const value of JSON_VALUES) {
      for (const v of [value, [value], [1, value, 3], { p: value }, JSON.parse(JSON.stringify({ p: [value] }))]) {
        assert.equal(canonicalize(v), before(v));
      }
    }
  });
}

for (const [template, copy] of PAIRS) {
  test(`${copy} is the text of ${template}`, () => {
    assert.ok(read(copy) === read(template), `${copy} differs from ${template}`);
  });
}
