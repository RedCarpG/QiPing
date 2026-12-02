// 棋盘两边那两张纸（L1）：左边「对话」（神色、她说的、和她说、终局总评），右边「本局」（象棋记谱、围棋形势，下完了是复盘）。
//   node test/screens/shoot-l1-sides.mjs --out <目录> [--theme light,dark] [--only <名字片段>]
//   截：宽窗口（1600×900）象棋两边收着 / 两边展开 / 终局（复盘停在第 15 步）/ 点了「问她这一手 ›」（停在第 16 步）；中等窗口（1200×820）象棋两边展开、五子棋收着 / 展开；
//   窄窗口（390×760）五子棋拉开「对话」。
//   光影关着（同页面测试），真时钟（复盘要等分析）。要 Playwright（NODE_PATH）。截图不进 git，放仓库外。
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { lowerPriority } from "./nice.mjs";
import { serveWeb } from "./serve.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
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
  typeof opt("out") === "string"
    ? opt("out")
    : join(tmpdir(), "qiping-l1-sides"),
);
const THEMES = (
  typeof opt("theme") === "string" ? opt("theme") : "light"
).split(",");
const ONLY = typeof opt("only") === "string" ? opt("only").split(",") : null;
mkdirSync(OUT, { recursive: true });

const FAKE = `
  const q = new URLSearchParams(location.search);
  if (q.get("theme") === "dark") document.documentElement.dataset.theme = "dark";
  window.__sent = [];
  window.cirra = { send: (m) => window.__sent.push(m), onMessage: (fn) => { window.__deliver = fn; }, drag() {}, close() {}, onPause() {}, onResume() {} };
`;
const { server, base } = await serveWeb(FAKE, {});

const iccs = (t) =>
  (t.charCodeAt(0) - 97 + Number(t[1]) * 9) |
  ((t.charCodeAt(2) - 97 + Number(t[3]) * 9) << 7);
// 同 shoot-xq-review.mjs 那一盘的前 28 步：你执红，第 15 步车九平八送车
const GAME =
  "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5 h0h6 g7f5 g2e1 f5g7 b0c2 b7b3 a0b0 b3b0 h6h0 a9b9 g3g4 g5g4 h0h6 g7f5 b2b6 f5h6 e1g2 b9b6 e2e6 c7e6"
    .split(" ")
    .map(iccs);
const PREFS = {
  lighting: "off",
  collapsed: false,
  tab: "game",
  mode: "play",
  level: "normal",
  adaptOffered: true,
  adaptSeen: true,
  game: "xiangqi",
  xqSide: "red",
  sides: { xiangqi: "first" },
  talkLevel: "normal",
  afterTalk: true,
};
const LEFT = {
  type: "left",
  available: true,
  left: {
    round: 4,
    day: 71,
    dayMax: 100,
    low: false,
    ready: true,
    level: "normal",
  },
};
const her = (id, text, turn) => ({
  type: "her",
  id,
  kind: "moment",
  text,
  via: "model",
  done: true,
  turn,
});
const SAYS = [
  her("a", "当头炮啊，那我屏风马。", 2),
  her("b", "车出得挺快。", 9),
  her("c", "这车我先拿了，谢谢。", 16),
  her("d", "你这车又贴上来了。", 22),
  her("e", "这一手有点意思。", 27),
];
const REC = "R1";
const SUM_TEXT =
  "这盘输在第 15 步：车九平八一出来，炮2进3 白吃一个车。后面就没缓过来。";
const SUM = {
  type: "review-her",
  id: REC,
  turn: 0,
  done: true,
  text: SUM_TEXT,
  via: "model",
};
const AT15 = {
  type: "review-her",
  id: REC,
  turn: 15,
  done: true,
  text: "车九平八看着是出车，可八路正对着我的炮——炮2进3 直接吃车。该先车二平三，把车躲开再说。",
  via: "model",
};

const SIZES = { wide: [1600, 900], mid: [1200, 820], narrow: [390, 760] };

