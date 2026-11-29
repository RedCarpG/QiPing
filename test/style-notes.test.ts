// 棋风笔记（docs/minigames-ai.md §3.8）：漏看的方向、开局习惯、最近 10 局；开局时拼成两三行。
import { writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Ply } from "../src/plies.js";
import { addGame, emptyStyle, loadStyle, missedOf, notesLines, sideOf, weeklySummary, type StyleGame } from "../src/style-notes.js";
import { cell } from "./helpers.js";

const game = (o: Partial<StyleGame> = {}): StyleGame => ({ at: 0, mode: "play", level: "normal", you: "black", result: "her", turns: 30, undos: 0, blunders: 1, goods: 0, missed: [], ...o });
const ply = (o: Partial<Ply>): Ply => ({ turn: 9, cell: 110, by: "you", before: 0, score: 0, diff: 0, best: [], next: [], label: "build", threats: [], threes: [], ...o });

describe("棋风笔记", () => {
  it("没下过：什么都不写", () => {
    expect(notesLines(emptyStyle())).toEqual([]);
  });

  it("常漏看横线的活三、喜欢天元右下、最近 10 局几胜几负", () => {
    const s = emptyStyle();
    for (let k = 0; k < 10; k++)
      addGame(s, game({ result: k < 3 ? "you" : "her", side: k < 7 ? "右下" : "左上", missed: k < 4 ? [{ dir: 0, shape: "活三" }] : [] }));
    expect(notesLines(s)).toEqual(["主人常漏看横线上的活三（10 局 4 次）", "喜欢开局下天元右下", "最近 10 局 3 胜 7 负"]);
  });

  it("只留最近 20 局；进步那一行在不够三行时补上", () => {
    const s = emptyStyle();
    for (let k = 0; k < 25; k++) addGame(s, game({ blunders: k < 15 ? 3 : 0 }));
    expect(s.games).toHaveLength(20);
    expect(notesLines(s)).toContain("这 10 局平均每局大错 0.0 次，比之前少了");
  });

  it("漏看的是哪条线：最好的一手落在她哪条威胁上", () => {
    const prev = ply({ turn: 8, by: "her", threats: [{ who: "her", dir: 0, stones: [96, 97, 98], shape: "open3", five: [], open4: [95, 99], four: [94, 100] }] });
    expect(missedOf(prev, ply({ best: [{ cell: cell("J9"), label: "block-three" }] }))).toEqual({ dir: 0, shape: "活三" });
    expect(missedOf(prev, ply({ best: [{ cell: cell("A1"), label: "build" }] }))).toBeNull();
  });

  it("开局落在天元哪一边", () => {
    expect(sideOf([cell("H8"), cell("I7"), cell("J7")])).toBe("右下");
    expect(sideOf([cell("G9"), cell("F10")])).toBe("左上");
    expect(sideOf([cell("H8")])).toBeUndefined();
  });

  it("坏了的 style.json 从头来；一周小结要至少 3 局", () => {
    const dir = tmpDir("bg-style-");
    writeFileSync(join(dir, "style.json"), "{坏");
    expect(loadStyle(join(dir, "style.json"))).toEqual(emptyStyle());
    const s = emptyStyle();
    const now = Date.now();
    addGame(s, game({ at: now }));
    expect(weeklySummary(s, now)).toBeNull();
    addGame(s, game({ at: now }));
    addGame(s, game({ at: now, result: "you" }));
    expect(weeklySummary(s, now)).toMatch(/^和主人下五子棋（这一周 3 局）：.*最近 3 局 1 胜 2 负。$/);
  });
});
