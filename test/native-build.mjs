import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Exercise the real shell orchestration with fake gopurs/Go executables. No
// compiler output, Go cache, network, or neighboring checkout is touched.
const root = fileURLToPath(new URL("../", import.meta.url));
function run({ proxy, fail = "" }) {
  const directory = mkdtempSync(join(tmpdir(), "javapurs-native-build-test-"));
  try {
    const bin = join(directory, "bin"), libraries = join(directory, "libraries");
    mkdirSync(bin); mkdirSync(libraries);
    const script = (name, body) => writeFileSync(join(bin, name), `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
    script("gopurs", "process.exit(0);");
    script("go", `const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.TRACE, JSON.stringify({ args, proxy: process.env.GOPROXY ?? null,
  work: process.env.GOWORK, toolchain: process.env.GOTOOLCHAIN }) + '\\n');
if (process.env.FAIL === args[0]) { console.error('simulated Go failure'); process.exit(1); }
if (args[0] === 'build') fs.writeFileSync(args[args.indexOf('-o') + 1], 'new compiler');`);
    const output = join(directory, "compiler");
    const trace = join(directory, "trace.jsonl");
    writeFileSync(output, "previous compiler");
    const env = { ...process.env, PATH: bin + delimiter + process.env.PATH, TRACE: trace, FAIL: fail,
      GOPURS_BIN: join(bin, "gopurs"), GOPURS_LIBRARY_ROOT: libraries,
      JAVAPURS_NATIVE_WORK: join(directory, "workspace"), JAVAPURS_NATIVE_OUTPUT: output };
    if (proxy === undefined) delete env.GOPROXY;
    else env.GOPROXY = proxy;
    const result = spawnSync("/bin/bash", [join(root, "tools/build-native.sh")], { env, encoding: "utf8", timeout: 10_000 });
    assert.ifError(result.error);
    return { result, calls: readFileSync(trace, "utf8").trim().split("\n").map(line => JSON.parse(line)),
      output: readFileSync(output, "utf8"), leftovers: readdirSync(directory).filter(name => name.startsWith(".javapurs-native.")) };
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

test("native build downloads modules with the caller's proxy policy before offline compilation", () => {
  for (const proxy of [undefined, "https://proxy.example.invalid,direct", "off"]) {
    const { result, calls, output, leftovers } = run({ proxy });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(calls.map(call => call.args.slice(0, 2)), [["mod", "download"], ["build", "-trimpath"]]);
    assert.equal(calls[0].proxy, proxy ?? null);
    assert.equal(calls[1].proxy, "off");
    for (const call of calls) assert.deepEqual([call.work, call.toolchain], ["off", "local"]);
    assert.equal(output, "new compiler");
    assert.deepEqual(leftovers, []);
  }
});

test("failed module download or Go build preserves the previous native compiler", () => {
  for (const fail of ["mod", "build"]) {
    const { result, calls, output, leftovers } = run({ proxy: "off", fail });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /simulated Go failure/);
    assert.equal(calls.length, fail === "mod" ? 1 : 2);
    assert.equal(output, "previous compiler");
    assert.deepEqual(leftovers, []);
  }
});
