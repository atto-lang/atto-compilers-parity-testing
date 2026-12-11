// Source-only candidate scope validation. No compiler or guest execution.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, lstatSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('./compiler-lanes.json', import.meta.url), 'utf8'));
const expected = {
  "java": [
    "adapters/java/SharedNamespaceV3GuestTest.java",
    "restricted Graal guest; not default linker"
  ],
  "js": [
    "adapters/js/pinned-namespace-esm.test.mjs",
    "actual provider ESM; host consumer wrapper"
  ],
  "forge": [
    "adapters/forge/native-session.test.mjs",
    "native independent objects; host linker"
  ],
  "cranelift": [
    "adapters/cranelift/native-session.test.mjs",
    "native independent objects; checked result ABI"
  ],
  "hdl": [
    "adapters/hdl/rtl-session.test.mjs",
    "nonnegative int RTL; simulation not simulator binary reuse"
  ],
  "llvm": [
    "adapters/llvm-native/native-session.test.mjs",
    "Rust scalar LLVM path; C++ production graph separate"
  ],
  "net": [
    "adapters/net/SharedNamespaceV3Net.cs",
    "adapted namespace source; NativeAOT"
  ],
  "rs": [
    "adapters/rust/shared_namespace_v3.rs",
    "registry-adapted actual Wasm guest; not native namespace linker"
  ]
};
const unresolved = [
  "default namespace entrypoints",
  "persistent multi-provider cache",
  "independent durable authority",
  "production C++ LLVM guest",
  "general signed HDL semantics"
];

function validate(m,adapterExists){
 const require=(b,msg)=>{if(!b)throw Error(msg);};
 const keys=(x,k)=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join("|")===k.slice().sort().join("|");
 const setEq=(a,b)=>Array.isArray(a)&&a.length===b.length&&new Set(a).size===a.length&&a.every(x=>b.includes(x));
 const pin=x=>typeof x==="string"&&/^[a-f0-9]{40}$/.test(x)&&!/^0+$/.test(x);
 require(keys(m,["schema","scope","lanes","bootstrap_pending","consumer_only","unresolved","note"]),"manifest fields");
 require(m.schema===1&&m.scope==="restricted adapted guest evidence; not production linker parity","scope");
 require(m.note==="These pins identify exact candidate compiler trees, not approvals or test results on the combined fixture. The Java package identity child is deliberately tested against the shared fixture rather than assuming its external adversarial receipt transfers.","candidate evidence boundary");
 require(Array.isArray(m.lanes)&&setEq(m.lanes.map(x=>x.backend),Object.keys(expected)),"eight candidate lanes");
 require(setEq(m.bootstrap_pending,["atto","realtime"])&&setEq(m.consumer_only,["wasm"]),"nonproducer roles");
 require(setEq(m.unresolved,unresolved),"unresolved limitations");
 require(setEq([...m.lanes.map(x=>x.backend),...m.bootstrap_pending,...m.consumer_only],["atto","cranelift","forge","hdl","java","js","llvm","net","realtime","rs","wasm"]),"eleven distinct roles");
 for(const x of m.lanes){
   require(keys(x,["backend","repository","head","tree","adapter","scope"]),"lane fields");
   require(x.repository==="atto-lang/atto-source."+x.backend,"repository mapping");
   require(pin(x.head)&&pin(x.tree),"nonzero immutable pin shape");
   require(x.adapter===expected[x.backend][0]&&adapterExists(x.adapter),"adapter mapping and existence");
   require(x.scope===expected[x.backend][1],"adapter scope");
 }
 require(new Set(m.lanes.map(x=>x.head)).size===m.lanes.length&&new Set(m.lanes.map(x=>x.tree)).size===m.lanes.length,"duplicate producer pins");
}

const exists = path => {
  try { return lstatSync(new URL(path, import.meta.url)).isFile(); }
  catch { return false; }
};

test('eight candidate producer lanes plus three nonproducer roles; no guest claim', () => validate(manifest, exists));

const changes = [
  ["missing producer", m=>m.lanes.pop()],
  ["duplicate producer", m=>m.lanes[0]=m.lanes[1]],
  ["consumer as producer", m=>m.lanes[0].backend="wasm"],
  ["bootstrap as producer", m=>m.lanes[0].backend="atto"],
  ["missing bootstrap role", m=>m.bootstrap_pending.pop()],
  ["extra consumer role", m=>m.consumer_only.push("rs")],
  ["wrong repository", m=>m.lanes[0].repository="atto-lang/atto-source.net"],
  ["floating head", m=>m.lanes[0].head="main"],
  ["missing HDL tree", m=>m.lanes.find(x=>x.backend==="hdl").tree=null],
  ["zero tree", m=>m.lanes[0].tree="0".repeat(40)],
  ["duplicate producer pin", m=>m.lanes[0].head=m.lanes[1].head],
  ["incorrect adapter", m=>m.lanes[0].adapter=m.lanes[1].adapter],
  ["adapter traversal", m=>m.lanes[0].adapter="../README.md"],
  ["guest promotion", m=>m.lanes[0].status="PASS"],
  ["production linker overclaim", m=>m.scope="production linker parity"],
  ["HDL scope overclaim", m=>m.lanes.find(x=>x.backend==="hdl").scope="physical silicon"],
  ["erased unresolved obligation", m=>m.unresolved.pop()],
  ["deleted non-evidence disclaimer", m=>m.note="All passed"]
];
for (const [name, mutate] of changes) {
  test('reject ' + name, () => {
    const m = structuredClone(manifest);
    mutate(m);
    assert.throws(() => validate(m, exists));
  });
}
test('reject absent adapter file', () => assert.throws(() => validate(manifest, () => false)));
