// 报给她的事（接口 1.37，src/deeds.ts）：每种事报出去的 kind、轻重、ref、句子长度；没有 cirra.deeds、被主线拒了都不出错。

import { tmpdir } from "node:os";
import { tmpDir } from "./tmp-dir.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PluginDeed } from "cirra-plugins-kit/api";
import { BondStore, STAGES, emptyBond } from "../src/bond.js";
import { DEEDS, reportAlbum, reportDeed, reportFirstWins, reportSettled, stageWatcher, type DeedId } from "../src/deeds.js";

const host = () => {
  const got: PluginDeed[] = [];
  const warns: unknown[][] = [];
  return { got, warns, cirra: { deeds: { report: (d: PluginDeed) => (got.push(d), "recorded" as const) }, log: { info() {}, warn: (...a: unknown[]) => void warns.push(a), error() {} } } };
};

describe("事迹表", () => {
  const cases: [DeedId, Parameters<typeof reportDeed>[2], Partial<PluginDeed>][] = [
    ["stage", { stage: 1 }, { kind: "stage", weight: "big", ref: "1" }],
    ["stage", { stage: 4 }, { kind: "stage", weight: "big", ref: "4" }],
    ["first-win", { game: "go", level: "normal" }, { kind: "first-win", weight: "medium", ref: "go:normal" }],
    ["first-win", { game: "xiangqi", level: "hard" }, { kind: "first-win", weight: "medium", ref: "xiangqi:hard" }],
    ["primer-done", { game: "go" }, { kind: "primer-done", weight: "medium", ref: "go" }],
    ["primer-done", { game: "xiangqi" }, { kind: "primer-done", weight: "medium", ref: "xiangqi" }],
    ["graduate", { game: "gomoku" }, { kind: "graduate", weight: "big", ref: "gomoku", text: "下五子棋出师了：连着三盘指点没让她拦过。" }],
    ["games", { games: 500 }, { kind: "games", weight: "medium", ref: "500", text: "和她下棋满 500 盘了（三种棋一起算）。" }],
    ["album", { page: "20261117-120000-ab12", game: "go", why: "第 87 手翻盘" }, { kind: "album", weight: "small", ref: "20261117-120000-ab12", text: "把一盘围棋收进了棋谱本（第 87 手翻盘）。" }],
    ["album", { page: "p1", game: "xiangqi" }, { kind: "album", weight: "small", ref: "p1", text: "把一盘象棋收进了棋谱本。" }],
  ];
  it.each(cases)("%s %j：kind、轻重、ref 对，句子不超 80 字、不空", (id, arg, want) => {
    const h = host();
    expect(reportDeed(h.cirra, id, arg)).toBe("recorded");
    expect(h.got).toHaveLength(1);
    expect(h.got[0]).toMatchObject(want);
    expect(h.got[0].text.length).toBeGreaterThan(0);
    expect(h.got[0].text.length).toBeLessThanOrEqual(80);
    expect(h.got[0].kind).toMatch(/^[a-z][a-z0-9_-]{0,31}$/);
  });

  it("每个阶段的句子都不超 80 字", () => {
    for (let k = 1; k < STAGES.length; k++) expect(DEEDS.stage.text({ stage: k }).length).toBeLessThanOrEqual(80);
  });

  it("没有 cirra.deeds：回 null，不出错", () => {
    expect(reportDeed({}, "stage", { stage: 1 })).toBeNull();
    expect(reportDeed({ deeds: undefined }, "primer-done", { game: "go" })).toBeNull();
  });

  it("主线拒了（没写权限、字段不对）：记一条警告，回 null，不往外抛", () => {
    const h = host();
    const cirra = {
      ...h.cirra,
      deeds: {
        report: (): never => {
          throw new Error("要在 plugin.json 的 permissions 写 deeds");
        },
      },
    };
    expect(reportDeed(cirra, "stage", { stage: 1 })).toBeNull();
    expect(h.warns).toHaveLength(1);
  });
});

describe("一局交给棋缘以后（reportSettled）", () => {
  it("第一次赢、出师、满百盘各报一件；别的 firsts（输给她、第一盘）不报", () => {
    const h = host();
    reportSettled(h.cirra, "go", { firsts: ["win:go:hard", "lost:go:normal", "game:go", "games:1000"], graduated: true });
    expect(h.got.map((d) => [d.kind, d.ref])).toEqual([
      ["first-win", "go:hard"],
      ["graduate", "go"],
      ["games", "1000"],
    ]);
  });

  it("什么都没有：不报", () => {
    const h = host();
    reportSettled(h.cirra, "gomoku", { firsts: [] });
    expect(h.got).toEqual([]);
  });
});

describe("收进棋谱本", () => {
  it("为什么收取第一条算法写的；只有「你自己收的」不写理由", () => {
    const h = host();
    reportAlbum(h.cirra, { id: "a", game: "gomoku", reasons: [{ key: "you", text: "你自己收的" }] });
    reportAlbum(h.cirra, { id: "b", game: "gomoku", reasons: [{ key: "first-win", text: "第一次在「认真下」赢她" }, { key: "goods", text: "这局下出了 3 次好棋" }] });
    expect(h.got.map((d) => [d.ref, d.text])).toEqual([
      ["a", "把一盘五子棋收进了棋谱本。"],
      ["b", "把一盘五子棋收进了棋谱本（第一次在「认真下」赢她）。"],
    ]);
  });

  it("理由最长的那几样（赌注、开局名）句子也不超 80 字", () => {
    const h = host();
    reportAlbum(h.cirra, { id: "c", game: "xiangqi", reasons: [{ key: "wager", text: `赌注局：${"不许悔棋".repeat(20)}` }] });
    expect(h.got[0].text.length).toBeLessThanOrEqual(80);
  });

  it("没有 cirra.deeds：不报，不出错", () => {
    expect(() => reportAlbum({}, { id: "a", game: "go", reasons: [] })).not.toThrow();
  });
});

describe("第一次赢她", () => {
  it("只认「认真下」和「不留手」两档，手下留情、别的 key 不报", () => {
    const h = host();
    reportFirstWins(h.cirra, ["win:gomoku:easy", "win:go:normal", "game:go", "lost:go:hard", "win:xiangqi:hard"]);
    expect(h.got.map((d) => d.ref)).toEqual(["go:normal", "xiangqi:hard"]);
  });
});

describe("棋缘到了新阶段", () => {
  it("存棋缘以后检查：开着以后新到的才报，到过的不重复，超量丢掉的下次再报", () => {
    const dir = tmpDir("bond-deeds-");
    const d0 = emptyBond();
    d0.stage = 1;
    d0.stages = [{ stage: 1, at: 1 }];
    const h = host();
    let over = false;
    const cirra = { ...h.cirra, deeds: { report: (d: PluginDeed) => (h.got.push(d), over ? ("over-limit" as const) : ("recorded" as const)) } };
    let check: () => void = () => {};
    const store = new BondStore(join(dir, "bond.json"), { report() {}, saved: () => check() });
    store.data = d0;
    check = stageWatcher(cirra, () => store.data);
    store.save();
    expect(h.got).toEqual([]);
    store.data.stage = 2;
    store.data.stages.push({ stage: 2, at: 2 });
    over = true;
    store.save();
    expect(h.got.map((d) => d.ref)).toEqual(["2"]);
    over = false;
    store.save();
    expect(h.got.map((d) => d.ref)).toEqual(["2", "2"]);
    store.save();
    expect(h.got).toHaveLength(2);
  });
});
