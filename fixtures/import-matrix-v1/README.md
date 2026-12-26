# Import matrix v1

Real AttoLang programs that import files, project-root paths, `core`/`alloc`/`std` units, packages and URLs. The runner compiles each one, runs the result and compares it.

- An accepted program must return 42 from `main()`.
- A program that must be rejected names a **control**: an accepted program with the same import form. The rejection counts only when the control passes. Otherwise the result is `inconclusive`, because a compiler that lacks the form rejects everything.

```bash
cp fixtures/import-matrix-v1/compilers.example.json compilers.json   # then edit the paths
node tools/import-matrix.mjs --config compilers.json
```

Options: `--only java,llvm`, `--case relative/`, `--jobs 4`, `--json results.json`. The exit code is 1 when any result is bad.

| Outcome | Shown as | Meaning |
| --- | --- | --- |
| pass | `ok` | Correct result, or a rejection with a working control |
| unsupported | `-` | The compiler rejects a valid program |
| inconclusive | `?` | A rejection whose control does not work |
| wrongly-accepted, wrong-result, artifact-after-reject, crash, timeout | bold | A bug |

`-` and `?` are gaps, not passes. Report them.

## Adapters

`steps` are commands. The first is the compiler; if it fails, the program was rejected. A later failure is a crash. The last line printed must be the result of `main()`. Placeholders: `{ENTRY}`, `{RELATIVE_ENTRY}`, `{ROOT}`, `{OUT}`. Set `interpreted` when a single command compiles and runs, and `artifact` to check that nothing is written after a rejection.

The path rules come from `language/import-path-resolution-v1.md` in atto-spec, the package rules from `language/package-dependencies-v1.md`, and default namespaces and re-exports from `language/default-namespace-and-reexports-v1.md`.

A case's `siblings` are folders written beside the app, for path dependencies.
