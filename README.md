<p align="center">
  <img src="assets/javapurs-logo-badge.png" alt="javapurs logo" height="80" />
</p>

<h1 align="center">☕<br>javapurs (On hold)</h1>

<p align="center">
  Compile PureScript to <strong>Java 17+</strong> and standalone <strong>JVM JARs</strong>.
</p>

<p align="center">
  <strong>HotSpot JIT speed</strong> and <strong>PureScript's type system</strong> on the <strong>JVM ecosystem</strong>.
</p>

<p align="center">
  <strong>Zero Node.js · Zero <a href="https://github.com/purescript/purescript"><code>purs</code></a> · Just JDK 17+</strong>
</p>

---

> [!IMPORTANT]
> **Archived:** If you think this could actually be very useful and have a strong interest in it, please [open an issue on altbak.pub](https://github.com/0x000000000000000000001/altbak.pub/issues) (issues and stars are disabled on archived GitHub repositories). If I see real demand for this compiler, I will resume work on it.

`javapurs` is an **autonomous native binary** embedding the [mu](https://github.com/0x000000000000000000001/mu) micro-compiler,
[`purescript-backend-optimizer`](https://github.com/aristanetworks/purescript-backend-optimizer), and Java codegen.
It emits typed **Java 17+** sources and a `MainRun.java` entrypoint so your **JDK 17+** toolchain (`javac`, `java`, `jar`) builds and runs standalone JVM apps.

## Quick start

Build `javapurs` from source (requires [`gopurs`](https://github.com/0x000000000000000000001/gopurs) and Go for the native binary, or Node.js for the JS host):

```bash
git clone https://github.com/0x000000000000000000001/javapurs.git && cd javapurs
bash tools/build-native.sh   # Builds bin/javapurs-native (add bin/ to your PATH)
```

In an existing [Spago](https://github.com/purescript/spago) project (using `javapurs-*` ports in `spago.lock` or local `path:` overrides):

```bash
javapurs --main Main
javac --release 17 -d output/java/classes -sourcepath output/java output/java/MainRun.java
java -cp output/java/classes MainRun
```

Or package as a standalone JAR:

```bash
jar --create --file app.jar --main-class MainRun -C output/java/classes .
java -jar app.jar
```

Keep your existing PureScript IDE/LSP setup (see [Editor and LSP](#editor-and-lsp)).

<details>
<summary>Other build options, source workspace installer, or Node.js host</summary>

```bash
# Isolate caches and generated Java in a custom directory (default: output/java)
javapurs --output build --java-output build/java --main Main

# Generate a Java library without a MainRun.java entrypoint
javapurs --no-main

# Compile from pre-generated TAST CoreFn instead of embedded mu
javapurs --from-corefn --input output --main Main

# Optional Node.js host instead of the native binary
./bin/build && JAVAPURS_JS=1 ./bin/javapurs --help
```

- **Pinned source workspace installer:** `node tools/install-source.mjs /path/to/new-workspace` installs the checked-out revision and its locked dependencies (see [installation guide](docs/installation.md)).
- **All CLI flags:** run `javapurs --help`.

</details>

## Performance

Lower is better. Measured on Apple M4 Pro (macOS arm64, HotSpot JIT, Node 24 / V8). Full results in [altbak.pub](https://github.com/0x000000000000000000001/altbak.pub).

### Runtime

**6.5× faster than `purs` JS. 2× faster than hand-written FP Java.**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/bench-runtime-dark.svg?v=78595eb3">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/bench-runtime-light.svg?v=940c5bb2">
  <img alt="Runtime comparison: javapurs vs C, Java FFI, and JavaScript (lower is better)" src="docs/assets/bench-runtime-light.svg?v=940c5bb2">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/bench-runtime-ratio-c-dark.svg?v=0f7bef66">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/bench-runtime-ratio-c-light.svg?v=84cb0c67">
  <img alt="Runtime comparison ratio vs C (-O3): javapurs vs C, Java FFI, and JavaScript (lower is better)" src="docs/assets/bench-runtime-ratio-c-light.svg?v=84cb0c67">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/bench-runtime-ratio-js-dark.svg?v=8b4316ac">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/bench-runtime-ratio-js-light.svg?v=3def3e80">
  <img alt="Runtime comparison ratio vs purs JS: javapurs vs C, Java FFI, and JavaScript (lower is better)" src="docs/assets/bench-runtime-ratio-js-light.svg?v=3def3e80">
</picture>

<sub>Source table: [N benchmarks](https://github.com/0x000000000000000000001/altbak.pub#java)</sub>

## Why javapurs?

Many production backends and enterprise systems standardize on the JVM, where Java tooling, observability, and libraries are already in place. `javapurs` brings PureScript's type system to Java 17+ so you can ship functional code on the JVM without Node.js:

- **HotSpot JIT speed**: `6.5×` faster than `purs` JS and `2×` faster than hand-written FP Java.
- **Typed, unboxed JVM codegen**: compiles PureScript records, ADTs, and primitive loops to typed Java sources rather than boxed JS-style closures.
- **Standard JVM packaging**: emits readable Java 17+ sources and a `MainRun.java` entrypoint (or a library with `--no-main`) ready for `javac`, `java`, and standalone JARs.
- **Direct Java FFI and library ports**: drop `.java` FFI files beside your `.purs` modules, backed by `javapurs-*` ports covering `Aff`, `Promise`, JSON, HTTP, and Node-compatible FS/Net APIs.
- **Zero Node.js, zero npm, zero `purs`**: just `javapurs` and JDK `17+`.

## Guides

| I want to… | Read |
| --- | --- |
| Build my first app or install from source | [Start here](docs/start-here.md) · [Installation](docs/installation.md) |
| Browse runnable examples | [Hello](examples/hello/spago.yaml) · [Refs](examples/refs/spago.yaml) |
| Call Java libraries & write `.java` FFI | [FFI & runtime contracts](docs/ffi-runtime.md) · [FFI port matrix](docs/port-ffi.md) |
| Look up CLI flags (`--no-main`, `--java-output`, …) | Run `javapurs --help` · [Compiler guide](docs/compiler.md#1-entrée-et-configuration) |
| Understand the compiler internals | [Code map](docs/code-map.md) · [Representations](docs/representations.md) · [Specialized passes](docs/specialized-passes.md) · [Chunking](docs/chunking.md) |
| Run tests & maintain library ports | [Testing & test matrix](docs/testing.md#matrice-des-tests) · [Port maintenance](docs/port-maintenance.md) · [Maintenance](docs/maintenance.md) |

## Editor and LSP

`javapurs` does not replace your editor's LSP. Keep using [`purescript-language-server`](https://github.com/nwolverson/purescript-language-server) (`purs ide`) or `purescript-analyzer` (`iris`) in VS Code, Cursor, Neovim, Emacs, Helix, or Zed.

- **Java-only FFI projects (no `.js` files):** set `"purescript.codegenTargets": ["corefn"]` in your editor's LSP settings (for example `.vscode/settings.json`). This stops `purs ide` from requiring `.js` FFI modules; `javapurs` ignores upstream non-TAST `corefn.json` files automatically so both tools coexist cleanly in `output/` (or pass `--output <dir>` to isolate generated files and caches).
- **Build from your editor:** wire `javapurs` directly as your LSP build command (`javapurs` emits `purs`-compatible `--json-errors` diagnostics):

```json
{
  "purescript.codegenTargets": ["corefn"],
  "purescript.buildCommand": "javapurs --json-errors --main Main"
}
```

## Development

```bash
bash tools/build-native.sh   # Rebuild the native binary (mu + PBO + javapurs via gopurs)
./bin/build                  # Or build the JS host (bin/javapurs.js)
./bin/test                   # Run compiler test suites (also: ./bin/modtest)
```

Contributions are very welcome (**AI-assisted contributions accepted**). See [start here](docs/start-here.md), [testing & test matrix](docs/testing.md#matrice-des-tests), [port maintenance](docs/port-maintenance.md), and [maintenance](docs/maintenance.md).

## Credits and license

Built on [mu](https://github.com/0x000000000000000000001/mu) and [Arista's purescript-backend-optimizer](https://github.com/aristanetworks/purescript-backend-optimizer), compiled natively with [gopurs](https://github.com/0x000000000000000000001/gopurs), inspired by [purescript-native](https://github.com/andyarvanitis/purescript-native).

MIT license.
