// 后台 → 页面的消息名（src/protocol.ts 的 TO_PAGE）两头对得上：
// 每个名字后台真的发、页面真的接；页面 main.js 收消息的那个 switch 里没有不登记的名字（发不过来的死分支）。
// 后台发的名字拼错 typecheck 就拦（post 收 ToPage），这里管 typecheck 看不到的页面那一半。
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { TO_PAGE, type ToPage, type ToPageOf, type ToPageType } from "../src/protocol.js";

const root = join(__dirname, "..");

function files(dir: string, ext: RegExp): string[] {
  const out: string[] = [];
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) out.push(...files(p, ext));
    else if (ext.test(f) && !f.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

const web = files(join(root, "web"), /\.js$/).map((f) => readFileSync(f, "utf8")).join("\n");
const back = [...files(join(root, "src"), /\.ts$/), ...files(join(root, "standalone"), /\.ts$/)].map((f) => readFileSync(f, "utf8")).join("\n");
const esc = (s: string) => s.replace(/[-]/g, "\\-");

describe("后台 → 页面的消息名", () => {
  it("没有重复", () => {
    expect(TO_PAGE.length).toBe(new Set(TO_PAGE).size);
  });

  it("每个名字后台都发（有 type: \"名字\"）", () => {
    const unsent = TO_PAGE.filter((n) => !new RegExp(`type: "${esc(n)}"`).test(back));
    expect(unsent).toEqual([]);
  });

  it("每个名字页面都接（case、=== 比较，或者写在消息名的常量表里）", () => {
    const unheard = TO_PAGE.filter((n) => !new RegExp(`case "${esc(n)}":|type [!=]== "${esc(n)}"|: "${esc(n)}"`).test(web));
    expect(unheard).toEqual([]);
  });

  it("main.js 收消息的 switch 里的名字都登记过", () => {
    const main = readFileSync(join(root, "web", "main.js"), "utf8");
    const start = main.indexOf("cirra.onMessage((m) => {");
    expect(start).toBeGreaterThan(0);
    const end = main.indexOf("\n  });", start);
    const cases = [...main.slice(start, end).matchAll(/case "([a-z0-9-]+)":/g)].map((m) => m[1]);
    expect(cases.length).toBeGreaterThan(20);
    const known = new Set<string>(TO_PAGE);
    expect(cases.filter((c) => !known.has(c))).toEqual([]);
  });
});

describe("后台 → 页面的字段类型（typecheck 查，这里写几条反例）", () => {
  it("每个登记的名字都有自己的字段，type 收得窄", () => {
    expectTypeOf<ToPage["type"]>().toEqualTypeOf<ToPageType>();
    expectTypeOf<ToPageOf<"adapt">>().toHaveProperty("guide").toEqualTypeOf<string | null>();
    expectTypeOf<ToPageOf<"pin-up">["game"]>().toEqualTypeOf<"gomoku" | "go" | "xiangqi">();
  });

  it("字段名、字段类型不对的发不出去", () => {
    const ok: ToPage[] = [
      { type: "adapt", game: "go", rung: "go-1", probe: false, guide: null },
      { type: "her", id: "l1", kind: "moment", turn: 3, done: true, text: "嗯", via: "model" },
      { type: "review-her", id: "r1", turn: 0, done: true, text: null, reason: "gone" },
      { type: "deep-stop" },
    ];
    const bad: ToPage[] = [
      // @ts-expect-error 字段名拼错
      { type: "adapt", game: "go", rung: "go-1", probe: false, guid: null },
      // @ts-expect-error 字段类型不对
      { type: "pin-up", game: "chess" },
      // @ts-expect-error 少了字段
      { type: "chat", question: "这步好吗" },
      // @ts-expect-error 复盘那一句说成了却没有 text
      { type: "review-her", id: "r1", turn: 0, done: true, via: "model" },
    ];
    expect(ok.length + bad.length).toBe(8);
  });
});
