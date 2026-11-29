// 启蒙的进度（src/primer.ts，docs/primer.md §6、§7）：存读、开课、学完一课、只记三件「师」、一天最多 3 课的默契、考一道、整套结业、重学、清掉。
import { readFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LESSONS_PER_DAY,
  PrimerStore,
  emptyPrimer,
  examDone,
  lessonDone,
  needAsk,
  openLesson,
  parsePrimer,
  primerView,
  resetPrimer,
  stepDone,
  verifyStep,
  type StepRow,
} from "../src/primer.js";
import { FINAL_EXAM, LESSONS, lessonPuzzles } from "../web/primer-xq-bank.js";
import { mv } from "../web/primer-xq.js";
import { rightTrace } from "./primer-helpers.js";

const DAY = 86_400_000;
const T0 = new Date(2026, 10, 16, 10).getTime();
const rows = (lesson: string, over: Partial<StepRow>[] = []): StepRow[] =>
  lessonPuzzles(lesson)
    .filter((p) => p.kind !== "game")
    .map((p, k) => ({ id: p.id, kind: p.kind, errors: 0, demo: false, own: true, ...(over[k] ?? {}) }));

describe("启蒙的进度", () => {
  it("第一次选象棋：没问过、没下过、没学过才问；问过一次就不问", () => {
    const d = emptyPrimer();
    expect(needAsk(d, "xiangqi", false)).toBe(true);
    expect(needAsk(d, "xiangqi", true)).toBe(false);
    d.asked.xiangqi = "teach";
    expect(needAsk(d, "xiangqi", false)).toBe(false);
  });

  it("开课、做完一道记学到哪；存了再读回来一样（接着学回到同一题）", () => {
    const dir = tmpDir("primer-");
    const s = new PrimerStore(join(dir, "primer.json"), { report: () => {} });
    openLesson(s.data, "xiangqi", "che", 0, T0);
    stepDone(s.data, "xiangqi", "che", "xq-che-1");
    stepDone(s.data, "xiangqi", "che", "xq-che-2");
    expect(s.data.xiangqi!.current).toEqual({ lesson: "che", puzzle: 2 });
    expect(s.save()).toBe(true);
    const back = new PrimerStore(join(dir, "primer.json"), { report: () => {} });
    expect(back.data).toEqual(s.data);
    expect(primerView(back.data, "xiangqi")).toMatchObject({ current: { lesson: "che", puzzle: 2 }, lessons: { che: { state: "learning" } } });
    expect(JSON.parse(readFileSync(join(dir, "primer.json"), "utf8")).v).toBe(1);
  });

  it("读不出来的放一边、从头开始", () => {
    expect(() => parsePrimer({ v: 2 })).toThrow();
    const d = parsePrimer({ v: 1, asked: { xiangqi: "nope" }, xiangqi: { lessons: { che: { state: "x", at: 1 }, ma: { state: "done", at: 5, own: 3 } }, current: { lesson: "zz", puzzle: 1 } } });
    expect(d.asked.xiangqi).toBeNull();
    expect(d.xiangqi!.lessons).toEqual({ ma: { state: "done", at: 5, own: 3 } });
    expect(d.xiangqi!.current).toBeNull();
  });

  it("只记三件「师」：开蒙（第一课学完）、难关（一次）、结业；重学不再记、不再加分", () => {
    const d = emptyPrimer();
    const a = lessonDone(d, "xiangqi", "pan", rows("pan"), T0);
    expect(a).toMatchObject({ first: true, point: true, graduated: false });
    expect(a.events).toEqual([{ kind: "shi", key: "primer-start-xiangqi", text: "她教你下象棋的第一课 · 盘" }]);
    // 难关：第 2 道看过演示，后面同一种（square）一次就对
    const hard = lessonDone(d, "xiangqi", "che", rows("che", [{}, { demo: true, own: false, errors: 3 }, {}, {}, {}, {}]), T0 + 1);
    // 车这一课第 2 道是 targets，后面没有 targets：不算难关
    expect(hard.events).toEqual([]);
    const ma = lessonDone(d, "xiangqi", "ma", rows("ma", [{ demo: true, own: false, errors: 3 }, {}]), T0 + 2);
    expect(ma.events.map((e) => e.key)).toEqual(["primer-hard-xiangqi"]);
    expect(ma.events[0].text).toBe("第三课 · 马有一道她摆了一遍你才会，后来自己做对了");
    // 重学：不记、不加分
    const again = lessonDone(d, "xiangqi", "pan", rows("pan"), T0 + 3 * DAY);
    expect(again).toMatchObject({ first: false, point: false, events: [] });
    const again2 = lessonDone(d, "xiangqi", "ma", rows("ma", [{ demo: true, own: false, errors: 3 }, {}]), T0 + 3 * DAY);
    expect(again2.events).toEqual([]);
    // 最后一课学完：结业
    const ju = lessonDone(d, "xiangqi", "ju", rows("ju"), T0 + 4 * DAY);
    expect(ju.graduated).toBe(true);
    expect(ju.events.map((e) => [e.key, e.text])).toEqual([["primer-done-xiangqi", "你学完了象棋的启蒙"]]);
    expect(d.xiangqi!.doneAt).toBe(T0 + 4 * DAY);
  });

  it("默契：学完一课 +1，一天最多 3 课的分（多学的照样学）", () => {
    const d = emptyPrimer();
    const ids = LESSONS.map((l) => l.id);
    const points = ids.slice(0, 5).map((id, k) => lessonDone(d, "xiangqi", id, rows(id), T0 + k).point);
    expect(points).toEqual([true, true, true, false, false]);
    expect(LESSONS_PER_DAY).toBe(3);
    expect(lessonDone(d, "xiangqi", ids[5], rows(ids[5]), T0 + DAY).point).toBe(true);
  });

  it("考一道：做对记「学过（跳过）」，不记开蒙；做错不罚", () => {
    const d = emptyPrimer();
    const bad = examDone(d, "xiangqi", "pan", [{ id: "xq-pan-x", ok: false }], T0);
    expect(bad).toMatchObject({ passed: false, skipped: [] });
    const ok = examDone(d, "xiangqi", "pan", [{ id: "xq-pan-x", ok: true }], T0);
    expect(ok).toMatchObject({ passed: true, skipped: ["pan"], events: [] });
    expect(d.xiangqi!.lessons.pan.state).toBe("skipped");
    // 考过跳过的课，后来真学完了：算第一次学完（加分、记开蒙）；再学一遍就是重学
    expect(lessonDone(d, "xiangqi", "pan", rows("pan"), T0 + 1)).toMatchObject({ first: true, point: true, events: [{ key: "primer-start-xiangqi" }] });
    expect(lessonDone(d, "xiangqi", "pan", rows("pan"), T0 + 2)).toMatchObject({ first: false, point: false, events: [] });
    // 别的课的题不算
    expect(examDone(d, "xiangqi", "che", [{ id: "xq-pan-x", ok: true }], T0).passed).toBe(false);
  });

  it("整套结业题：全对前九课学过（跳过）、结业「你考过了象棋的启蒙」；有错的那几课标「建议学一下」", () => {
    const d = emptyPrimer();
    const miss = examDone(d, "xiangqi", "all", FINAL_EXAM.map((id, k) => ({ id, ok: k !== 1 })), T0);
    expect(miss.passed).toBe(false);
    expect(d.xiangqi!.suggest).toEqual(["pao"]);
    const ok = examDone(d, "xiangqi", "all", FINAL_EXAM.map((id) => ({ id, ok: true })), T0 + 1);
    expect(ok).toMatchObject({ passed: true, graduated: true });
    expect(ok.skipped).toEqual(LESSONS.slice(0, -1).map((l) => l.id));
    expect(ok.events.map((e) => e.text)).toEqual(["你考过了象棋的启蒙"]);
    expect(d.xiangqi!.suggest).toEqual([]);
    // 第十课那一盘下完：这一课学过，不再记结业
    const ju = lessonDone(d, "xiangqi", "ju", [], T0 + 2);
    expect(ju).toMatchObject({ graduated: false, events: [] });
  });

  it("清掉启蒙的进度：只清它，下次选象棋她再问", () => {
    const d = emptyPrimer();
    d.asked.xiangqi = "teach";
    lessonDone(d, "xiangqi", "pan", rows("pan"), T0);
    resetPrimer(d, "xiangqi");
    expect(d.xiangqi).toBeNull();
    expect(needAsk(d, "xiangqi", false)).toBe(true);
  });

  it("页面报的一道：按同一套判法重放，对得上才算", () => {
    expect(verifyStep("xq-che-1", rightTrace("xq-che-1"), false)?.id).toBe("xq-che-1");
    expect(verifyStep("xq-che-1", { moves: [mv("a4a7")] }, false)).toBeNull();
    expect(verifyStep("xq-che-1", null, false)).toBeNull();
    expect(verifyStep("xq-che-1", null, true)?.id).toBe("xq-che-1");
    expect(verifyStep("nope", {}, false)).toBeNull();
  });
});
