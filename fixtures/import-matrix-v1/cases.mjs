import { createHash } from 'node:crypto';
// Import matrix v1. Every accepted guest returns 42 from main().
// A rejected case names a `control`: an accepted case using the same import
// form. A rejection counts only when the control runs, because a compiler that
// lacks the form rejects everything.
const lib = 'pub fnc twice(int x): int { return x + x; }\nfnc hidden(int x): int { return x; }\n';
const manifest = '[package]\nname = "fixture"\nversion = "1.0.0"\n';
const ns = (from, body = 'math.twice(21)', what = 'namespace math') =>
  `import ${what} from ${from};\npub fnc main(): int { return ${body}; }\n`;
const fnc = (from, what = 'fnc twice', body = 'twice(21)') =>
  `import ${what} from ${from};\npub fnc main(): int { return ${body}; }\n`;
const cases = [];
const add = (group, id, files, more = {}) => cases.push({ id: `${group}/${id}`, group, entry: 'src/main.atto', files, ...more });
const ok = (group, id, main, files = {}, more = {}) =>
  add(group, id, { '.atto.pkg.toml': manifest, 'src/main.atto': main, ...files }, { expect: 'run', ...more });
const no = (group, id, control, main, files = {}, more = {}) =>
  add(group, id, { '.atto.pkg.toml': manifest, 'src/main.atto': main, ...files }, { expect: 'reject', control: `${group}/${control}`, ...more });
const L = { 'src/lib.atto': lib };

// Relative files.
ok('relative', 'namespace', ns('"./lib.atto"'), L);
ok('relative', 'namespace-ns', ns('"./lib.atto"', undefined, 'ns math'), L);
ok('relative', 'namespace-default-kind', ns('"./lib.atto"', undefined, 'math'), L);
ok('relative', 'namespace-single-quotes', ns("'./lib.atto'"), L);
ok('relative', 'star', ns('"./lib.atto"', undefined, '* as math'), L);
ok('relative', 'namespace-alias', ns('"./lib.atto"', 'm.twice(21)', 'namespace math as m'),
  { 'src/lib.atto': `use namespace math;\n${lib}` });
ok('relative', 'fnc', fnc('"./lib.atto"'), L);
ok('relative', 'fnc-alias', fnc('"./lib.atto"', 'fnc twice as dbl', 'dbl(21)'), L);
ok('relative', 'fnc-list', fnc('"./lib.atto"', 'fnc twice, inc', 'inc(twice(20)) + 1'),
  { 'src/lib.atto': `${lib}pub fnc inc(int x): int { return x + 1; }\n` });
ok('relative', 'module', ns('"./lib.atto"', 'Math.twice(21)', 'module Math'),
  { 'src/lib.atto': 'define pub module Math as\n  pub fnc twice(int x): int { return x + x; }\nend\n' });
ok('relative', 'mixed-list', 'import (fnc twice, module Math) from "./lib.atto";\npub fnc main(): int { return twice(20) + Math.two(); }\n',
  { 'src/lib.atto': `${lib}define pub module Math as\n  pub fnc two(): int { return 2; }\nend\n` });
ok('relative', 'subfolder', fnc('"./deep/er/lib.atto"'), { 'src/deep/er/lib.atto': lib });
ok('relative', 'parent-folder', fnc('"../shared/lib.atto"'), { 'shared/lib.atto': lib });
ok('relative', 'dot-dot-through-symlink', fnc('"./link/../lib.atto"'), { ...L, 'far/away/x.atto': lib, 'far/lib.atto': 'pub fnc twice(int x): int { return 7; }\n' }, { symlinks: { 'src/link': '../far/away' } });
ok('relative', 'comment-before-import', `/* import fnc nope from "./nope.atto"; */\n// import fnc nope from "./nope.atto";\n${fnc('"./lib.atto"')}`, L);
ok('relative', 'multi-line-import', fnc('"./lib.atto"', 'fnc\n  twice'), L);
ok('relative', 'crlf', fnc('"./lib.atto"').replaceAll('\n', '\r\n'), { 'src/lib.atto': lib.replaceAll('\n', '\r\n') });
ok('relative', 'transitive', fnc('"./a.atto"', 'fnc go', 'go()'), {
  'src/a.atto': 'import fnc twice from "./sub/b.atto";\npub fnc go(): int { return twice(21); }\n', 'src/sub/b.atto': lib });
