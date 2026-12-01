// 游历打通一趟（关主那一关赢下）的截图，真页面：三种棋各跳到关主那一关，照正常的落子路子赢下来，截终局大字「胜」和印「通关」。
//   node test/screens/shoot-journey-clear.mjs [--out <目录>] [--only gomoku|xiangqi|go] [--dark] [--phone]
//   出图（默认 test/screens/journey-clear/，不进 git）：clear-<棋>-<宽窗口 wide | 手机 phone>[-dark]-big-<k>.png（大字那几帧：赢下那一步以后每 150 毫秒一帧，假时钟拨的）、
//   ...-hold.png（大字播完：「通关」印、纸签「看这一趟」、那一行引导）。
// 怎么赢（插件那一半是真的，src/journey.ts 用 esbuild 编一份，交上去的这一关照样核）：
//   象棋：走到关主那一格时，把这一关的开局换成一步杀（双车：i1 车走到 i10 将死），页面再走那一步；
//   五子棋：setup 摆你四颗连着（她的几颗摆在别处），再点第五颗；
//   围棋：setup 你在 E 路摆一道墙、她每手都停，再按 P 停一手，两边都停了数子。
// 光影不开，动效照产品默认（正常），大字照播。要 Playwright（NODE_PATH）、esbuild。
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launchBrowser } from "./launch.mjs";
import { serveWeb } from "./serve.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const esbuild = require("esbuild");
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
const web = join(root, "web");
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf(`--${k}`);
  return i < 0
    ? null
    : args[i + 1] && !args[i + 1].startsWith("--")
      ? args[i + 1]
      : true;
};
const OUT = resolve(
  typeof opt("out") === "string" ? opt("out") : join(here, "journey-clear"),
);
const ONLY = typeof opt("only") === "string" ? opt("only") : null;
mkdirSync(OUT, { recursive: true });

const tmp = mkdtempSync(join(tmpdir(), "shoot-clear-"));
process.on("exit", () => rmSync(tmp, { recursive: true, force: true })); // 出错中途退出也删
const built = await esbuild.build({
  entryPoints: [join(root, "src", "journey.ts")],
  bundle: true,
  format: "esm",
  platform: "node",
  outfile: join(tmp, "journey.mjs"),
  logLevel: "silent",
  write: false,
});
writeFileSync(join(tmp, "journey.mjs"), built.outputFiles[0].contents);
const J = await import(pathToFileURL(join(tmp, "journey.mjs")).href);
const { nodeById } = await import(
  pathToFileURL(join(web, "journey", "map.js")).href
);

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, { web });

const STAGE = 3;
const LEFT = {
  type: "left",
  available: true,
  left: {
    round: 9,
    day: 71,
    dayMax: 100,
    low: false,
    ready: true,
    level: "normal",
  },
};
const O = { at: 1_700_000_000_000, stage: STAGE, seed: () => 7 };
const KITS = { gomoku: J.GOMOKU_KIT, xiangqi: J.XIANGQI_KIT, go: J.GO_KIT };
/** 象棋的一步杀：黑将 d10，红车 a9 封住第 9 行，i1 的车走到 i10 将死（红帅 e1，不和将照面）。 */
/** 连拍：赢下那一步以后每 STEP_MS 一帧，一共 FRAMES 帧（象棋将死那一下的将军要先播完，大字晚一点起）。 */
const STEP_MS = 150;
const FRAMES = 22;
const XQ_MATE = { fen: "3k5/R8/9/9/9/9/9/9/9/4K3R w - - 0 1", move: "i0i9" };