// 五子棋（方的棋盘）：中等窗口两边展开时纸要压到棋盘边上，看压多少
const C15 = "ABCDEFGHIJKLMNO";
const at15 = (n) => (15 - Number(n.slice(1))) * 15 + C15.indexOf(n[0]);
const GOMOKU = [
  "H8",
  "H9",
  "I7",
  "G9",
  "G7",
  "I9",
  "J6",
  "F9",
  "C3",
  "M13",
  "N2",
  "B14",
].map(at15);
const GM_SAYS = [
  her("c", "开局还算稳，你这手挂得早了点。", 2),
  her("d", "先手在我这儿，我往中间压一压，看你怎么应。", 5),
  her("b", "这一手有点意思。", 8),
];
const GM_PREFS = { ...PREFS, game: "gomoku" };
/** 截哪几场：尺寸、棋种、截哪几张。 */
const RUNS = [
  { sz: "wide", game: "xiangqi", names: ["1closed", "2open", "3end", "4ask"] },
  { sz: "mid", game: "xiangqi", names: ["2open"] },
  { sz: "mid", game: "gomoku", names: ["1closed", "2open"] },
  { sz: "narrow", game: "gomoku", names: ["2open"] },
];

lowerPriority();
const browser = await chromium.launch();
const variant = "l1";
for (const theme of THEMES)
  for (const { sz, game, names } of RUNS) {
    const [VW, VH] = SIZES[sz];
    const want = (name) =>
      !ONLY ||
      ONLY.some((o) => `${variant}-${theme}-${sz}-${game}-${name}`.includes(o));
    if (!names.some(want)) continue;
    const page = await browser.newPage({ viewport: { width: VW, height: VH } });
    page.on("pageerror", (e) =>
      console.error(variant, sz, "页面出错：", e.message),
    );
    await page.goto(`${base}?theme=${theme}`);
    await page.evaluate(() => document.fonts.ready);
    const deliver = (msgs) =>
      page.evaluate((ms) => ms.forEach((m) => window.__deliver(m)), msgs);
    const xq = game === "xiangqi";
    await deliver([
      { type: "prefs", prefs: xq ? PREFS : GM_PREFS, talkLevel: "normal" },
      LEFT,
    ]);
    if (xq)
      await page.evaluate(
        (mv) => window.__boardGamesSetup(mv, { game: "xiangqi", side: "red" }),
        GAME,
      );
    else
      await page.evaluate(
        (mv) => window.__boardGamesSetup(mv, { you: "black" }),
        GOMOKU,
      );
    await page.evaluate(() => window.__boardGamesHush?.());
    await deliver(xq ? SAYS : GM_SAYS);
    await page.waitForTimeout(700);
    await page.evaluate(() =>
      document.getAnimations().forEach((a) => {
        try {
          a.finish();
        } catch {}
      }),
    );
    const shot = async (name) => {
      const tag = `${variant}-${theme}-${sz}-${game}-${name}`;
      if (!names.includes(name) || !want(name)) return;
      await page.evaluate(
        () => (
          document.activeElement?.blur?.(),
          document.getAnimations().forEach((a) => {
            try {
              a.finish();
            } catch {}
          })
        ),
      );
      await page.screenshot({ path: join(OUT, `${tag}.png`) });
      console.log(tag);
    };
    await shot("1closed");
    // 展开：点纸签（钉住）。右边「本局」没东西（五子棋下着）时那条不出；窄窗口一次只开一张，只开「对话」
    await page.evaluate((narrow) => {
      document.getElementById("chat-toggle").click();
      if (!narrow && !document.getElementById("ledger").hidden)
        document.getElementById("ledger-toggle").click();
    }, sz === "narrow");
    await page.waitForTimeout(700);
    await shot("2open");
    if (!["3end", "4ask"].some((n) => names.includes(n) && want(n))) {
      await page.close();
      continue;
    }
    // 终局：你认输，进复盘停在第 15 步，她的总评和第 15 步的讲解
    await page.evaluate(() => {
      document.getElementById("act2").click();
    });
    await page.waitForTimeout(200);
    await page.evaluate(() => document.getElementById("confirm-yes").click());
    await deliver([{ type: "record-id", id: REC }]);
    await page.waitForTimeout(1500);
    await page.waitForFunction(
      () => document.querySelectorAll("#rv-points .cell.tp").length > 0,
      null,
      { timeout: 240000 },
    );
    await page.evaluate(() => window.__boardGamesAt(15));
    await page.waitForTimeout(2600);
    await deliver([SUM, AT15]);
    await page.waitForTimeout(800);
    await shot("3end");
    // 问她这一手：停在她那一步（第 16 步），点小笺上的「问她这一手 ›」，左边对话的输入框问的是这一步
    if (want("4ask")) {
      await page.evaluate(() => window.__boardGamesAt(16));
      await page.waitForTimeout(600);
      await page.click("#rv-askbtn");
      await page.waitForTimeout(700);
      await shot("4ask");
    }
    await page.close();
  }
await browser.close();
server.close();