ok('relative', 'diamond', 'import fnc a from "./a.atto";\nimport fnc b from "./b.atto";\npub fnc main(): int { return a() + b(); }\n', {
  'src/a.atto': 'import fnc one from "./base.atto";\npub fnc a(): int { return one() + 20; }\n',
  'src/b.atto': 'import fnc one from "./base.atto";\npub fnc b(): int { return one() + 20; }\n',
  'src/base.atto': 'pub fnc one(): int { return 1; }\n' });
ok('relative', 'same-private-name', 'import fnc a from "./a.atto";\nimport fnc b from "./b.atto";\npub fnc main(): int { return a() + b(); }\n', {
  'src/a.atto': 'fnc part(): int { return 20; }\npub fnc a(): int { return part(); }\n',
  'src/b.atto': 'fnc part(): int { return 22; }\npub fnc b(): int { return part(); }\n' });
no('relative', 'private-namespace-member', 'namespace', ns('"./lib.atto"', 'math.hidden(42)'), L);
no('relative', 'missing-namespace-member', 'namespace', ns('"./lib.atto"', 'math.absent(42)'), L);
no('relative', 'private-fnc', 'fnc', fnc('"./lib.atto"', 'fnc hidden', 'hidden(42)'), L);
no('relative', 'missing-fnc', 'fnc', fnc('"./lib.atto"', 'fnc absent', 'absent(42)'), L);
no('relative', 'missing-file', 'fnc', fnc('"./absent.atto"'), L);
no('relative', 'unused-missing-file', 'fnc', `import fnc nope from "./absent.atto";\n${fnc('"./lib.atto"')}`, L);
no('relative', 'unused-missing-member', 'fnc', `import fnc nope from "./lib.atto";\n${fnc('"./lib.atto"')}`, L);
no('relative', 'duplicate-binding', 'fnc', `import fnc twice from "./b.atto";\n${fnc('"./lib.atto"')}`, { ...L, 'src/b.atto': lib });
// static-imports-v2 section 6: a declaration outranks an unaliased import, and
// an explicit alias is a declaration, so it collides.
ok('relative', 'local-outranks-import', `${fnc('"./lib.atto"', 'fnc twice', 'twice(42)')}fnc twice(int x): int { return x; }\n`, L);
no('relative', 'alias-collides-with-local', 'fnc-alias', `${fnc('"./lib.atto"', 'fnc twice as dbl', 'dbl(21)')}fnc dbl(int x): int { return x + x; }\n`, L);
no('relative', 'kind-mismatch', 'module', ns('"./lib.atto"', '42', 'module twice'), L);
no('relative', 'transitive-not-ambient', 'transitive', 'import fnc go from "./a.atto";\npub fnc main(): int { return twice(21) + go() - 42; }\n', {
  'src/a.atto': 'import fnc twice from "./sub/b.atto";\npub fnc go(): int { return twice(21); }\n', 'src/sub/b.atto': lib });
no('relative', 'implicit-reexport', 'transitive', fnc('"./a.atto"'), {
  'src/a.atto': 'import fnc twice from "./sub/b.atto";\npub fnc go(): int { return twice(21); }\n', 'src/sub/b.atto': lib });
