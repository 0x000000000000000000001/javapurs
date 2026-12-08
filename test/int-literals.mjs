import assert from "node:assert/strict";
import * as C from "../output/PureScript.Backend.Optimizer.CoreFn/index.js";
import * as S from "../output/PureScript.Backend.Optimizer.Syntax/index.js";
import * as PursMap from "../output/Data.Map/index.js";
import { zshr } from "../output/Data.Int.Bits/foreign.js";
import { Just } from "../output/Data.Maybe/index.js";
import { Tuple } from "../output/Data.Tuple/index.js";
import { lowerModule } from "../output/Javapurs.Pipeline/index.js";
import { prepare } from "../output/Javapurs.Ownership/index.js";
import { printFile } from "../output/Javapurs.Printer/index.js";
import { intFunctionSource, tcoLoopSource } from "../output/Javapurs.Runtime/index.js";
import { moduleClass } from "./support/module-classes.mjs";
import { withJavaFixture } from "./support/java-fixture.mjs";

const name = "Int.Literals";
const javaName = moduleClass("Int_Literals");
const int = C.Int.value;
const tree = new C.ADT(`${name}.Tree`, ["Int", "Literals", "Tree"], []);
const qualified = binding => new C.Qualified(new Just(name), binding);
const literal = value => new S.Lit(new C.LitInt(value));
const local = (binding, level = 0) => new S.Local(new Just(binding), level);
const typed = (type, expression) => new S.Typed(type, expression);
const abs = (args, body) => new S.Abs(args.map(([binding, level]) => new Tuple(new Just(binding), level)), body);
const group = (binding, body) => ({ recursive: false, bindings: [new Tuple(binding, body)] });
const call = (binding, ...args) => new S.App(new S.Var(qualified(binding)), args);
const ctor = (binding, values = []) => new S.CtorSaturated(qualified(binding), C.SumType.value, "Tree", binding,
  values.map((value, i) => new Tuple(`value${i}`, value)));
const empty = () => ctor("E");
const node = (left, value, right) => ctor("T", [left, value, right]);
const field = index => new S.Accessor(local("t"),
  new S.GetCtorField(qualified("T"), C.SumType.value, "Tree", "T", `value${index}`, index));
const narrowed = value => Number(BigInt.asIntN(32, BigInt(value)));

// PBO's constant folder calls this same host zshr. Its unsigned result can
// exceed JVM Int's range, unlike the dynamically emitted Java >>> operator.
const shifts = [-2147483648, -8, -1, 0, 1, 2147483647].flatMap(seed =>
  [0, 32, -32, 1, 33, -1].map(shift => ({ seed, shift, value: zshr(seed)(shift) })));
const boundaries = [-2147483648, -1, 0, 2147483647, 2147483648, 4294967295,
  4294967296, -2147483649, 2 ** 40, -(2 ** 40)].map(value => ({ value }));
const samples = [...shifts, ...boundaries];
const module = {
  name, foreign: PursMap.empty,
  dataDecls: [{ name: "Tree", vars: [], constructors: [
    { name: "E", fields: [] }, { name: "T", fields: [tree, int, tree] },
  ] }],
  bindings: [
    group("shift", typed(new C.Func([int, int], int), abs([["seed", 0], ["count", 1]],
      new S.PrimOp(new S.Op2(S.OpIntBitZeroFillShiftRight.value, local("seed"), local("count", 1)))))),
    ...samples.flatMap(({ value }, i) => [
      group(`constant${i}`, typed(int, literal(value))),
      group(`replace${i}`, typed(new C.Func([tree], tree), abs([["t", 0]],
        node(field(2), literal(value), field(0))))),
      group(`owned${i}`, call(`replace${i}`, node(empty(), literal(7), empty()))),
    ]),
  ],
};
assert.equal(PursMap.size(prepare(module).functions), samples.length,
  "every replacement must exercise the consuming worker's scalar-literal path");

const checks = `
import java.util.Objects;
import java.util.function.Function;
public final class IntLiteralChecks {
  static int checks;
  static void equal(String label, Object actual, Object expected) {
    checks++;
    if (!Objects.equals(actual, expected)) throw new AssertionError(label + ": " + actual + " != " + expected);
  }
  static Object apply(Object function, Object argument) {
    return ((Function<Object,Object>) function).apply(argument);
  }
  public static void main(String[] args) {
    ${samples.map(({ value, seed, shift }, i) => `
    equal("constant ${i}", ${javaName}.constant${i}, ${narrowed(value)});
    equal("worker ${i}", ((${javaName}.T) ${javaName}.owned${i}).value1, ${narrowed(value)});
    ${seed === undefined ? "" : `equal("dynamic shift ${seed}/${shift}", apply(apply(${javaName}.shift, ${seed}), ${shift}), ${javaName}.constant${i});`}
    `).join("")}
    System.out.println("Int literals ownership=" + args[0] + ": " + checks + " JVM checks passed");
  }
}`;

for (const ownership of [false, true]) {
  const options = { codegen: { typedRecords: false, loopInvariants: true, directCalls: true, intFunctions: true, ownership }, chunkEnabled: true };
  await withJavaFixture("javapurs-int-literals-", {
    sources: new Map([
      [`${javaName}.java`, printFile(javaName)(lowerModule(options)(module))],
      ["IntLiteralChecks.java", checks], ["__IntFn.java", intFunctionSource], ["TcoLoop.java", tcoLoopSource],
    ]),
    main: "IntLiteralChecks", programArgs: [String(ownership)], encoding: "utf8", stdio: "pipe",
  }, ({ output }) => console.log(output.trim()));
}
