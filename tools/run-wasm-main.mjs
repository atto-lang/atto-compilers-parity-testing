#!/usr/bin/env node
// Runs main() of a guest and prints its result. Host functions are linked as
// stubs that throw, so an unused library import loads and a used one fails.
import { readFile } from 'node:fs/promises';

const module = await WebAssembly.compile(await readFile(process.argv[2]));
const imports = {};
for (const { module: from, name, kind } of WebAssembly.Module.imports(module)) {
  if (kind !== 'function') throw new Error(`cannot stub ${kind} import ${from}.${name}`);
  (imports[from] ??= {})[name] = () => { throw new Error(`guest called host function ${from}.${name}`); };
}
const { exports } = await WebAssembly.instantiate(module, imports);
console.log(String(exports.main()));
