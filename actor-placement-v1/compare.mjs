// node compare.mjs cases.json backend-a.json backend-b.json [...]
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const [file,...paths] = process.argv.slice(2)
const read = path => JSON.parse(readFileSync(path,'utf8'))
const cases = read(file)
assert.equal(Object.keys(cases).length,21)
const backends = new Set()
for (const path of paths) {
  const {backend,commit,profiles} = read(path)
  assert.match(backend,/^atto-source\.[a-z0-9-]+$/)
  assert.match(commit,/^[0-9a-f]{40}$/)
  assert(!backends.has(backend))
  backends.add(backend)
  for (const mode of ['single','multi']) {
    const results = profiles[mode]
    assert.deepEqual(Object.keys(results).sort(),Object.keys(cases).sort())
    for (const [id,{expect}] of Object.entries(cases)) {
      const row = results[id]
      const key = [backend,mode,id].join('/')
      assert.equal(row.status,'EXECUTED',key)
      assert.equal(row.observed,expect,key)
      assert.equal(typeof row.trace,'string',key)
      assert(row.trace.trim(),key)
    }
  }
}
assert(backends.size >= 2)
console.log('Reports agree with expected outcomes. Trace authenticity requires separate review.')