no('relative', 'sibling-not-ambient', 'fnc', 'pub fnc main(): int { return twice(21); }\n', L);
no('relative', 'escape-package', 'parent-folder', fnc('"../../outside/lib.atto"'), {}, { outside: { 'lib.atto': lib } });
no('relative', 'symlink-escape', 'fnc', fnc('"./link.atto"'), {}, { outside: { 'lib.atto': lib }, symlinks: { 'src/link.atto': '../../outside/lib.atto' } });
no('relative', 'symlinked-folder-escape', 'subfolder', fnc('"./deep/lib.atto"'), {}, { outside: { 'lib.atto': lib }, symlinks: { 'src/deep': '../../outside' } });
no('relative', 'wrong-case', 'fnc', fnc('"./Lib.atto"'), L);
no('relative', 'wrong-case-folder', 'subfolder', fnc('"./Deep/lib.atto"'), { 'src/deep/lib.atto': lib });
no('relative', 'folder-as-file', 'fnc', fnc('"./lib.atto"'), { 'src/lib.atto/inner.atto': lib });
no('relative', 'backslash', 'subfolder', fnc('".\\\\deep\\\\lib.atto"'), { 'src/deep/lib.atto': lib });
no('relative', 'env-dollar', 'fnc', fnc('"./$LIB.atto"'), L, { env: { LIB: 'lib' } });
no('relative', 'env-braces', 'fnc', fnc('"./${LIB}.atto"'), L, { env: { LIB: 'lib' } });
no('relative', 'empty-source', 'fnc', fnc('""'), L);
no('relative', 'trailing-comma', 'fnc-list', fnc('"./lib.atto"', 'fnc twice,'), L);
no('relative', 'missing-semicolon', 'fnc', fnc('"./lib.atto"').replace('";', '"'), L);
no('relative', 'nested-package', 'subfolder', fnc('"./dep/lib.atto"'), { 'src/dep/lib.atto': lib, 'src/dep/.atto.pkg.toml': manifest.replace('fixture', 'other') });
no('relative', 'invalid-unused-dependency', 'fnc', fnc('"./lib.atto"'), { 'src/lib.atto': `${lib}fnc broken(): int { return missing_name; }\n` });

// Project root.
const R = { 'lib/math.atto': lib };
ok('root', 'fnc', fnc('"+lib/math.atto"'), R);
ok('root', 'namespace', ns('"+lib/math.atto"'), R);
ok('root', 'unquoted', fnc('+lib/math.atto'), R);
ok('root', 'legacy-slash', fnc('"+/lib/math.atto"'), R);
ok('root', 'from-subfolder', fnc('"./a/b.atto"', 'fnc go', 'go()'), {
  ...R, 'src/a/b.atto': 'import fnc twice from "+lib/math.atto";\npub fnc go(): int { return twice(21); }\n' });
no('root', 'traversal', 'fnc', fnc('"+../outside/lib.atto"'), {}, { outside: { 'lib.atto': lib } });
no('root', 'inner-traversal', 'fnc', fnc('"+lib/../lib/math.atto"'), R);
no('root', 'dot-segment', 'fnc', fnc('"+lib/./math.atto"'), R);
no('root', 'double-slash', 'fnc', fnc('"+lib//math.atto"'), R);
no('root', 'empty', 'fnc', fnc('"+"'), R);
no('root', 'symlink-escape', 'fnc', fnc('"+lib/math.atto"'), {}, { outside: { 'math.atto': lib }, symlinks: { lib: '../outside' } });

// Compiler-owned libraries.
const num = (imp, body = 'num.max(42, 7)') => `import ${imp};\npub fnc main(): int { return ${body}; }\n`;
ok('builtin', 'core-from', num('namespace num from core.num'));
ok('builtin', 'core-quoted', num('namespace num from "core.num"'));
ok('builtin', 'core-default-kind', num('num from core.num'));
ok('builtin', 'core-ns', num('ns num from core.num'));
ok('builtin', 'core-direct', num('core.num'));
ok('builtin', 'core-direct-alias', num('core.num as n', 'n.max(42, 7)'));
ok('builtin', 'core-from-alias', num('namespace num as n from core.num', 'n.max(42, 7)'));
ok('builtin', 'core-qualified', num('namespace core.num', 'core.num.max(42, 7)'));
ok('builtin', 'core-fnc', num('fnc max from core.num', 'max(42, 7)'));
ok('builtin', 'core-legacy-module', num('module num from "atto.core/num"'));
ok('builtin', 'alloc-from', `import namespace vec from alloc.vec;\npub fnc main(): int { return 42; }\n`);
ok('builtin', 'std-from', `import namespace io from std.io;\npub fnc main(): int { return 42; }\n`);
ok('builtin', 'core-in-dependency', fnc('"./lib.atto"', 'fnc go', 'go()'), {
  'src/lib.atto': 'import namespace num from core.num;\npub fnc go(): int { return num.max(42, 7); }\n' });
