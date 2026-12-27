import test from "node:test";
import assert from "node:assert/strict";
import { parseTsr } from "../src/extract/tsr-stream.js";
import { ExtractionError } from "../src/extract/errors.js";

const SAMPLE = `<html><head><script>window.x=1</script></head><body>
<script>($_TSR.router=($R=>$R[0]={manifest:$R[1]={routes:$R[2]={__root__:$R[3]={preloads:$R[4]=["/a.js"]}}},matches:[{i:"\\u0000design\\u0000abc\\u0000design\\u0000abc\\u0000",s:"loading",l:$R[5]={id:"abc",title:'Hello \\u2014 "world"',free:!0,count:12,ok:!1,tags:["a","b"],nested:{empty:null}}}]})($R["tsr"]));</script>
</body></html>`;

test("parseTsr reads the router payload without executing page scripts", () => {
  const payload = parseTsr(SAMPLE);
  assert.equal(payload.manifest.routes.__root__.preloads[0], "/a.js");
  assert.equal(payload.matches.length, 1);
  const match = payload.matches[0];
  assert.ok(match.i.includes("design\u0000abc"));
  assert.deepEqual(match.l, {
    id: "abc",
    title: 'Hello \u2014 "world"',
    free: true,
    count: 12,
    ok: false,
    tags: ["a", "b"],
    nested: { empty: null },
  });
});

test("parseTsr handles JS void 0 serialized for undefined fields", () => {
  const html = `<script>($_TSR.router=($R=>$R[0]={matches:[{i:"x",l:$R[1]={a:void 0,b:[void 0,1]}}]})($R["tsr"]));</script>`;
  const payload = parseTsr(html);
  assert.equal(payload.matches[0].l.a, undefined);
  assert.equal(payload.matches[0].l.b[0], undefined);
  assert.equal(payload.matches[0].l.b[1], 1);
});

test("parseTsr rejects HTML without a TSR payload", () => {
  assert.throws(() => parseTsr("<html><body>nothing</body></html>"), ExtractionError);
  assert.throws(() => parseTsr(""), ExtractionError);
});
