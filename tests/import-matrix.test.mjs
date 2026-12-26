// Tests the runner with fake compilers; says nothing about real ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import cases, { treeDigest } from '../fixtures/import-matrix-v1/cases.mjs';
import { BAD, classify, runMatrix, settle } from '../tools/import-matrix.mjs';

const byId = new Map(cases.map((c) => [c.id, c]));

test('every rejected case has an accepted control', () => {
  assert.equal(byId.size, cases.length);
  for (const c of cases) {
    assert.ok(c.files[c.entry], c.id);
    if (c.expect === 'reject') assert.equal(byId.get(c.control)?.expect, 'run', `${c.id} -> ${c.control}`);
    else assert.equal(c.control, undefined, c.id);
  }
});

test('outcomes are classified', () => {
  const run = { expect: 'run' }, reject = { expect: 'reject' };
  assert.equal(classify(run, { status: 'ran', value: '42' }), 'pass');
  assert.equal(classify(run, { status: 'ran', value: '21' }), 'wrong-result');
  assert.equal(classify(run, { status: 'rejected' }), 'unsupported');
  assert.equal(classify(reject, { status: 'rejected' }), 'pass');
  assert.equal(classify(reject, { status: 'rejected', artifact: true }), 'artifact-after-reject');
  assert.equal(classify(reject, { status: 'ran', value: '42' }), 'wrongly-accepted');
  for (const e of [run, reject]) for (const s of ['crash', 'timeout']) assert.equal(classify(e, { status: s }), s);
});

test('a rejection without a working control proves nothing', () => {
  const list = [{ id: 'good' }, { id: 'bad', control: 'good' }];
  const settled = (good, bad) => settle(list, new Map([['good', good], ['bad', bad]])).get('bad');
  assert.equal(settled('pass', 'pass'), 'pass');
  assert.equal(settled('unsupported', 'pass'), 'inconclusive');
  assert.equal(settled('unsupported', 'wrongly-accepted'), 'wrongly-accepted');
});

const some = cases.filter((c) => ['relative/fnc', 'relative/missing-file', 'relative/symlink-escape'].includes(c.id));
const outcomes = async (compiler) => Object.fromEntries([...(await runMatrix([{ name: 'fake', ...compiler }], some)).get('fake')]
  .map(([id, r]) => [id, r.outcome]));

test('a compiler that rejects everything earns no passes', async () => {
  assert.deepEqual(new Set(Object.values(await outcomes({ steps: [['sh', '-c', 'exit 1']] }))), new Set(['unsupported', 'inconclusive']));
});

test('a compiler that accepts everything is caught', async () => {
  const found = await outcomes({ steps: [['sh', '-c', 'echo 42']] });
  assert.equal(found['relative/fnc'], 'pass');
  assert.equal(found['relative/missing-file'], 'wrongly-accepted');
});

test('a missing compiler and a bad artifact are failures, not gaps', async () => {
  for (const steps of [[['/no/such/compiler']], [['true'], ['false']]]) {
    assert.ok(Object.values(await outcomes({ steps })).every((o) => BAD.has(o)));
  }
});

test('the locked cases use the tree digest of the spec', () => {
  // The vector in atto-spec conformance/package-dependencies-v1.json.
  assert.equal(treeDigest({
    'src/lib.atto': 'pub fnc one(): int { return 1; }\n',
    '.atto.pkg.toml': '[package]\nname = "@acme/net/http"\nversion = "1.4.2"\n',
    'src-x.atto': '',
  }), '9bc47db30d91885316588834fd9731f5fe13cbd92344ca55af168bf1c345880e');
});