no('builtin', 'unknown-unit', 'core-from', num('namespace nope from core.nope', '42'));
no('builtin', 'unknown-layer', 'core-from', num('namespace num from kernel.num', '42'));
no('builtin', 'missing-member', 'core-from', num('namespace num from core.num', 'num.absent(42)'));
no('builtin', 'wrong-selector', 'core-from', num('namespace mem from core.num', '42'));
no('builtin', 'not-ambient', 'core-from', 'pub fnc main(): int { return num.max(42, 7); }\n');
no('builtin', 'project-cannot-shadow', 'core-from', num('namespace num from core.num', 'num.planted()'), {
  'core/num.atto': 'pub fnc planted(): int { return 42; }\n', 'src/core/num.atto': 'pub fnc planted(): int { return 42; }\n',
  'src/core.num.atto': 'pub fnc planted(): int { return 42; }\n' });
no('builtin', 'case', 'core-from', num('namespace num from core.Num', '42'));

// Packages (language/package-dependencies-v1.md). `siblings` are folders beside the app.
const APP = '@acme/bar/app', BAZ = '@acme/bar/baz', NET = '@acme/net/http';
const toml = (name, { version = '1.0.0', deps = {}, namespaces = {}, exports = {} } = {}) => {
  const rows = (table) => Object.entries(table).map(([k, v]) => `"${k}" = ${v}\n`).join('');
  return `[package]\nname = "${name}"\nversion = "${version}"\n\n[dependencies]\n${rows(deps)}\n[namespaces]\n${rows(namespaces)}\n[exports]\n${rows(exports)}`;
};
const at = (path) => `{ path = "${path}" }`;
const calc = 'use namespace calc;\npub fnc twice(int x): int { return x + x; }\nfnc hidden(): int { return 42; }\n';
const named = (more = {}) => ({ '.atto.pkg.toml': toml(BAZ, { namespaces: { calc: '"src/calc.atto"' }, ...more }), 'src/calc.atto': calc });
const rooted = { '.atto.pkg.toml': toml(BAZ, { namespaces: { default: '"src/lib.atto"' } }), 'src/lib.atto': "export pub fnc twice from './impl.atto';\npub fnc one(): int { return 42; }\n", 'src/impl.atto': lib };
const from = (what, body, source = BAZ) => `import ${what} from pkg '${source}';\npub fnc main(): int { return ${body}; }\n`;
const P = (id, main, siblings, control, { deps = { [BAZ]: at('../baz') }, files = {}, ...more } = {}) =>
  add('package', id, { '.atto.pkg.toml': toml(APP, { deps }), 'src/main.atto': main, ...files },
    { siblings, ...(control ? { expect: 'reject', control: `package/${control}` } : { expect: 'run' }), ...more });
const use = from('namespace calc', 'calc.twice(21)');

