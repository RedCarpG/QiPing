// 启蒙的题库检查（docs/primer.md §2.2）：每道题摆得出来、目标做得到、提示标的点和演示真能做到、「一手」的题解不多。
// node bench/check-primer.mjs（单测 test/primer-xq.test.ts、test/primer-go.test.ts 也跑同一个 checkBank）。
import { checkBank as checkXq } from "../web/primer-xq.js";
import { checkBank as checkGo } from "../web/primer-go.js";

let bad = 0;
for (const [name, check] of [
  ["象棋", checkXq],
  ["围棋", checkGo],
]) {
  const { problems, count } = check();
  for (const p of problems) console.log("✗", p);
  console.log(`${name}：${problems.length ? `${problems.length} 处不对（${count} 道题）` : `${count} 道题都过了`}`);
  bad += problems.length;
}
process.exit(bad ? 1 : 0);
