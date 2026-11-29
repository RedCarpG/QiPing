// 粒子（web/feel-dust.js、web/feel-drift.js、web/feel.js 的 spend）：位置是解析式（同一个 t 同一个样子、和问的先后无关）；
// 每一颗的寿命都在它那一下以内（跳到最后一颗不剩）；效果层一帧总数封顶；动效「少」「关」不起；平时那一层漂得有界、上限合起来在 120 以内。
// 终局的墨尘、纸灰（要真页面画字）和平时那一层停不停（暂停、窗口藏起来、动效）在 test/feel-dust.dom.test.ts。
// 不用真时钟：rAF、时间都是假的。
import { describe, expect, it } from "vitest";
import { createFeel, GRAINS_MAX } from "../web/feel.js";
import { DUST, drawGrains, dustLog, grainAt, grains, landDust } from "../web/feel-dust.js";
import { DRIFT, driftAt, driftMotes, homesOf, rainStreaks, streakAt } from "../web/feel-drift.js";
import { ASH_MAX } from "../web/feel-haze.js";

/** 假的 2d：什么都不画，记 fill / stroke 了几次。 */
function fakeG() {
  const n = { fill: 0, stroke: 0 };
  const g = new Proxy({} as Record<string, unknown>, {
    get: (t, k) => (k === "fill" ? () => n.fill++ : k === "stroke" ? () => n.stroke++ : k in t ? t[k as string] : () => ({ addColorStop: () => undefined, a: 1 })),
    set: (t, k, v) => ((t[k as string] = v), true),
  });
  return { g, n };
}
function fakeCanvas() {
  const { g } = fakeG();
  return { width: 0, height: 0, style: {} as Record<string, string>, getContext: () => g };
}
function fakeLoop() {
  let t = 0;
  let next: (() => void) | null = null;
  return {
    now: () => t,
    raf: (f: () => void) => ((next = f), 1),
    caf: () => (next = null),
    step(ms: number) {
      t += ms;
      const f = next;
      next = null;
      f?.();
    },
    pending: () => next !== null,
  };
}

const SPECS = ["paper", "goWood", "xqMove", "xqCap", "goCap", "win", "lose"] as const;

describe("粒子：解析式（web/feel-dust.js）", () => {
  it("同一个 t 同一个样子，和先问哪一刻无关", () => {
    for (const k of SPECS) {
      const list = grains(DUST[k], 7);
      const a = list.map((q) => grainAt(q, 333));
      // 乱序问一遍别的时刻，再问 333
      for (const t of [900, 10, 500, 0]) list.forEach((q) => grainAt(q, t));
      const b = list.map((q) => grainAt(q, 333));
      expect(b).toEqual(a);
      // 同一个种子再起一把，一模一样
      expect(grains(DUST[k], 7)).toEqual(list);
    }
  });

  it("上抛的落回盘上就停：z 不会是负的，落定以后不再动", () => {
    for (const k of ["paper", "goWood", "xqMove", "xqCap", "goCap"] as const) {
      for (const q of grains(DUST[k], 3)) {
        const land = q.delay + ((2 * q.vz) / q.g) * 1000;
        for (let u = 0; u <= q.delay + q.life; u += 17) {
          const p = grainAt(q, u);
          if (p) expect(p.z).toBeGreaterThanOrEqual(0);
        }
        const a = grainAt(q, land + 5);
        const b = grainAt(q, Math.min(q.delay + q.life - 1, land + 60));
        if (a && b && land + 60 < q.delay + q.life) {
          expect(b.x).toBeCloseTo(a.x, 9);
          expect(b.y).toBeCloseTo(a.y, 9);
        }
      }
    }
  });

  it("寿命不超过这一下剩下的时间：到头那一刻一颗不剩（finish 跳到最后时不留）", () => {
    for (const k of SPECS) {
      for (const room of [120, 300, 600, 1500]) {
        const list = grains(DUST[k], 11, { room });
        for (const q of list) {
          expect(q.delay + q.life).toBeLessThan(room);
          expect(grainAt(q, room)).toBeNull();
        }
      }
    }
  });

  it("每一处的颗数都不超过一帧的上限；提子按颗数分、总数封顶", () => {
    for (const k of SPECS) expect(DUST[k].n).toBeLessThanOrEqual(GRAINS_MAX);
    expect(DUST.goCapMax).toBeLessThanOrEqual(GRAINS_MAX);
    // 三处同时（落子 + 提子 + 象棋木屑）也不超过：真超了由 spend 截
    expect(GRAINS_MAX + ASH_MAX + DRIFT.max).toBeLessThanOrEqual(120);
  });

  it("动效「少」「关」不起", () => {
    for (const m of ["less", "off"]) expect(landDust(DUST.paper, "paper", { x: 0, y: 0, step: 20, motion: m })).toBeNull();
    expect(landDust(DUST.paper, "paper", { x: 0, y: 0, step: 20, motion: "normal" })).not.toBeNull();
  });
});