P('namespace', use, { baz: named() });
P('namespace-default-kind', from('calc', 'calc.twice(21)'), { baz: named() });
P('namespace-ns', from('ns calc', 'calc.twice(21)'), { baz: named() });
P('namespace-alias', from('calc as web', 'web.twice(21)'), { baz: named() });
const two = { ...named({ namespaces: { calc: '"src/calc.atto"', 'net.tools': '"src/tools.atto"' }, exports: { 'net/calc': '"calc"' } }), 'src/tools.atto': 'use namespace net.tools;\npub fnc inc(int x): int { return x + 1; }\n' };
P('namespace-named-like-a-builtin', from('http', 'http.twice(21)'), { baz: { '.atto.pkg.toml': toml(BAZ, { namespaces: { http: '"src/http.atto"' } }), 'src/http.atto': calc.replace('namespace calc', 'namespace http') } });
P('namespace-list', from('calc, net.tools as tools', 'tools.inc(calc.twice(20)) + 1'), { baz: two });
P('subpath', from('calc', 'calc.twice(21)', `${BAZ}/net/calc`), { baz: two });
P('subpath-missing', from('calc', '42', `${BAZ}/net/ftp`), { baz: two }, 'subpath');
P('default', from('default as baz', 'baz.one()'), { baz: rooted });
P('default-single-file', from('default as baz', 'baz.one()'), { baz: { '.atto.pkg.toml': toml(BAZ), 'src/only.atto': 'pub fnc one(): int { return 42; }\n' } });
P('default-and-namespace', from('default as root, calc', 'calc.twice(root.one())'), { baz: {
  '.atto.pkg.toml': toml(BAZ, { namespaces: { default: '"src/lib.atto"', calc: '"src/calc.atto"' } }), 'src/calc.atto': calc, 'src/lib.atto': 'pub fnc one(): int { return 21; }\n' } });
P('reexport', from('default as baz', 'baz.twice(21)'), { baz: rooted });
const facade = (lines, impl = lib) => ({ ...rooted, 'src/lib.atto': `${lines}\n`, 'src/impl.atto': impl });
P('reexport-alias', from('default as baz', 'baz.double(21)'), { baz: facade("export pub fnc twice as double from './impl.atto';") });
P('reexport-chain', from('default as baz', 'baz.twice(21)'), { baz: { ...facade("export pub fnc twice from './middle.atto';"), 'src/middle.atto': "export pub fnc twice from './impl.atto';\n" } });
P('reexport-private', from('default as baz', '42'), { baz: facade("export pub fnc hidden from './impl.atto';") }, 'reexport');
P('reexport-missing', from('default as baz', '42'), { baz: facade("export pub fnc absent from './impl.atto';") }, 'reexport');
P('reexport-cycle', from('default as baz', '42'), { baz: facade("export pub fnc twice from './impl.atto';", "export pub fnc twice from './lib.atto';\n") }, 'reexport');
P('reexport-duplicate', from('default as baz', '42'), { baz: facade("export pub fnc twice from './impl.atto';\npub fnc twice(int x): int { return x; }") }, 'reexport');
P('reexport-binds-nothing', from('default as baz', 'baz.go()'), { baz: facade("export pub fnc twice from './impl.atto';\npub fnc go(): int { return twice(21); }") }, 'reexport');
P('reexport-old-name', from('default as baz', 'baz.twice(21)'), { baz: facade("export pub fnc twice as double from './impl.atto';") }, 'reexport-alias');
P('private-member', from('namespace calc', 'calc.hidden()'), { baz: named() }, 'namespace');
const inner = { ...named(), 'src/calc.atto': `${calc}pub[pkg] fnc inner(): int { return 42; }\n` };
P('beside-package-member', use, { baz: inner });
P('package-member', from('namespace calc', 'calc.inner()'), { baz: inner }, 'beside-package-member');
const exported = { ...named(), 'src/calc.atto': `${calc}fnc inner(): int { return 42; }\nexport pub[pkg] fnc inner;\n` };
P('beside-package-export', use, { baz: exported });
P('package-export', from('namespace calc', 'calc.inner()'), { baz: exported }, 'beside-package-export');
P('package-export-inside', from('namespace calc', 'calc.go()'), { baz: { ...named(),
  'src/calc.atto': 'use namespace calc;\nimport fnc inner from "./inner.atto";\npub fnc go(): int { return inner(); }\n',
  'src/inner.atto': 'fnc inner(): int { return 42; }\nexport pub[pkg] fnc inner;\n' } });
P('unpublished-namespace', from('namespace other', '42'), { baz: { ...named(), 'src/other.atto': 'use namespace other;\npub fnc one(): int { return 42; }\n' } }, 'namespace');
P('namespace-header-differs', use, { baz: { ...named(), 'src/calc.atto': calc.replace('namespace calc', 'namespace web') } }, 'namespace');
P('no-basename-fallback', from('baz', '42'), { baz: rooted }, 'default');
P('no-default', from('default as baz', '42'), { baz: { ...named(), 'src/more.atto': lib } }, 'default');
P('default-without-alias', from('default', '42'), { baz: rooted }, 'default');
P('type-checked', from('namespace calc', 'calc.twice("21")'), { baz: named() }, 'namespace');

P('undeclared-dependency', from('namespace calc', '42', '@acme/bar/ghost'), { baz: named(), ghost: { ...named(), '.atto.pkg.toml': toml('@acme/bar/ghost', { namespaces: { calc: '"src/calc.atto"' } }) } }, 'namespace');
P('dependency-wrong-name', use, { baz: { ...named(), '.atto.pkg.toml': toml('@acme/bar/other', { namespaces: { calc: '"src/calc.atto"' } }) } }, 'namespace');
P('dependency-wrong-version', use, { baz: named() }, 'dependency-version', { deps: { [BAZ]: '{ path = "../baz", version = "2.0.0" }' } });
P('dependency-version', use, { baz: named() }, undefined, { deps: { [BAZ]: '{ path = "../baz", version = "1.0.0" }' } });
P('dependency-range', use, { baz: named() }, 'dependency-version', { deps: { [BAZ]: '{ path = "../baz", version = "^1.0.0" }' } });
P('dependency-unknown-key', use, { baz: named() }, 'namespace', { deps: { [BAZ]: '{ path = "../baz", branch = "main" }' } });
P('dependency-missing', use, {}, 'namespace');
P('dependency-letter-case', use, { baz: named() }, 'namespace', { deps: { [BAZ]: at('../Baz') } });
P('dependency-absolute-path', use, {}, 'namespace', { deps: { [BAZ]: at('{OUTSIDE}') }, outside: named() });
P('dependency-symlink', use, { baz: named() }, 'dependency-inside', { deps: { [BAZ]: at('libs/baz') }, symlinks: { 'libs/baz': '../../baz' } });
P('dependency-inside', use, {}, undefined, { deps: { [BAZ]: at('libs/baz') }, files: Object.fromEntries(Object.entries(named()).map(([k, v]) => [`libs/baz/${k}`, v])) });
P('unused-dependency-missing', use, { baz: named() }, 'namespace', { deps: { [BAZ]: at('../baz'), [NET]: at('../net') } });

// The dependency has its own root, imports and dependencies.
const inside = (line, call, files = {}, deps = {}) => ({ ...named({ deps }), 'src/calc.atto': `use namespace calc;\n${line}\npub fnc go(): int { return ${call}; }\n`, ...files });
const go = from('namespace calc', 'calc.go()');
P('dependency-relative-import', go, { baz: inside('import fnc twice from "./impl.atto";', 'twice(21)', { 'src/impl.atto': lib }) });
P('dependency-root-import', go, { baz: inside('import fnc twice from "+src/impl.atto";', 'twice(21)', { 'src/impl.atto': lib }) }, undefined, { files: { 'src/impl.atto': lib.replace('x + x', '7') } });
P('dependency-core', go, { baz: inside('import namespace num from core.num;', 'num.max(42, 7)') });
P('dependency-escapes', go, { baz: inside('import fnc twice from "../../app/src/lib.atto";', '42') }, 'dependency-relative-import', { files: L });
const net = (version = '1.4.2') => ({ '.atto.pkg.toml': toml(NET, { version, namespaces: { calc: '"src/calc.atto"' } }), 'src/calc.atto': calc });
const through = (deps) => inside(`import namespace calc as far from pkg '${NET}';`, 'far.twice(21)', {}, deps);
P('transitive', go, { baz: through({ [NET]: at('../net') }), net: net() });
P('transitive-not-visible', from('namespace calc', '42', NET), { baz: through({ [NET]: at('../net') }), net: net() }, 'transitive');
P('dependency-undeclared', go, { baz: through({}), net: net() }, 'transitive', { deps: { [BAZ]: at('../baz'), [NET]: at('../net') } });
P('diamond', `import calc as a from pkg '${BAZ}';\nimport calc as b from pkg '${NET}';\npub fnc main(): int { return a.go() + b.twice(0); }\n`,
  { baz: through({ [NET]: at('../net') }), net: net() }, undefined, { deps: { [BAZ]: at('../baz'), [NET]: at('../net') } });