/** 走到最后一层前面：除了关主的格都过了，停在地图上。 */
function bossRun(game) {
  const d = J.emptyJourney();
  d.stats = { ...d.stats, walked: 6, cleared: 3, seriousMax: 2 };
  J.handle(d, { type: "journey-start", serious: 0, game }, O);
  J.handle(d, { type: "journey-pick", id: null, drop: null, game }, O);
  const run = d.active;
  const path = [];
  let at = run.map.layers[0][0];
  path.push(at.id);
  for (let l = 1; l < 5; l++) {
    at = nodeById(run.map, at.next[0]);
    path.push(at.id);
  }
  d.active = {
    ...run,
    at: at.id,
    path,
    phase: "map",
    offer: null,
    level: null,
    cards: [],
    passed: path.map((id) => ({
      node: id,
      type: nodeById(run.map, id).type,
      ms: 150_000,
      attempt: 1,
    })),
    playMs: path.length * 150_000,
  };
  return d;
}

/** 五子棋：找一行连着五个空点（不挨着边），你摆前四颗，她的四颗摆在离得远的空点；回 { setup, last }（名字，你先还是她先照 turn）。 */
function gomokuWin(cells, you, turn) {
  const N = 15;
  const name = (i) => `${"ABCDEFGHIJKLMNO"[i % N]}${N - Math.floor(i / N)}`;
  const empty = (i) => !cells[i];
  let row = null;
  for (let y = 3; y < 12 && !row; y++)
    for (let x = 2; x + 6 < N && !row; x++) {
      const line = [0, 1, 2, 3, 4, 5, 6].map((k) => y * N + x + k);
      if (line.every(empty)) row = line.slice(1, 6);
    }
  const far = [];
  for (let i = 0; i < N * N && far.length < 5; i++)
    if (
      empty(i) &&
      !row.some((r) => Math.abs(Math.floor(r / N) - Math.floor(i / N)) < 3)
    )
      far.push(i);
  const mine = row.slice(0, 4);
  const hers = far;
  const setup = [];
  let t = turn;
  while (mine.length || (t !== you && hers.length)) {
    if (t === you) {
      if (!mine.length) break;
      setup.push(name(mine.shift()));
    } else setup.push(name(hers.shift()));
    t = t === you ? 3 - you : you;
  }
  // 轮到她：再给她一手，好让最后一颗是你落的
  if (t !== you) setup.push(name(hers.shift()));
  return { setup, last: name(row[4]) };
}

const { browser } = await launchBrowser(chromium, { lit: false });