describe("粒子：效果层一帧的总数（web/feel.js 的 spend）", () => {
  it("几下一起播：一帧加起来最多 GRAINS_MAX 颗，先到先得；每帧重新发", () => {
    const loop = fakeLoop();
    const feel = createFeel({ fx: fakeCanvas(), big: fakeCanvas(), motion: () => "normal", raf: loop.raf, caf: loop.caf, now: loop.now, dpr: () => 1 });
    feel.resize(400);
    const per: number[][] = [];
    const want = 30;
    for (let i = 0; i < 3; i++) {
      per.push([]);
      const list = grains({ ...DUST.xqCap, n: want, delay: 0, life: [5000, 5000] }, i + 1);
      feel.play({
        dur: 1000,
        frame(c, t) {
          per[i].push(drawGrains(c, list, t, { cx: 200, cy: 200, step: 40, kind: "chip" }));
        },
      });
    }
    loop.step(100);
    loop.step(100);
    // 最后一帧：三下各画了多少
    const last = per.map((p) => p.at(-1) ?? 0);
    expect(last.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(GRAINS_MAX);
    expect(last[0]).toBe(want);
    expect(last[1]).toBe(GRAINS_MAX - want);
    expect(last[2]).toBe(0);
    // 跳到最后：粒子都淡完了（寿命 5 秒的这把被截在 dur 外的不算：这里只验证 finish 停得下来）
    feel.finish();
    expect(loop.pending()).toBe(false);
  });

  it("落子那一把：跳到最后（finish）那一帧一颗都不画", () => {
    const loop = fakeLoop();
    const feel = createFeel({ fx: fakeCanvas(), big: fakeCanvas(), motion: () => "normal", raf: loop.raf, caf: loop.caf, now: loop.now, dpr: () => 1 });
    feel.resize(400);
    const impact = 300;
    const dur = 900;
    const dust = landDust(DUST.paper, "paper", { x: 100, y: 100, step: 30, seed: 5, room: dur - impact, motion: "normal" })!;
    const drawn: number[] = [];
    feel.play({ dur, frame: (c, t) => void drawn.push(dust.draw(c, t - impact)) });
    loop.step(impact + 80);
    expect(drawn.at(-1)).toBeGreaterThan(0);
    feel.finish();
    expect(drawn.at(-1)).toBe(0);
    expect(loop.pending()).toBe(false);
  });
});

describe("平时的环境粒子（web/feel-drift.js）", () => {
  const bright = (x: number, y: number) => (x < 200 && y < 150 ? 0.9 : 0);
  it("家只挑在照得到的地方，最多 DRIFT.max 个；同一个光同一个样子", () => {
    const h = homesOf(bright, 600, 400);
    expect(h.length).toBeGreaterThan(5);
    expect(h.length).toBeLessThanOrEqual(DRIFT.max);
    for (const p of h) expect(bright(p.x, p.y)).toBeGreaterThan(0);
    expect(homesOf(bright, 600, 400)).toEqual(h);
    expect(homesOf(() => 0, 600, 400)).toEqual([]);
  });

  it("浮尘绕着家漂、有界，不会越漂越远；同一个 T 同一个样子", () => {
    const ms = driftMotes(homesOf(bright, 600, 400), 11, 1.2);
    for (const m of ms) {
      const lim = (m.ax + m.ay) * 1.5;
      for (const T of [0, 3.3, 100, 10_000, 1e6]) {
        const p = driftAt(m, T);
        expect(Math.hypot(p.x - m.hx, p.y - m.hy)).toBeLessThanOrEqual(lim);
        expect(p.a).toBeGreaterThanOrEqual(0);
        expect(p.a).toBeLessThanOrEqual(1);
        expect(driftAt(m, T)).toEqual(p);
      }
    }
  });

  it("水痕一直往窗那边走（反着光的方向）、走到头从起点再来，最多 DRIFT.rain 道", () => {
    const st = rainStreaks(homesOf(bright, 600, 400, 20), [0.6, 0.8]);
    expect(st.length).toBeLessThanOrEqual(DRIFT.rain);
    for (const s of st) {
      expect(s.ux).toBeCloseTo(-0.6);
      expect(s.uy).toBeCloseTo(-0.8);
      // 一小步一小步往前（同一趟里离起点越来越远）
      let last = -1;
      let wraps = 0;
      for (let T = 0; T < s.span * 2.5; T += 0.05) {
        const p = streakAt(s, T);
        const d = Math.hypot(p.x - s.x0, p.y - s.y0);
        if (d < last - s.run * 0.5) wraps++;
        else expect(d).toBeGreaterThanOrEqual(last - 1e-9);
        last = d;
      }
      expect(wraps).toBeGreaterThanOrEqual(1);
    }
  });
});
