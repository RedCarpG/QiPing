// 「声音」（docs/board-games-ui.md「声音」）的样音：用 OfflineAudioContext 把每种声音渲染成 WAV（每种 3 个变体），量时长、峰值。
//   node test/screens/render-sounds.mjs --out <仓库外的目录> [--volume s|m|l] [--only 名字前缀[,前缀…]]
// 渲染的是 web/sound-synth.js（和真的播放同一份合成，同一条总出口：音量 → 限幅），在 Playwright 的 Chromium 里跑（Node 没有 Web Audio）。
// 写出 <名字>-1.wav … -3.wav（48 kHz、16 位、单声道）和 levels.json（每个文件的时长、峰值 dBFS、均方根 dBFS）。样音不进 git。
// 「环境」（环境声，docs/board-games/gufeng-refs.md §3）的样音名字都以 amb- 开头（--only amb）：一直响的底每种一段（20–36 秒，
// 够听出有没有「一圈一圈」），稀疏的那几声单独各 3 个变体，再加几段合在一起的（底 + 按 AMBIENT_GAPS 排的点；鸟、炭火为了听得到排密了）。
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { lowerPriority } from "./nice.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, "..", "..", "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0 ? null : args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : true;
};
const OUT = resolve(typeof opt("out") === "string" ? opt("out") : join(tmpdir(), "qiping-sound"));
const VOL = typeof opt("volume") === "string" ? opt("volume") : "s";
const ONLY = typeof opt("only") === "string" ? opt("only") : null;
mkdirSync(OUT, { recursive: true });

