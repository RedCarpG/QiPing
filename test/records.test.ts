// 对局记录（docs/minigames-ai.md §3.10）：一局一个文件、index.json、攒 2 秒写一次、留最近 200 局、清掉、id 以外的路径不碰。
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ID, Records, newId } from "../src/records.js";
import { rng } from "./helpers.js";

const T0 = new Date(2026, 10, 15, 21, 40, 12).getTime();
let dir: string;
let clock = T0;
const make = (keep?: number) => new Records(dir, { now: () => clock, rng: rng(7), ...(keep ? { keep } : {}) });
const meta = { mode: "play" as const, level: "normal" as const, you: "black" as const };

beforeEach(() => {
  dir = join(tmpDir("bg-records-"), "records");
  clock = T0;
});
afterEach(() => vi.useRealTimers());

describe("对局记录", () => {
  it("id 是时间 + 4 位随机；文件按月分文件夹", () => {
    const id = newId(T0, () => 0.64);
    expect(id).toMatch(/^20261115-214012-[0-9a-f]{4}$/);
    const r = make();
    const g = r.begin(meta);
    expect(ID.test(g.id)).toBe(true);
    expect(r.fileOf(g.id)).toBe(join(dir, "2026-11", `${g.id}.json`));
    expect(existsSync(join(dir, "2026-11", `${g.id}.json`))).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, "index.json"), "utf8")).rows[0].id).toBe(g.id);
  });

  it("走子、她说的、你问的攒 2 秒写一次；一局完了马上写；index 里有几手、几句", () => {
    vi.useFakeTimers();
    const r = make();
    const g = r.begin(meta);
    r.addMove({ cell: 112, by: "you", score: null, diff: null });
    r.addTalk({ turn: 1, who: "her", via: "model", kind: "opening", text: "又下天元？" });
    r.addTalk({ turn: 1, who: "you", via: "pet", text: "我是不是要赢了" });
    const file = r.fileOf(g.id)!;
    expect(JSON.parse(readFileSync(file, "utf8")).moves).toHaveLength(0);
    vi.advanceTimersByTime(2000);
    const saved = JSON.parse(readFileSync(file, "utf8"));
    expect(saved.moves).toHaveLength(1);
    expect(saved.talk.map((t: { via: string }) => t.via)).toEqual(["model", "pet"]);
    r.scoreMove(1, 15, 0);
    r.end("her", true);
    const after = JSON.parse(readFileSync(file, "utf8"));
    expect(after.meta).toMatchObject({ result: "her", resigned: true, turns: 1 });
    expect(after.moves[0]).toMatchObject({ score: 15, diff: 0 });
    expect(make().list().rows[0]).toMatchObject({ id: g.id, result: "her", turns: 1, herSaid: 1, youAsked: 1, reviewed: false });
  });

  it("索引坏了、被删了：从各月的对局文件重建，坏的那份放到一边；下一局不会把以前的局挤掉", () => {
    const r = make();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      clock = T0 + i * 60_000;
      const g = r.begin(meta);
      r.addMove({ cell: 112 + i, by: "you", score: null, diff: null });
      r.end("her", false);
      ids.push(g.id);
    }
    writeFileSync(join(dir, "index.json"), '{"v":1,"rows":[{"id":"2026');
    const again = make();
    expect(again.list().rows.map((x) => x.id)).toEqual([...ids].reverse());
    expect(readdirSync(dir).some((f) => f.startsWith("index.json.bad-"))).toBe(true);
    clock = T0 + 10 * 60_000;
    again.begin(meta);
    expect(make().list().rows).toHaveLength(6);
    // 整个索引没了也一样
    rmSync(join(dir, "index.json"));
    expect(make().list().rows).toHaveLength(6);
  });

  it("悔棋退回去；一手没下就开新局的那局扔掉", () => {
    const r = make();
    const a = r.begin(meta);
    r.addMove({ cell: 112, by: "you", score: null, diff: null });
    r.addMove({ cell: 113, by: "her", score: null, diff: null });
    r.truncate(0);
    expect(r.current!.moves).toHaveLength(0);
    clock += 1000;
    const b = r.begin(meta);
    expect(r.list().rows.map((x) => x.id)).toEqual([b.id]);
    expect(existsSync(r.fileOf(a.id)!)).toBe(false);
  });

  it("留最近 200 局：第 201 局时最早那局的文件和索引行都没了", { timeout: 30_000 }, () => {
    const r = make();
    const ids: string[] = [];
    for (let k = 0; k < 201; k++) {
      clock = T0 + k * 60_000;
      ids.push(r.begin(meta).id);
      r.addMove({ cell: 112, by: "you", score: null, diff: null });
    }
    r.flush();
    const { rows, total } = r.list(0, 1000);
    expect(total).toBe(200);
    expect(rows[0].id).toBe(ids[200]);
    expect(rows.map((x) => x.id)).not.toContain(ids[0]);
    expect(existsSync(r.fileOf(ids[0])!)).toBe(false);
    expect(existsSync(r.fileOf(ids[1])!)).toBe(true);
    // 列表一次 30 条，往下再读
    expect(r.list(30, 30).rows[0].id).toBe(ids[170]);
  });

  it("封着的那一局超出 keep 也留着；解了封，下次开局时清掉", () => {
    let sealedId: string | null = null;
    const r = new Records(dir, { now: () => clock, rng: rng(7), keep: 3, sealed: (id) => id === sealedId });
    const start = () => {
      clock += 60_000;
      const { id } = r.begin(meta);
      r.addMove({ cell: 112, by: "you", score: null, diff: null });
      return id;
    };
    sealedId = start();
    const first = sealedId;
    r.park();
    const rest = [start(), start(), start(), start()];
    expect(r.list().rows.map((x) => x.id)).toEqual([rest[3], rest[2], rest[1], first]);
    expect(existsSync(r.fileOf(first)!)).toBe(true);
    expect(existsSync(r.fileOf(rest[0])!)).toBe(false);
    sealedId = null;
    start();
    expect(r.list().rows).toHaveLength(3);
    expect(existsSync(r.fileOf(first)!)).toBe(false);
  });

  it("读一局：id 不对、文件坏了回 null；不碰别的路径", () => {
    const r = make();
    const g = r.begin(meta);
    r.addMove({ cell: 112, by: "you", score: null, diff: null });
    r.flush();
    expect(make().load(g.id)?.moves).toHaveLength(1);
    expect(r.load("../../stats")).toBeNull();
    expect(r.fileOf("..\\x")).toBeNull();
    writeFileSync(r.fileOf(g.id)!, "{坏的");
    expect(make().load(g.id)).toBeNull();
  });

  it("复盘讲过的存进那一局；索引里标「复盘过」", () => {
    const r = make();
    const g = r.begin(meta);
    r.addMove({ cell: 112, by: "you", score: null, diff: null });
    r.end("you", false);
    clock += 60_000;
    r.begin(meta);
    r.saveReview(g.id, { point: [9, "就是这里"] });
    expect(make().load(g.id)?.review?.points["9"]).toBe("就是这里");
    expect(make().list().rows.find((x) => x.id === g.id)?.reviewed).toBe(true);
  });

  it("清掉对局记录：全删，正在下的这一局从头记", () => {
    const r = make();
    const a = r.begin(meta);
    r.addMove({ cell: 112, by: "you", score: null, diff: null });
    r.end("her", false);
    clock += 60_000;
    const b = r.begin(meta);
    r.clear();
    expect(r.list().rows.map((x) => x.id)).toEqual([b.id]);
    expect(existsSync(r.fileOf(a.id)!)).toBe(false);
    expect(readdirSync(dir).sort()).toEqual(["2026-11", "index.json"]);
  });
});