P('same-namespace-two-packages', `import calc as a from pkg '${BAZ}';\nimport calc as b from pkg '${NET}';\npub fnc main(): int { return a.go() + b.twice(1); }\n`,
  { baz: inside('', '40'), net: net() }, undefined, { deps: { [BAZ]: at('../baz'), [NET]: at('../net') } });
P('two-folders', go, { baz: through({ [NET]: at('../net2') }), net: net(), net2: net() }, 'diamond', { deps: { [BAZ]: at('../baz'), [NET]: at('../net') } });
P('cycle', go, { baz: through({ [NET]: at('../net') }), net: { ...net(), '.atto.pkg.toml': toml(NET, { version: '1.4.2', deps: { [BAZ]: at('../baz') }, namespaces: { calc: '"src/calc.atto"' } }) } }, 'transitive');

// Locked packages, vendored under the app.
const sha = (b) => createHash('sha256').update(b).digest();
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
export const treeDigest = (files) => {
  const names = Object.keys(files).sort();
  return sha(Buffer.concat([Buffer.from('atto-dependency-tree-v1\0'), u64(names.length),
    ...names.flatMap((n) => [u64(n.length), Buffer.from(n), sha(files[n])])])).toString('hex');
};
const lockFile = (files, { root = `${APP}@1.0.0`, version = '1.4.2', source = 'vendor:vendor/net' } = {}) =>
  `# atto.lock v1: generated; do not edit by hand\n[lock]\nversion = "1"\nroot = "${root}"\noffline = "true"\n\n[[package]]\nname = "${NET}"\nversion = "${version}"\nsource = "${source}"\ntree_sha256 = "${treeDigest(files)}"\ndeps = ""\n`;
const locked = (id, control, { lock = lockFile(net()), vendored = net(), wanted = '"1.4.2"' } = {}) =>
  P(id, from('namespace calc', 'calc.twice(21)', NET), {}, control, { deps: { [NET]: wanted }, files: {
    ...(lock && { 'atto.lock': lock }), ...Object.fromEntries(Object.entries(vendored).map(([k, v]) => [`vendor/net/${k}`, v])) } });
locked('locked');
locked('lock-missing', 'locked', { lock: '' });
locked('lock-tampered', 'locked', { vendored: { ...net(), 'src/calc.atto': calc.replace('x + x', '42') } });
locked('lock-extra-file', 'locked', { vendored: { ...net(), 'src/extra.atto': lib } });
locked('lock-other-version', 'locked', { wanted: '"1.5.0"' });
locked('lock-other-root', 'locked', { lock: lockFile(net(), { root: '@acme/bar/other@1.0.0' }) });
locked('lock-not-canonical', 'locked', { lock: lockFile(net()).replace('name = ', 'name  = ') });
locked('lock-not-vendored', 'locked', { lock: lockFile(net(), { source: `registry:${NET}` }) });

// URLs are never fetched while compiling.
no('url', 'https-unlocked', '../relative/fnc', fnc('"https://example.invalid/lib.atto"'));
no('url', 'http', '../relative/fnc', fnc('"http://example.invalid/lib.atto"'));
no('url', 'credentials', '../relative/fnc', fnc('"https://user:secret@example.invalid/lib.atto"'));
no('url', 'file-scheme', '../relative/fnc', fnc('"file:///etc/hosts"'));
no('url', 'absolute-path', '../relative/fnc', fnc('"{OUTSIDE}/lib.atto"'), {}, { outside: { 'lib.atto': lib } });
for (const c of cases) if (c.control) c.control = c.control.replace(/^[a-z]+\/\.\.\//, '');

export default cases;