async function shoot(game, { phone, dark }) {
  const tag = `${game}-${phone ? "phone" : "wide"}${dark ? "-dark" : ""}`;
  const page = await browser.newPage({
    viewport: phone
      ? { width: 390, height: 844 }
      : { width: 1200, height: 780 },
    deviceScaleFactor: 2,
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  page.on("pageerror", (e) => console.error(tag, "页面出错：", e.message));
  // 页面用 Playwright 的时钟（平时照常走）：赢下那一步前停住，再一帧帧往前拨，连拍不受截图快慢影响
  await page.clock.install();
  await page.goto(`${base}?theme=${dark ? "dark" : "light"}`);
  await page.evaluate(() => document.fonts.ready);
  const d = bossRun(game);
  const kit = KITS[game];
  const deliver = (msgs) =>
    page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
  const push = () =>
    deliver([
      {
        type: "journey",
        game,
        view: { ...J.journeyView(d, STAGE, kit), last: null },
      },
    ]);
  const prefs = {
    lighting: "off",
    collapsed: false,
    tab: "primer",
    mode: "journey",
    level: "adaptive",
    adaptOffered: true,
    adaptSeen: true,
    game,
    talkLevel: "normal",
    primerSeen: { xiangqi: true, go: true },
  };
  await deliver([{ type: "prefs", prefs, talkLevel: "normal" }, LEFT]);
  await push();
  await page.evaluate((g) => window.__boardGamesPrimer.journey(g), game);
  const errs = [];
  /** 页面发来的 journey-* 照真的交给插件那一半；tweak 在推回去之前改一下这一份（换象棋那一关的开局）。 */
  const pump = async (tweak = null) => {
    for (let k = 0; k < 20; k++) {
      const sent = await page.evaluate(() => window.__sent.splice(0));
      const js = sent.filter(
        (m) => typeof m.type === "string" && m.type.startsWith("journey-"),
      );
      if (!js.length) break;
      for (const m of js) {
        const msg = J.parseJourneyMsg(m);
        if (!msg) continue;
        for (const e of J.handle(d, msg, O))
          if (e.kind === "error") errs.push(e);
      }
      tweak?.(d);
      await push();
      await page.waitForTimeout(80);
    }
  };
  const snap = () => page.evaluate(() => window.__boardGamesPrimer.snapshot());
  const call = (fn, ...a) =>
    page.evaluate(
      ([f, x]) => window.__boardGamesPrimer.test()[f](...x),
      [fn, a],
    );
  await pump();
  await call("choose", d.active.map.layers[5][0].id);
  await page.evaluate(() =>
    [...document.querySelectorAll("#primer-list button")]
      .find((b) => b.textContent === "不赌，直接进")
      ?.click(),
  );
  await pump((dd) => {
    const lv = dd.active?.level;
    if (game === "xiangqi" && lv && lv.spec.fen !== XQ_MATE.fen) {
      lv.spec = { ...lv.spec, fen: XQ_MATE.fen, herFirst: false };
      delete lv.spec.from;
    }
  });
  await page.waitForFunction(
    () => window.__boardGamesPrimer.snapshot().level?.state === "ready",
    null,
    { timeout: 20_000 },
  );
  // 关主登场播完（竖写「关主」、名字的朱印）
  await page.waitForTimeout(2600);
  const s0 = await snap();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  if (game === "xiangqi") await call("tap", XQ_MATE.move);
  else if (game === "gomoku") {
    const w = gomokuWin(s0.level.cells, d.active.level.spec.you, s0.level.turn);
    await call("setup", w.setup);
    await call("tap", w.last);
  } else {
    // 围棋 9 路：E 路一道墙（你执黑），她每手都停；再你停一手，两边都停了数子
    const wall = ["E1", "E2", "E3", "E4", "E5", "E6", "E7", "E8", "E9"];
    const setup = [];
    for (const c of wall) setup.push(c, "pass");
    await call("setup", setup);
    await page.focus("#board");
    await page.keyboard.press("p");
  }
  // 大字、印是页面这边定的，不等插件回话：先连拍，再把这一关交给插件（它回「这一趟完了」，纸签换成「看这一趟」）
  for (let k = 0; k < FRAMES; k++) {
    await page.clock.runFor(STEP_MS);
    await page.screenshot({
      path: join(OUT, `clear-${tag}-big-${String(k).padStart(2, "0")}.png`),
    });
  }
  await page.clock.resume();
  await pump();
  await page.waitForTimeout(3500);
  await page.mouse.move(2, 2);
  await page.screenshot({ path: join(OUT, `clear-${tag}-hold.png`) });
  const out = await page.evaluate(() => {
    const s = window.__boardGamesPrimer.snapshot();
    const seal = document.getElementById("seal");
    return {
      大字: s.big,
      印: seal.dataset.text,
      印样子: seal.className,
      上沿: document.getElementById("status").textContent,
      纸签: document.getElementById("act3").textContent,
      引导: document.getElementById("gohint").hidden
        ? null
        : document.getElementById("gohint").textContent,
      留着: s.held,
    };
  });
  console.log(
    tag,
    JSON.stringify({
      ...out,
      这一趟: d.active ? d.active.phase : `完了（${d.history.at(-1)?.why}）`,
      插件报错: errs.map((e) => e.message ?? e.why ?? e),
    }),
  );
  await page.close();
}

const games = ["xiangqi", "gomoku", "go"].filter((g) => !ONLY || ONLY === g);
const looks =
  opt("phone") || opt("dark")
    ? [{ phone: !!opt("phone"), dark: !!opt("dark") }]
    : [
        { phone: false, dark: false },
        { phone: true, dark: false },
      ];
for (const g of games) for (const l of looks) await shoot(g, l);
await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });
