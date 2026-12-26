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

// Packages: the library lives beside the app and is pinned by path.
const app = '[package]\nname = "@acme/bar/app"\nversion = "1.0.0"\n\n[dependencies]\n"@acme/bar/baz" = { path = "../dep" }\n';
const pkg = (main, dep, more) => ({ files: { '.atto.pkg.toml': app, 'src/main.atto': main }, dep, ...more });
const depManifest = (table) => `[package]\nname = "@acme/bar/baz"\nversion = "1.0.0"\n\n[namespaces]\n${table}\n`;
const http = { 'src/http.atto': 'use namespace http;\npub fnc twice(int x): int { return x + x; }\nfnc hidden(): int { return 42; }\npub[pkg] fnc inner(): int { return 42; }\n' };
const P = (id, main, dep, more) => { const { files, ...rest } = pkg(main, dep, more); add('package', id, files, { ...rest, dependency: '@acme/bar/baz' }); };
const from = (what, body) => `import ${what} from pkg '@acme/bar/baz';\npub fnc main(): int { return ${body}; }\n`;
const named = { '.atto.pkg.toml': depManifest('http = "src/http.atto"'), ...http };
const rooted = { '.atto.pkg.toml': depManifest('default = "src/lib.atto"'), 'src/lib.atto': "export pub fnc twice from './impl.atto';\npub fnc one(): int { return 42; }\n", 'src/impl.atto': lib };
const run = { expect: 'run' };
const deny = (control) => ({ expect: 'reject', control: `package/${control}` });
P('namespace', from('namespace http', 'http.twice(21)'), named, run);
P('namespace-default-kind', from('http', 'http.twice(21)'), named, run);
P('namespace-alias', from('http as web', 'web.twice(21)'), named, run);
P('default', from('default as baz', 'baz.one()'), rooted, run);
P('reexport', from('default as baz', 'baz.twice(21)'), rooted, run);
P('private-member', from('namespace http', 'http.hidden()'), named, deny('namespace'));
P('package-member', from('namespace http', 'http.inner()'), named, deny('namespace'));
P('unpublished-namespace', from('namespace other', '42'), named, deny('namespace'));
P('no-basename-fallback', from('baz', '42'), rooted, deny('default'));
P('no-default', from('default as baz', '42'), named, deny('default'));
P('default-without-alias', from('default', '42'), rooted, deny('default'));
P('undeclared-dependency', "import namespace http from pkg '@acme/bar/ghost';\npub fnc main(): int { return 42; }\n", named, deny('namespace'));

// URLs are never fetched while compiling.
no('url', 'https-unlocked', '../relative/fnc', fnc('"https://example.invalid/lib.atto"'));
no('url', 'http', '../relative/fnc', fnc('"http://example.invalid/lib.atto"'));
no('url', 'credentials', '../relative/fnc', fnc('"https://user:secret@example.invalid/lib.atto"'));
no('url', 'file-scheme', '../relative/fnc', fnc('"file:///etc/hosts"'));
no('url', 'absolute-path', '../relative/fnc', fnc('"{OUTSIDE}/lib.atto"'), {}, { outside: { 'lib.atto': lib } });
for (const c of cases) if (c.control) c.control = c.control.replace(/^[a-z]+\/\.\.\//, '');

export default cases;