const server = createServer((req, res) => {
  const p = normalize(decodeURIComponent((req.url ?? "/").split("?")[0])).replace(/^[\\/]+/, "");
  if (!p) {
    res.writeHead(200, { "content-type": "text/html" });
    return res.end("<!doctype html><meta charset=utf-8><title>render</title>");
  }
  const f = join(web, p);
  if (!f.startsWith(web) || !existsSync(f)) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { "content-type": f.endsWith(".js") ? "text/javascript" : "application/octet-stream" });
  res.end(readFileSync(f));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const port = /** @type {any} */ (server.address()).port;

lowerPriority();
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${port}/`);

const result = await page.evaluate(
  async ({ VOL, ONLY }) => {
    const S = await import("/sound-synth.js");
    const C = await import("/feel-capture.js");
    const M = await import("/feel-moments.js");
    const SR = 48000;
    // 每个样音：名字、长度（秒）、怎么排（t0 是开头留的 0.05 秒）
    const K = M.KEY;
    const goLand = (n) => {
      const p = C.floatPlan(n);
      return (i) => p.lead + i * p.gap + C.FLOAT.lift + C.FLOAT.fly;
    };
    // 底：1 秒淡入、末尾 1 秒淡出（真的接线是 4 秒交叉淡变）
    const bed = (c, o, t, secs, kind, opts) => {
      const g = c.createGain();
      g.gain.value = 0;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(1, t + 1);
      g.gain.setValueAtTime(1, secs - 1.1);
      g.gain.linearRampToValueAtTime(0, secs - 0.1);
      g.connect(o);
      S.BEDS[kind](c, g, t, opts).stop(secs);
      return g;
    };
    // 稀疏的一声一声：从 from 起每隔 gap（[最短, 最长] 秒）来一下，到 until
    const sparse = (r, from, until, gap, fn) => {
      for (let at = from + r() * gap[0]; at < until; at += gap[0] + r() * (gap[1] - gap[0])) fn(at);
    };
    const rainScene = (level, secs, thunderAt = []) => (c, o, t, r) => {
      bed(c, o, t, secs, "rain", { rng: r, level });
      // 小雨的点轻一点（和 web/ambient.js 一样）
      sparse(r, t + 1, secs - 1.5, S.AMBIENT_GAPS.drip[level], (at) => S.VOICES.drip(c, o, at, { rng: r, gain: level === "light" ? 0.7 : 1 }));
      for (const at of thunderAt) S.VOICES.thunder(c, o, at + S.THUNDER_LAG, { rng: r });
    };
    /** @type {[string, number, (ctx: any, out: any, t: number, rng: () => number) => void, number?][]} */
    const list = [
      ["drop-gomoku-you", 0.4, (c, o, t, r) => S.VOICES.stone(c, o, t, { rng: r })],
      ["drop-gomoku-her", 0.4, (c, o, t, r) => S.VOICES.stone(c, o, t, { rng: r, far: true })],
      ["drop-go-you", 0.7, (c, o, t, r) => S.VOICES.goStone(c, o, t, { rng: r })],
      ["drop-go-her", 0.7, (c, o, t, r) => S.VOICES.goStone(c, o, t, { rng: r, far: true })],
      ["drop-xiangqi-you", 0.4, (c, o, t, r) => S.VOICES.piece(c, o, t, { rng: r })],
      ["drop-xiangqi-her", 0.4, (c, o, t, r) => S.VOICES.piece(c, o, t, { rng: r, far: true })],
      [
        "key-gomoku",
        2.0,
        (c, o, t, r) => {
          S.VOICES.key(c, o, t, { rng: r, game: "gomoku" });
          for (let i = 0; i < 5; i++) S.VOICES.tap(c, o, t + (K.knock - K.impact + i * K.gap) / 1000, { rng: r, i });
        },
      ],
      ...[
        ["che", 6, "车吃马"],
        ["ma", 8, "马吃车"],
        ["pao", 8, "炮打马"],
        ["bing", 4, "兵吃卒"],
        ["xiang", 4, "象吃兵"],
        ["shi", 6, "士吃马"],
        ["jiang", 4, "帅吃卒"],
      ].map(([by, n]) => /** @type {any} */ ([
        `capture-xiangqi-${by}`,
        1.6,
        (c, o, t, r) => {
          const at = t + 0.45;
          S.VOICES.crack(c, o, at, { rng: r, n, by });
          for (const s of S.shardTimes(n, r)) S.VOICES.shard(c, o, at + 0.04 + s.at, { rng: r, gain: s.gain });
        },
      ])),
      ...[1, 3, 7, 15].map((n) => /** @type {any} */ ([
        `capture-go-${n}`,
        1.6,
        (c, o, t, r) => {
          for (const s of S.clinkPlan(n, goLand(n))) S.VOICES.clink(c, o, t + s.at / 1000, { rng: r, gain: s.gain });
        },
      ])),
      ...["che", "ma", "pao", "bing"].map((k) => /** @type {any} */ ([`check-${k}`, 2.1, (c, o, t, r) => S.VOICES.check(c, o, t + 0.65, { rng: r, piece: k })])),
      ["end-win-drum", 1.6, (c, o, t, r) => S.VOICES.drum(c, o, t, { rng: r })],
      ["end-lose-qing", 3.8, (c, o, t, r) => S.VOICES.qing(c, o, t, { rng: r })],
      ["end-draw", 2.0, (c, o, t, r) => S.VOICES.draw(c, o, t, { rng: r })],
      ["end-resign", 0.6, (c, o, t, r) => S.VOICES.resign(c, o, t, { rng: r })],
      ["pin-up", 3.2, (c, o, t, r) => S.VOICES.pin(c, o, t, { rng: r })],
      ["block", 0.3, (c, o, t, r) => S.VOICES.block(c, o, t, { rng: r })],
      ["stuck-xiangqi", 0.4, (c, o, t, r) => S.VOICES.stuck(c, o, t, { rng: r })],
      ["guard-xiangqi", 0.9, (c, o, t, r) => S.VOICES.guard(c, o, t, { rng: r })],
      // ── 窗外 ──
      ["amb-rain-light", 24, rainScene("light", 24), 1],
      ["amb-rain", 24, rainScene("rain", 24), 1],
      ["amb-rain-storm", 36, rainScene("storm", 36, [3, 20]), 1],
      ["amb-rain-storm-bed", 20, (c, o, t, r) => void bed(c, o, t, 20, "rain", { rng: r, level: "storm" }), 1],
      ["amb-wind", 30, (c, o, t, r) => void bed(c, o, t, 30, "wind", { rng: r }), 1],
      ["amb-snow", 20, (c, o, t, r) => void bed(c, o, t, 20, "snow", { rng: r }), 1],
      ["amb-insects", 30, (c, o, t, r) => void bed(c, o, t, 30, "insects", { rng: r }), 1],
      ...S.DRIP_ON.map((on) => /** @type {any} */ ([`amb-drip-${on}`, 0.4, (c, o, t, r) => S.VOICES.drip(c, o, t, { rng: r, on })])),
      // 一种材质配着雨的底连着滴 10 秒
      ...S.DRIP_ON.map((on) => /** @type {any} */ ([
        `amb-rain-on-${on}`,
        10,
        (c, o, t, r) => {
          bed(c, o, t, 10, "rain", { rng: r, level: "rain" });
          sparse(r, t + 1, 9, S.AMBIENT_GAPS.drip.rain, (at) => S.VOICES.drip(c, o, at, { rng: r, on }));
        },
        1,
      ])),
      ["amb-fire", 24, (c, o, t, r) => void bed(c, o, t, 24, "fire", { rng: r }), 1],
      ["amb-thunder", 9, (c, o, t, r) => S.VOICES.thunder(c, o, t, { rng: r })],
      ...[...S.BIRDS, ...S.NIGHT_BIRDS].map((kind) => /** @type {any} */ ([`amb-bird-${kind}`, 3.2, (c, o, t, r) => S.VOICES.bird(c, o, t, { rng: r, kind })])),
      ["amb-crackle", 1.2, (c, o, t, r) => S.VOICES.crackle(c, o, t, { rng: r })],
      ["amb-watch", 3.6, (c, o, t, r) => S.VOICES.watch(c, o, t, { rng: r })],
      // 合在一起的：晴的白天，照游戏里真的节奏排 4 分钟（第 5 秒起第一阵；一阵两到五声，两阵之间静 1–4 分钟）
      [
        "amb-scene-day",
        240,
        (c, o, t, r) => {
          for (let at = 5; at < 232; ) {
            const bout = S.birdBout(r);
            for (const b of bout) if (at + b.at < 234) S.VOICES.bird(c, o, at + b.at, { rng: r, kind: b.kind });
            at += bout.at(-1).at + S.AMBIENT_GAPS.bird[0] + r() * (S.AMBIENT_GAPS.bird[1] - S.AMBIENT_GAPS.bird[0]);
          }
        },
        1,
      ],
      // 只听一阵一阵的样子（不等）：三阵连着放，中间各隔 6 秒
      [
        "amb-scene-day-bouts",
        75,
        (c, o, t, r) => {
          let at = 1;
          for (let k = 0; k < 3; k++) {
            const bout = S.birdBout(r);
            for (const b of bout) if (at + b.at < 70) S.VOICES.bird(c, o, at + b.at, { rng: r, kind: b.kind });
            at += bout.at(-1).at + 6;
          }
        },
        1,
      ],
      // 暖季的夜：虫声 + 第 10 秒一声更鼓
      [
        "amb-scene-night-warm",
        30,
        (c, o, t, r) => (bed(c, o, t, 30, "insects", { rng: r }), S.VOICES.watch(c, o, 10, { rng: r }), S.VOICES.bird(c, o, 18, { rng: r, kind: "owl" })),
        1,
      ],
      // 冷季的夜：炭火的底 + 按真的间隔排的噼啪 + 第 16 秒一声更鼓 + 第 22 秒一声猫头鹰
      [
        "amb-scene-night-cold",
        30,
        (c, o, t, r) => {
          bed(c, o, t, 30, "fire", { rng: r });
          sparse(r, t + 1, 28, S.AMBIENT_GAPS.crackle, (at) => S.VOICES.crackle(c, o, at, { rng: r }));
          const w = S.wallOf(c, o);
          S.VOICES.watch(c, w, 16, { rng: r });
          S.VOICES.bird(c, w, 22, { rng: r, kind: "owl" });
        },
        1,
      ],
      // 和落子比响度：雨 + 每 2.5 秒一颗围棋子（你的、她的轮着）
      [
        "amb-rain-with-stones",
        16,
        (c, o, t, r) => {
          const amb = c.createGain();
          amb.gain.value = S.AMBIENT_LEVEL;
          amb.connect(o);
          rainScene("rain", 16)(c, S.wallOf(c, amb), t, r);
          for (let i = 0; i < 5; i++) S.VOICES.goStone(c, o, 2.5 + i * 2.5, { rng: r, far: i % 2 === 1 });
        },
        1,
      ],
    ];
    const out = [];
    for (const [name, secs, fn, variants = 3] of list) {
      if (ONLY && !ONLY.split(",").some((p) => name.startsWith(p))) continue;
      for (let v = 1; v <= variants; v++) {
        const ctx = new OfflineAudioContext(1, Math.ceil(SR * secs), SR);
        const m = S.master(ctx, S.VOLUMES[VOL]);
        // 「环境」屋外的声音隔着窗和墙（和 web/ambient.js 一样走 wallOf）；炭火、噼啪在屋里；冷季的夜、和落子比的那两段自己分
        const inside = /^amb-(fire|crackle|scene-night-cold|rain-with-stones)/.test(name) || !name.startsWith("amb-");
        // 「环境」整体那一级响度（和 web/ambient.js 一样）；和落子比的那一段里只有雨过这一级
        const amb = ctx.createGain();
        amb.gain.value = S.AMBIENT_LEVEL;
        amb.connect(m.input);
        const to = name.startsWith("amb-") && name !== "amb-rain-with-stones" ? amb : m.input;
        fn(ctx, inside ? to : S.wallOf(ctx, to), 0.05, S.seeded(v * 7919 + name.length));
        const buf = await ctx.startRendering();
        const d = buf.getChannelData(0);
        let peak = 0;
        let last = 0;
        let sq = 0;
        for (let i = 0; i < d.length; i++) {
          const a = Math.abs(d[i]);
          sq += a * a;
          if (a > peak) peak = a;
          if (a > 0.0005) last = i;
        }
        // 16 位 PCM
        const pcm = new Int16Array(d.length);
        for (let i = 0; i < d.length; i++) pcm[i] = Math.max(-32768, Math.min(32767, Math.round(d[i] * 32767)));
        let bin = "";
        const u8 = new Uint8Array(pcm.buffer);
        for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
        out.push({ name: `${name}-${v}`, peak, dbfs: 20 * Math.log10(peak || 1e-9), audible: (last + 1) / SR - 0.05, rms: 10 * Math.log10(sq / d.length || 1e-12), b64: btoa(bin), n: d.length });
      }
    }
    return out;
  },
  { VOL, ONLY },
);
await browser.close();
server.close();

/** WAV 头 + 16 位单声道 PCM。 */
function wav(pcm, sr) {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sr, 24);
  h.writeUInt32LE(sr * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
const levels = {};
for (const r of result) {
  writeFileSync(join(OUT, `${r.name}.wav`), wav(Buffer.from(r.b64, "base64"), 48000));
  levels[r.name] = { peakDbfs: +r.dbfs.toFixed(1), rmsDbfs: +r.rms.toFixed(1), audibleSec: +r.audible.toFixed(2) };
  console.log(`${r.name.padEnd(28)} peak ${r.dbfs.toFixed(1).padStart(6)} dBFS  rms ${r.rms.toFixed(1).padStart(6)} dBFS  ${r.audible.toFixed(2)} s`);
}
writeFileSync(join(OUT, "levels.json"), JSON.stringify({ volume: VOL, levels }, null, 2));
console.log(`→ ${OUT}`);

// 一页能直接点着听的（同目录的 index.html）
const groups = new Map();
for (const r of result) {
  const g = r.name.replace(/-\d$/, "");
  if (!groups.has(g)) groups.set(g, []);
  groups.get(g).push(r.name);
}
const rows = [...groups].map(([g, ns]) => `<tr><th>${g}</th>${ns.map((n) => `<td><audio controls preload="none" src="${n}.wav"></audio></td>`).join("")}</tr>`).join("\n");
writeFileSync(
  join(OUT, "index.html"),
  `<!doctype html><meta charset="utf-8"><title>棋枰声音样音</title><style>body{font:14px system-ui;margin:16px}th{text-align:left;padding-right:12px;font-weight:500}audio{height:32px;width:220px}</style>
<h1>棋枰声音样音（音量 ${VOL}；amb- 开头的是「环境」环境声）</h1><table>${rows}</table>`,
);
