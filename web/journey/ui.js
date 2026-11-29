// 游历页面里和棋种无关的那一半（docs/board-games/journey-design.md §4、speech-ui-code.md §6）：棋盘那一块换成的列表——没开、首页、地图、三选一、茶歇、棋摊、没过、完了；
// 侧边栏「游历」页里的「带着的卡」「刚完的那一趟」；放弃、选格、拿卡、棋摊的交易、列表里的键盘。
// 五子棋（web/journey-view.js，R2）和象棋（web/xiangqi-journey-view.js，R3）共用；一关里怎么下、棋盘怎么画在各自的文件里。
//
// env：ctx（页面那一套：send、render、listBox）、game、title（「五子棋」「象棋」）、homeRules（首页那一行规矩）、
// data()（插件推来的那一份）、boss(id)（关主）、levelName(node)、dropLevel()（放弃 / 再来一次前把这一关收起来）、narrow()。

import { CHARGE_MAX, GRADES, KIND_NAME, gradeText, maxGrade, WAYS, WAY_NEED, cardById, wayCount, wayOf, waysOf, wouldMake } from "./cards.js";
import { TYPE_NAME, nodeById } from "./map.js";
import { RATIONS, activeCards, choices, gradeOf, honable, isV2, wagerFor } from "./run.js";
import { SEAL, entrySide, layoutSheet, sheetHeights, sheetSvg } from "./sheet.js";
import { journeySkies, markOf, markSvg, skyLabel } from "./weather.js";
import { placeNames } from "../poems.js";

/** 「现在在这」的小人：斗笠、一点头、两笔腿、一根杖（currentColor）。 */
const WALKER = '<svg viewBox="0 0 26 34" width="100%" height="100%"><path d="M2 11.5Q13 1.5 24 11.5Q13 9.6 2 11.5Z" fill="currentColor"/><circle cx="13" cy="14.2" r="2.7" fill="currentColor"/><path d="M13 16.6Q10.6 23.5 7.6 32.4M13 16.6Q15 23.6 18.4 32.2M13.2 19.4L19.6 22.4M20.6 15.6L18.8 33" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" fill="none"/></svg>';

/** 干粮：几个小点（吃掉的空着）+「2 份」。旧一趟（v1）没有。 */
export function foodEl(n) {
  const box = el("span", "jr-food");
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", `干粮 ${n} 份`);
  for (let k = 0; k < RATIONS; k++) box.append(el("i", k < n ? "on" : ""));
  return box;
}

/** 这一趟还能输几次的那一句：新的一趟写干粮，旧一趟写「再来一次」。 */
export const livesText = (r) => (isV2(r) ? `干粮 ${r.rations ?? 0} 份` : `还能再来 ${r.retries} 次`);

export const END_NAME = { clear: "打通了", fail: "这一趟到此为止", quit: "放弃了这一趟" };
export const PLAY_TYPES = new Set(["start", "puzzle", "game", "defend", "elite", "odd", "boss"]);

export const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** 按钮（k：列表里方向键能挑到）。 */
export const btn = (text, cls, on, k = true) => {
  const b = el("button", cls, text);
  b.type = "button";
  if (k) b.dataset.k = "1";
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    on();
  });
  return b;
};

export function createJourneyUi(env) {
  const ctx = env.ctx;
  const send = (m) => ctx.send({ ...m, game: env.game });
  let sel = 0;
  let dropFor = null; // 三选一、棋摊：满了要先扔一张（{ kind, id }）
  let betFor = null; // 赌注：点了一格、这一格有诅咒可背，先问一页（格子 id）
  let serious = 0;
  let showLast = false;
  let quitArmed = 0;
  let error = null;
  let errorAt = 0;
  // 地图那张纸（远山、路）：方向键挑格时不用重画
  let sheetCache = { key: "", svg: "" };

  const data = () => env.data();
  const run = () => data()?.active ?? null;

  // ── 一趟里的选择 ─────────────────────────────

  /** 走到一格。这一格有赌注可下（底子）：先问一页（bet 是 true / false 时就是问过了）。 */
  function chooseNode(id, bet = null) {
    const r = run();
    if (!r || !choices(r).includes(id)) return;
    if (bet === null && wagerFor(r, id)) {
      betFor = id;
      sel = 0;
      ctx.render();
      return;
    }
    betFor = null;
    send({ type: "journey-choose", node: id, wager: bet === true });
  }

  function leaveBet() {
    betFor = null;
    sel = 0;
    ctx.render();
  }

  function pickCard(id, drop = null) {
    const r = run();
    if (!r || r.phase !== "pick") return;
    const c = id ? cardById(id) : null;
    if (c && !c.instant && r.cards.length >= 5 && !drop) {
      dropFor = { kind: "pick", id };
      ctx.render();
      return;
    }
    dropFor = null;
    send({ type: "journey-pick", id, drop });
  }

  function stallTake(id, drop = null) {
    const r = run();
    if (!r || r.phase !== "stall") return;
    if (id && r.cards.length + 2 > 5 && !drop) {
      dropFor = { kind: "stall", id };
      ctx.render();
      return;
    }
    dropFor = null;
    send({ type: "journey-stall", id, drop });
  }

  function quit() {
    const r = run();
    if (!r) return;
    const go = () => {
      quitArmed = 0;
      env.dropLevel();
      send({ type: "journey-quit" });
    };
    // 测试里先 armQuit 的：直接放弃
    if (Date.now() - quitArmed <= 4000) return go();
    // 放弃这一关 = 这一趟结束：页面那一层先问一句（和认输、作废新局一样的小笺）
    if (ctx.confirm) {
      ctx.confirm({ say: r.phase === "level" ? "放弃这一关？这一趟就结束了。" : "放弃这一趟？", yes: "放弃", no: "接着走", onYes: go });
      return;
    }
    // 没有页面那一层（单测）：点两次
    quitArmed = Date.now();
    ctx.render();
  }

  /** 插件推来新的一份以后：不在三选一、棋摊了就不再要扔牌；不在茶歇了就不看上一关。 */
  function sync() {
    const r = run();
    const d = data();
    if (d?.seriousMax !== undefined) serious = Math.min(serious, d.seriousMax);
    if (r && r.phase !== "pick" && r.phase !== "stall") dropFor = null;
    if (!r || r.phase !== "map" || (betFor && !choices(r).includes(betFor))) betFor = null;
    if (r?.phase !== "tea") showLast = false;
  }

  function fail(why) {
    error = why;
    errorAt = Date.now();
    ctx.render();
  }

  // ── 列表 ─────────────────────────────

  /** 列表里（地图、三选一……）能按的那几个按钮，按顺序。 */
  const listButtons = () => Array.from(ctx.listBox.querySelectorAll("button:not([disabled])[data-k]"));

  /** 列表里的键：方向键挑、回车定、Esc 都不要（三选一）。回 true 吃掉了。 */
  function listKey(e) {
    const k = e.key;
    const r = run();
    const bs = listButtons();
    if (!bs.length) return false;
    if (k === "ArrowLeft" || k === "ArrowUp" || k === "ArrowRight" || k === "ArrowDown") {
      e.preventDefault();
      const d = k === "ArrowLeft" || k === "ArrowUp" ? -1 : 1;
      sel = (sel + d + bs.length) % bs.length;
      ctx.render();
      listButtons()[sel]?.focus();
      return true;
    }
    if (k === "Enter" || k === " ") {
      e.preventDefault();
      (listButtons()[sel] ?? bs[0]).click();
      return true;
    }
    if (k === "Escape" && betFor) {
      e.preventDefault();
      leaveBet();
      return true;
    }
    if (k === "Escape" && r?.phase === "pick") {
      e.preventDefault();
      pickCard(null);
      return true;
    }
    return false;
  }

  /** 棋盘的位置换成列表：没开、地图、三选一、茶歇、棋摊、没过、完了。 */
  /** 上一次画的是哪一页（阶段 + 走到哪），换页才把挑着的那一格滚进来。 */
  let lastPage = "";
  function renderList(box) {
    const keepFocus = box.contains(document.activeElement) ? listButtons().indexOf(document.activeElement) : -1;
    const keepScroll = box.scrollTop;
    box.textContent = "";
    box.classList.add("jr");
    //：和启蒙课表一样占棋盘那一整块、放不下就在里面滚。以前不给大小，内容比 #wrap 高时
    // 上下溢出：760 宽时关主卡压进上沿，窄窗口底下的图例、提示压着抽屉条
    const wrap = box.closest("#wrap");
    if (wrap) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
      box.style.width = `${Math.max(240, Math.min(wrap.clientWidth - 8, 56 * rem))}px`;
      box.style.height = `${Math.max(200, wrap.clientHeight - 8)}px`;
    }
    const r = run();
    const d = data();
    if (!d) {
      box.append(el("p", "pr-title", "游历"), el("p", "pr-note", "她在翻地图……"));
      return;
    }
    if (!d.open) {
      box.append(el("p", "pr-title", "游历"), el("p", "pr-note", "你们再熟一点（到了「熟识」）她才带你去游历。先下几盘吧。"));
      return;
    }
    if (!r) renderHome(box);
    else if (r.phase === "map" && betFor && choices(r).includes(betFor)) renderBet(box, r, betFor);
    else if (r.phase === "map") renderMap(box, r);
    else if (r.phase === "pick") renderPick(box, r);
    else if (r.phase === "tea") renderTea(box, r);
    else if (r.phase === "stall") renderStall(box, r);
    else if (r.phase === "failed") renderFailed(box, r);
    else if (r.phase === "end") renderEnd(box, r);
    else if (r.phase === "level") box.append(el("p", "pr-note", "她在摆题……"));
    const bs = listButtons();
    if (sel >= bs.length) sel = 0;
    bs.forEach((b, k) => b.classList.toggle("sel", k === sel));
    if (keepFocus >= 0) bs[Math.min(keepFocus, bs.length - 1)]?.focus({ preventScroll: true });
    // 放不下在里面滚：重画照旧停在原处；换了一页（进地图、走到下一层）时把挑着的那一格滚进来（窄窗口里「开局」在最底下）
    const page = r ? `${r.phase}|${r.at}|${betFor ?? ""}` : "home";
    box.scrollTop = page === lastPage ? keepScroll : 0;
    if (page !== lastPage) {
      lastPage = page;
      const b = bs[sel];
      if (b && box.scrollHeight > box.clientHeight + 1) {
        const d = b.getBoundingClientRect();
        const bb = box.getBoundingClientRect();
        if (d.bottom > bb.bottom - 8) box.scrollTop += d.bottom - bb.bottom + 24;
      }
    }
  }

  function renderHome(box) {
    const d = data();
    box.append(el("p", "pr-title", `游历 · ${env.title}`));
    const last = d.last;
    if (last) {
      const b = el("div", "jr-boss");
      b.append(el("span", "jr-k", "上一趟"), el("b", "", END_NAME[last.why]), el("span", "", `到第 ${last.layer + 1} 层 · 过了 ${last.levels} 关 · ${last.minutes} 分钟`));
      if (last.unlocked?.length) b.append(el("span", "jr-rules", `卡池多了 ${last.unlocked.map((id) => `「${cardById(id)?.name}」`).join("")}`));
      box.append(b);
    }
    box.append(el("p", "pr-note", "一趟 6 层：开局、几关题和局、茶歇、棋摊，顶上是她当关主。出发先挑一张规则卡，过一关再三选一拿一张。带 3 份干粮：输一关吃一份、这一关重来，吃完这一趟到头。一趟 15–30 分钟，能停，下回接着走。"));
    box.append(el("p", "pr-note jr-rule", env.homeRules));
    // 路数（先做了五子棋）：卡分几路，同一路凑齐 3 张成路
    const ways = waysOf(env.game);
    if (ways.length) box.append(el("p", "pr-note jr-rule", `卡分${["", "一", "两", "三"][ways.length] ?? ways.length}路：${ways.map((w) => w.name).join("、")}。同一路凑齐 ${WAY_NEED} 张成路，多一条那一路的规则。`));
    // 险途：打通一趟才开第 1 档。没开之前不摆这一行（以前只有一个「没有」框着，看不懂是什么）
    if ((d.seriousMax ?? 0) > 0) {
      const row = el("div", "jr-serious");
      row.setAttribute("role", "radiogroup");
      row.setAttribute("aria-label", "险途几档");
      row.append(el("span", "lbl", "险途"));
      for (let n = 0; n <= d.seriousMax; n++) {
        const b = btn(n === 0 ? "没有" : `${n} 档`, `chip${n === serious ? " on" : ""}`, () => {
          serious = n;
          ctx.render();
        });
        b.setAttribute("role", "radio");
        b.setAttribute("aria-checked", String(n === serious));
        row.append(b);
      }
      box.append(row);
    }
    if (serious > 0) box.append(el("p", "pr-note", `${serious} 档：${d.serious?.slice(1, serious + 1).join("")}`));
    box.append(btn("出发", "chip ink jr-go", () => send({ type: "journey-start", serious })));
    const h = d.history ?? [];
    if (h.length) {
      box.append(el("div", "lbl", "最近几趟"));
      const ul = el("ul", "jr-hist");
      for (const e of h) ul.append(el("li", "", `${END_NAME[e.why]} · 到第 ${e.layer + 1} 层 · 过了 ${e.levels} 关 · ${e.minutes} 分钟 · 关主「${env.boss(e.boss)?.name ?? ""}」`));
      box.append(ul);
    }
    box.append(el("p", "note jr-stats", `卡池 ${d.pool?.length ?? 0} 张 · 走完 ${d.stats?.walked ?? 0} 趟 · 打通 ${d.stats?.cleared ?? 0} 趟`));
  }

  /**
   * 地图：一张舆图。纸上几层淡墨远山，关主在最高那座山尖上（一枚大朱框印写名字）；
   * 每一格是路边一枚小印（一个字）、下面一行小字：走过的朱底、现在在的那格旁边一个戴斗笠的小人、能去的朱框（按钮）、没到的淡墨。
   * 走过的路一笔墨、能去的路淡墨、别的路淡墨点线。摆在哪、山和路怎么画在 sheet.js；这里管印、小人、键盘和读屏。
   * 放不下（窄窗口、矮窗口）就按最矮能看清的高度画，在棋盘那一块里滚（那一套）。
   */
  function renderMap(box, r) {
    const boss = env.boss(r.boss.id);
    const bossName = boss?.name ?? "";
    // 看了静帧定的：顶上以前三行（关主一句、这一趟背着什么、她带的路数）收成一排小签，
    // 细说明鼠标移上去（title）、或点一下签在下面露一行；底下的图例、「挑一格往上走」那两行不要了（键盘的说法挪进读屏的 aria-label）
    const top = el("div", "jr-boss jr-chips");
    const more = el("p", "jr-chip-more");
    more.hidden = true;
    const chips = el("div", "jr-chip-row");
    const full = [];
    const chip = (k, v, tip, hot = false) => {
      const c = el("button", hot ? "jr-chip hot" : "jr-chip");
      c.type = "button";
      c.title = tip;
      c.append(el("small", "", k), el("b", "", v));
      c.addEventListener("click", (e) => {
        e.stopPropagation();
        const same = !more.hidden && more.dataset.k === k;
        for (const x of chips.children) x.classList.toggle("on", !same && x === c);
        more.hidden = same;
        more.dataset.k = k;
        more.textContent = tip;
      });
      chips.append(c);
      full.push(`${k}${v}：${tip}`);
    };
    chip("关主", `「${bossName}」`, boss?.plain ?? "");
    // 关主定的规矩：这一趟你都背着（以前写「带着：」，读不出是关主带着还是你带着）
    for (const id of r.boss.rules) {
      const c = cardById(id);
      chip("背着", `「${c?.name ?? ""}」`, `${c?.kind === "curse" ? "诅咒：" : ""}${c?.text ?? ""}`, true);
    }
    // 关主带的路数（新规矩的一趟）：地图一开就亮出来，好挑克它的路数
    if (isV2(r) && boss?.way && WAYS[boss.way]) chip("她带", WAYS[boss.way].name, (boss.hand ?? []).map((h) => `「${h.name}」${h.note}`).join("；"), true);
    top.setAttribute("aria-label", full.join("。"));
    top.append(chips, more);
    box.append(top);
    const can = choices(r);
    const thin = env.narrow();
    const map = el("div", "jr-map skies");
    map.classList.toggle("thin", thin);
    map.setAttribute("role", "group");
    map.setAttribute("aria-label", `游历地图：${r.map.layers.length} 层，顶上是关主「${bossName}」${can.length ? "。挑一格往上走：方向键挑、回车定" : ""}`);
    box.append(map);
    // 纸多大：宽是这一块的宽；高尽量让整张图在这一块里放得下（底下的图例、提示也算上），放不下按最矮的、在里面滚
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 10;
    const w = map.clientWidth || 480;
    const H = sheetHeights(rem, bossName);
    const bb = box.getBoundingClientRect();
    const mapTop = map.getBoundingClientRect().top - bb.top + box.scrollTop;
    const tail = thin ? 0.6 * rem : 1.6 * rem;
    const room = (box.clientHeight || H.best) - mapTop - tail;
    let h = Math.max(H.min, Math.min(H.max, room));
    map.style.height = `${h}px`;
    // 段落的外边距之类算不准：量一下还溢出多少，再让掉（不低于最矮能看清的高）
    const over = box.scrollHeight - box.clientHeight;
    if (over > 0 && h > H.min) {
      h = Math.max(H.min, h - over);
      map.style.height = `${h}px`;
    }
    const lay = layoutSheet(r.map, { w, h, rem, bossName });
    const walked = [];
    for (let k = 1; k < r.path.length; k++) walked.push([r.path[k - 1], r.path[k]]);
    const open = r.at ? can.map((id) => [r.at, id]) : [];
    const svgKey = `${w}|${h}|${rem}|${r.path.join(",")}|${r.at}|${can.join(",")}|${bossName}`;
    if (svgKey !== sheetCache.key) sheetCache = { key: svgKey, svg: sheetSvg(r.map, lay, { rem, walked, open, bossName }) };
    map.innerHTML = sheetCache.svg;
    const L = r.map.layers.length;
    // 每层的天（docs/board-games/gufeng-refs.md §5）：左边一列墨线小记号，提前看得到前面什么天；光影关着也画
    const skies = journeySkies(r.seed, r.game ?? env.game, L, r.serious ?? 0);
    const places = placeNames(r.seed, r.game ?? env.game, skies);
    for (let l = 0; l < L; l++) {
      const ys = r.map.layers[l].map((n) => lay.pos[n.id]?.y).filter(Number.isFinite);
      if (!ys.length) continue;
      const mk = el("span", "jr-sky");
      mk.dataset.layer = String(l);
      mk.dataset.mark = markOf(skies[l]);
      mk.title = `第 ${l + 1} 层 · ${skyLabel(skies[l])}`;
      mk.setAttribute("aria-hidden", "true");
      mk.innerHTML = markSvg(mk.dataset.mark);
      mk.style.top = `${ys.reduce((a, y) => a + y, 0) / ys.length}px`;
      map.append(mk);
      // 这一层的地名（gufeng-refs.md §9.3）：从诗句里摘的两三个字，写在记号底下
      const name = places[l]?.place;
      if (name) {
        const pl = el("span", "jr-place", name);
        pl.dataset.layer = String(l);
        pl.setAttribute("aria-hidden", "true");
        pl.style.top = mk.style.top;
        mk.title = `第 ${l + 1} 层「${name}」 · ${skyLabel(skies[l])}`;
        map.append(pl);
      }
    }
    for (let l = 0; l < L; l++) {
      for (const n of r.map.layers[l]) {
        const p = lay.pos[n.id];
        const visited = r.path.includes(n.id);
        const here = r.at === n.id;
        const isOpen = can.includes(n.id);
        const isBoss = n.type === "boss";
        const label = TYPE_NAME[n.type];
        const state = here ? "（现在在这）" : visited ? "（走过）" : isOpen ? "（能走）" : "";
        const b = isOpen ? btn("", "jr-node open", () => chooseNode(n.id)) : el("span", "jr-node");
        b.dataset.id = n.id;
        b.dataset.type = n.type;
        if (visited) b.classList.add("done");
        if (here) b.classList.add("here");
        if (isBoss) b.classList.add("boss");
        if (n.type === "elite") b.classList.add("elite");
        const seal = el("span", "jr-seal");
        seal.setAttribute("aria-hidden", "true");
        for (const ch of isBoss ? [...(bossName || "主")] : [SEAL[n.type] ?? label[0]]) seal.append(el("span", "", ch));
        seal.style.rotate = `${p.rot}deg`;
        const cap = el("span", "jr-cap", isBoss ? "关主" : label);
        cap.setAttribute("aria-hidden", "true");
        b.append(seal, cap);
        b.style.left = `${p.x}px`;
        b.style.top = `${p.y}px`;
        // 往上能到哪（以前窄窗口每格下面写一行「↑ 局 / 题」；现在路都画着，读屏照样念）
        const up = n.next.length && !isBoss ? `，往上到 ${n.next.map((id) => TYPE_NAME[nodeById(r.map, id).type]).join("、")}` : "";
        b.setAttribute("aria-label", `${l + 1} 层${places[l]?.place ? `「${places[l].place}」` : ""} ${isBoss ? `关主「${bossName}」` : label}${state}，${skyLabel(skies[l])}${up}`);
        b.title = `第 ${l + 1} 层 · ${isBoss ? `关主「${bossName}」` : label} · ${skyLabel(skies[l])}${here ? " · 现在在这" : visited ? " · 走过" : isOpen ? " · 能去（回车定）" : ""}`;
        if (!isOpen) b.setAttribute("role", "img");
        map.append(b);
        // 还没出发时小人站在山脚（开局那格旁边）
        if (here || (!r.at && l === 0)) {
          // 现在在这：路边一个戴斗笠的小人（一笔墨），站在印的右边；贴着右边沿就站左边
          const fig = el("span", "jr-walker");
          fig.setAttribute("aria-hidden", "true");
          fig.innerHTML = WALKER;
          // 站在走过来的那条路的另一边（路拐进印的侧边，能去的路从印顶上走）；贴着边就只能站里面
          const prev = r.path.length > 1 ? lay.pos[r.path.at(-2)] : null;
          const free = prev ? -entrySide(prev, p, w, rem) : 1;
          const right = p.x + 3.9 * rem > w ? false : p.x - 3.9 * rem < 0 ? true : free > 0;
          fig.style.left = `${p.x + (right ? 1.75 : -1.75) * rem}px`;
          fig.style.top = `${p.y}px`;
          if (!right) fig.classList.add("left");
          map.append(fig);
        }
      }
    }
  }

  /**
   * 一张卡。o.on：点了做什么（没有就是只给看的）；o.grade：磨到第几级（0 初 · 1 精 · 2 化）；o.up：卡底写「磨过以后：……」（底子；写的是下一级）。
   * 能磨的卡名字右边一枚小签「初 / 精 / 化」（精是朱底，化再套一圈白边）；磨不了的没有签。
   * 路数（新的一趟）：卡面右上一枚路数的印（一个字）；手上已经有这一路的卡是朱底，还没有的是墨框。
   */
  function cardBox(id, o = {}) {
    const c = cardById(id);
    const curse = c.kind === "curse";
    const r0 = run();
    const way = isV2(r0) && c.way ? WAYS[c.way] : null;
    // 旧一趟（v1）没有「初 / 精」：不画签
    const graded = !!c.fine && isV2(run());
    const grade = graded ? Math.min(maxGrade(id), o.grade ?? 0) : 0;
    const fine = grade > 0;
    const top = grade >= maxGrade(id);
    const saidNow = fine ? `${GRADES[grade]}：${gradeText(id, grade)}` : "";
    const b = btn("", `jr-card${curse ? " curse" : ""}${c.rare ? " rare" : ""}`, o.on ?? (() => {}), !!o.on);
    if (!o.on) b.disabled = true;
    // 卡上只留一句（text）；长说明（how）常和它是同一个意思，挪到悬停和侧边栏「带着的卡」展开以后
    const name = el("b", "jr-name", c.name);
    if (graded) {
      const g = el("span", `jr-grade${fine ? " fine" : ""}${grade >= 2 ? " top" : ""}`, GRADES[grade]);
      g.setAttribute("aria-hidden", "true");
      name.append(g);
    }
    b.append(el("span", "jr-kind", `${KIND_NAME[c.kind]}${c.rare ? " · 少见" : ""}${way ? ` · ${way.name}` : ""}${way && c.grows ? " · 会长" : ""}`), name, el("span", "jr-text", fine ? `${c.text} ${saidNow}` : c.text));
    if (way) {
      b.classList.add("way");
      b.append(sealEl(way, (wayCount(r0?.cards ?? [])[way.id] ?? 0) > 0));
    }
    if (o.up && graded && !top) {
      const up = el("span", "jr-up", `磨过以后（${GRADES[grade + 1]}）：`);
      up.append(el("i", "", gradeText(id, grade + 1)));
      // 能磨两次的（解局）：再写一句第三级
      if (grade + 2 <= maxGrade(id)) up.append(`　再磨（${GRADES[grade + 2]}）：`, el("i", "", gradeText(id, grade + 2)));
      b.append(up);
    }
    if (c.how) b.title = c.how;
    b.setAttribute("aria-label", `${curse ? "诅咒 " : ""}${c.name}${graded ? `（${GRADES[grade]}）` : ""}${way ? `，${way.name}这一路` : ""}：${c.text}${fine ? ` ${saidNow}` : ""}${o.up && graded && !top ? ` 磨过以后（${GRADES[grade + 1]}）：${gradeText(id, grade + 1)}` : ""}`);
    return b;
  }

  const isFine = (r, id) => !!r.fine?.includes(id);
  /** 手上这张磨到第几级（run.js 的 gradeOf）。 */
  const gradeIn = (r, id) => gradeOf(r, id);

  /** 路数的印：一个字。on：朱底（手上有这一路的卡 / 侧边栏里成了路）；不然墨框。 */
  function sealEl(way, on) {
    const s = el("span", `jr-way${on ? " on" : ""}`, way.seal);
    s.setAttribute("aria-hidden", "true");
    return s;
  }

  /** 拿了这一张会成路的那一行：「拿「投石」：石阵 2 → 3，成路「石墙」——每盘开局……」。不会成路回 null。 */
  function comboLine(r, id) {
    const w = isV2(r) ? wouldMake(r.cards, id) : null;
    if (!w) return null;
    const way = WAYS[w];
    const p = el("p", "jr-combo", `拿「${cardById(id).name}」：`);
    p.append(el("b", "", `${way.name} ${WAY_NEED - 1} → ${WAY_NEED}，成路「${way.made.name}」`), `——${way.made.text}`);
    return p;
  }

  function renderPick(box, r) {
    const node = r.passed.at(-1);
    const n = r.offer.cards.length;
    const these = `这${["", "一", "两", "三", "四"][n] ?? n}张`;
    // 出发那一次（底子）：还没上地图，先挑一张带上
    if (r.offer.start) {
      box.append(el("p", "pr-title", "出发 · 先挑一张带上"));
      box.append(el("p", "pr-note", "这一趟从这张卡起头。往后每过一关再拿一张，最多带 5 张。"));
    } else box.append(el("p", "pr-title", node ? `过了${TYPE_NAME[node.type]} · 拿一张` : "拿一张"));
    if (dropFor) return renderDrop(box, r, (drop) => pickCard(dropFor.id, drop));
    if (r.offer.wager) box.append(el("p", "pr-note", "赌注赢了：多一张可挑，里面有一张少见的。"));
    const row = el("div", "jr-cards");
    for (const id of r.offer.cards) row.append(cardBox(id, { on: () => pickCard(id), up: isV2(r) }));
    box.append(row);
    // 哪一张拿了会成路：底下一行朱字
    for (const id of r.offer.cards) {
      const line = comboLine(r, id);
      if (line) box.append(line);
    }
    box.append(btn("都不要", "chip", () => pickCard(null)));
    box.append(
      el(
        "p",
        "note",
        r.offer.start
          ? `${these}这一趟已经定了。名字旁边写「初」的卡，茶歇时能磨成「精」。${waysOf(env.game).length ? `右上的印是路数，同一路凑齐 ${WAY_NEED} 张成路。` : ""}←→ 挑 · 回车 拿 · Esc 都不要`
          : `${these}这一趟已经定了，重来也是${these}；最多带 5 张，现在 ${r.cards.length} 张。${waysOf(env.game).length && isV2(r) ? `同一路凑齐 ${WAY_NEED} 张成路。` : ""}←→ 挑 · 回车 拿 · Esc 都不要`,
      ),
    );
  }

  /**
   * 赌注（底子）：点了一格、这一格有诅咒可背，进关前问一页。默认停在「不赌，直接进」；Esc 回地图。
   * 背着它过了这一关三选一变四选一、必有少见的；输了照常吃一份干粮；只管这一关。
   */
  function renderBet(box, r, id) {
    const node = nodeById(r.map, id);
    const curse = wagerFor(r, id);
    box.append(el("p", "pr-title", `${env.levelName(node)} · 下不下赌注`));
    box.append(el("p", "pr-note", "进这一关之前，可以和她赌一把：多背这一张诅咒。"));
    const row = el("div", "jr-wager");
    row.append(cardBox(curse));
    const ul = el("ul");
    ul.append(el("li", "", "只管这一关，过了就放下。"));
    const win = el("li", "", "过了：三选一变");
    win.append(el("b", "", "四选一"), "，里面", el("b", "", "必有一张少见的"), "。");
    const lose = el("li", "", "输了：照常吃一份干粮（现在 ");
    lose.append(foodEl(r.rations ?? 0), ` ${r.rations ?? 0} 份）。`);
    ul.append(win, lose);
    row.append(ul);
    box.append(row);
    const acts = el("div", "jr-row");
    acts.append(btn("不赌，直接进", "chip ink", () => chooseNode(id, false)), btn("下赌注", "chip jr-bet", () => chooseNode(id, true)), btn("回地图", "chip", leaveBet));
    box.append(acts);
    box.append(el("p", "note", "哪一张诅咒这一趟已经定了。←→ 挑 · 回车 定 · Esc 回地图"));
  }

  function renderDrop(box, r, done) {
    box.append(el("p", "pr-note", "带满 5 张了：先扔一张。"));
    const row = el("div", "jr-cards small");
    for (const id of r.cards) row.append(cardBox(id, { on: () => done(id), grade: gradeIn(r, id) }));
    box.append(row);
    box.append(
      btn("算了", "chip", () => {
        dropFor = null;
        ctx.render();
      }),
    );
  }

  /** 茶歇（底子）：三样里挑一样，一样一栏——补一份干粮、磨一张卡（初 → 精）、去一张卡；也可以什么都不要。 */
  function renderTea2(box, r) {
    box.append(el("p", "pr-title", "茶歇"));
    box.append(el("p", "pr-note", "不下棋。挑一样："));
    const grid = el("div", "jr-tea");
    const col = (title, note) => {
      const s = el("section");
      s.setAttribute("aria-label", title);
      const p = el("p", "", note);
      s.append(el("h4", "", title), p);
      grid.append(s);
      return { s, p };
    };
    const n = r.rations ?? 0;
    const food = col("补一份干粮", "现在 ");
    food.p.append(foodEl(n), ` ${n} 份，最多 ${RATIONS} 份。`);
    if (n < RATIONS) food.s.append(btn("补一份", "chip ink", () => send({ type: "journey-tea", ration: true })));
    else food.s.append(el("p", "", "干粮是满的，不用补。"));
    // 讨一次悔棋：和补干粮叠在第一栏。这一趟多一次悔棋，哪一关用都行，用掉就没了；最多攒 1 次
    const stack = el("div", "jr-tea-stack");
    grid.append(stack);
    stack.append(food.s);
    const undo = col("讨一次悔棋", "这一趟多一次悔棋，哪一关用都行，用掉就没了。最多攒 1 次。");
    stack.append(undo.s);
    if ((r.undos ?? 0) > 0) undo.s.append(el("p", "", "已经讨过一次，还没用。"));
    else undo.s.append(btn("讨一次", "chip", () => send({ type: "journey-tea", undo: true })));
    const hone = col("磨一张卡", "初 → 精，这一趟里一直算。有的卡还能再磨一次到「化」。");
    const can = honable(r);
    for (const id of can) hone.s.append(cardBox(id, { on: () => send({ type: "journey-tea", hone: id }), up: true, grade: gradeIn(r, id) }));
    const cant = r.cards.filter((id) => !can.includes(id) && !isFine(r, id));
    if (!can.length) hone.s.append(el("p", "", r.cards.some((id) => isFine(r, id)) && !cant.length ? "手上的都磨过了。" : "手上没有能磨的卡。"));
    else if (cant.length) hone.s.append(el("p", "", `${cant.map((id) => `「${cardById(id)?.name}」`).join("")}磨不了。`));
    const drop = col("去一张卡", "腾个位置，或者甩掉诅咒。");
    if (r.cards.length) {
      const row = el("div", "jr-cards small");
      for (const id of r.cards) row.append(cardBox(id, { on: () => send({ type: "journey-tea", drop: id }), grade: gradeIn(r, id) }));
      drop.s.append(row);
    } else drop.s.append(el("p", "", "手上没有卡。"));
    box.append(grid);
    const acts = el("div", "jr-row");
    if (r.lastBoard)
      acts.append(
        btn("看上一关", "chip", () => {
          showLast = true;
          ctx.render();
        }),
      );
    acts.append(btn("什么都不要", "chip", () => send({ type: "journey-tea", pass: true })));
    box.append(acts);
    box.append(el("p", "note", "←→ 挑 · 回车 定。磨过的卡名字旁边那枚签从「初」变成朱底的「精」。"));
  }

  function renderTea(box, r) {
    if (isV2(r)) return renderTea2(box, r);
    box.append(el("p", "pr-title", "茶歇"));
    box.append(el("p", "pr-note", "不下棋。二选一："));
    box.append(btn("多一次「再来一次」", "chip ink", () => send({ type: "journey-tea", retry: true })));
    if (r.cards.length) {
      box.append(el("div", "lbl", "或者去掉一张"));
      const row = el("div", "jr-cards small");
      for (const id of r.cards) row.append(cardBox(id, { on: () => send({ type: "journey-tea", drop: id }) }));
      box.append(row);
    }
    if (r.lastBoard)
      box.append(
        btn("看上一关", "chip", () => {
          showLast = true;
          ctx.render();
        }),
      );
  }

  function renderStall(box, r) {
    box.append(el("p", "pr-title", "棋摊"));
    if (dropFor) return renderDrop(box, r, (drop) => stallTake(dropFor.id, drop));
    if (!r.offer.curse) {
      box.append(el("p", "pr-note", "摊子空着。"));
      box.append(btn("走吧", "chip ink", () => stallTake(null)));
      return;
    }
    box.append(el("p", "pr-note", "拿这张诅咒，换你挑的一张："));
    const row = el("div", "jr-cards");
    row.append(cardBox(r.offer.curse));
    box.append(row);
    const row2 = el("div", "jr-cards");
    for (const id of r.offer.choices) row2.append(cardBox(id, { on: () => stallTake(id) }));
    box.append(row2);
    box.append(btn("不换", "chip", () => stallTake(null)));
  }

  function renderFailed(box, r) {
    box.append(el("p", "pr-title", "这一关没过"));
    if (isV2(r)) {
      // 干粮在输的那一下已经吃了（底子）
      const n = r.rations ?? 0;
      const p = el("p", "pr-note", `${r.level ? env.levelName(nodeById(r.map, r.level.node)) : ""}没过，吃了一份干粮，还剩 `);
      p.append(foodEl(n), ` ${n} 份。这一关从头来，${r.level?.spec.type === "puzzle" ? "题不换" : "她还是那样下"}${r.level?.wager ? `，赌注「${cardById(r.level.wager)?.name}」还背着` : ""}。${n === 1 ? "再输一关，这一趟就到头了。" : ""}`);
      box.append(p);
      box.append(
        btn("重来这一关", "chip ink", () => {
          env.dropLevel();
          send({ type: "journey-retry" });
        }),
      );
      box.append(btn("到此为止", "chip", () => send({ type: "journey-quit" })));
      return;
    }
    box.append(el("p", "pr-note", `${r.level ? env.levelName(nodeById(r.map, r.level.node)) : ""}没过。还有 ${r.retries} 次「再来一次」：这一关从头来，${r.level?.spec.type === "puzzle" ? "题不换" : "她还是那样下"}。`));
    box.append(
      btn(`再来一次（还剩 ${r.retries} 次）`, "chip ink", () => {
        env.dropLevel();
        send({ type: "journey-retry" });
      }),
    );
    box.append(btn("到此为止", "chip", () => send({ type: "journey-quit" })));
  }

  function renderEnd(box, r) {
    box.append(el("p", "pr-title", END_NAME[r.end?.why] ?? "完了"));
  }

  // ── 侧边栏「游历」页的共用块 ─────────────────────────────

  /** 没有在走的一趟：刚完的那一趟、或者一句说明。回 true 画了（调用的不用再画）。 */
  function renderIdle(box, sayBox) {
    const r = run();
    const last = data()?.last ?? null;
    if (r) return false;
    if (last) {
      box.append(el("div", "e", `这一趟 · ${END_NAME[last.why]}`));
      box.append(el("p", "pr-ask", `到第 ${last.layer + 1} 层，过了 ${last.levels} 关，用了 ${last.minutes} 分钟。`));
      if (last.cards?.length) box.append(el("p", "pr-rule", `带着：${last.cards.map((id) => `「${cardById(id)?.name}」`).join("")}`));
      if (last.unlocked?.length) box.append(el("p", "pr-rule", `卡池多了：${last.unlocked.map((id) => `「${cardById(id)?.name}」`).join("")}`));
    } else {
      box.append(el("div", "e", "游历"));
      box.append(el("p", "pr-rule", env.bossNote));
    }
    sayBox(box);
    return true;
  }

  /** 这一关（或者这一趟）起作用的卡；新的一趟上面先写一行干粮。 */
  function renderHand(box, r) {
    const cards = activeCards(r);
    if (isV2(r) && r.phase !== "end") {
      const p = el("p", "jr-foodline", "干粮 ");
      p.append(foodEl(r.rations ?? 0), ` ${r.rations ?? 0} 份`);
      p.title = "输一关吃一份、这一关从头再来；吃完了这一趟到头。茶歇能补一份。";
      box.append(p);
    }
    box.append(el("div", "lbl", r.phase === "level" ? "这一关的卡" : "带着的卡"));
    if (!cards.length) box.append(el("p", "note", "没有。"));
    else {
      // 路数（新的一趟、这种棋分了路数）：手上的卡按路数排，每一路写凑到几张、成了路写那条规则；不归路数的、关主带的、赌注排在最后
      const count = isV2(r) ? wayCount(r.cards) : {};
      const ways = waysOf(env.game).filter((w) => count[w.id]);
      const groups = [...ways.map((w) => ({ way: w, ids: cards.filter((id) => r.cards.includes(id) && wayOf(id) === w.id) })), { way: null, ids: cards.filter((id) => !r.cards.includes(id) || !ways.some((w) => w.id === wayOf(id))) }];
      for (const g of groups) {
        if (!g.ids.length) continue;
        if (g.way) {
          const n = count[g.way.id];
          const made = n >= WAY_NEED;
          const h = el("div", `jr-wayhead${made ? " made" : ""}`);
          h.append(sealEl(g.way, made), el("b", "", g.way.name), el("small", "", made ? `成路「${g.way.made.name}」` : `${n} / ${WAY_NEED}${n === WAY_NEED - 1 ? `　再一张成路「${g.way.made.name}」` : ""}`));
          box.append(h);
          if (made) box.append(el("p", "jr-made", `${g.way.made.name}：${g.way.made.text}`));
        } else if (ways.length) box.append(el("div", "jr-wayhead", "不归路数的"));
        const ul = el("ul", "jr-hand");
        for (const id of g.ids) {
          const c = cardById(id);
          if (!c) continue;
          const li = el("li", c.kind === "curse" ? "curse" : "");
          // 长说明接在后面（这一条默认收成一行 +「展开」，fold.js），展开才看得到。能磨的卡名字后面写「初 / 精」，精的那一句写在前面
          const g = r.cards.includes(id) && c.fine ? gradeIn(r, id) : 0;
          const grade = c.fine && r.cards.includes(id) && isV2(r) ? ` ${GRADES[g]}` : "";
          li.append(el("b", "", `${c.name}${grade}`), el("span", "", ` ${c.kind === "curse" ? "诅咒 · " : ""}${g ? `${gradeText(id, g)} ` : ""}${c.text}${c.how ? ` ${c.how}` : ""}`));
          if (!r.cards.includes(id)) li.append(el("small", "", id === r.level?.wager ? "（这一关的赌注）" : id === "undo" && (r.undos ?? 0) > 0 ? "（茶歇讨的，用一次就没了）" : "（关主带的）"));
          // 蓄势：攒着几颗
          else if (id === "charge" && isV2(r)) li.append(el("small", "", `（攒着 ${r.level?.charge ?? r.charge ?? 0} 颗，最多 ${CHARGE_MAX} 颗）`));
          ul.append(li);
        }
        box.append(ul);
      }
    }
  }

  /** 页底：放弃、复盘券、出错的那一句。 */
  function renderFoot(box, r) {
    if (r.phase === "level" || r.phase === "map") {
      const q = btn(!ctx.confirm && Date.now() - quitArmed < 4000 ? "放弃？这一趟就结束了" : r.phase === "level" ? "放弃这一关" : "放弃这一趟", "chip jr-quit", quit, false);
      box.append(q);
    }
    if (r.phase === "pick" && r.cards.includes("review") && r.lastBoard) box.append(btn("请她讲这一关", "chip", () => send({ type: "journey-review" }), false));
    if (error && Date.now() - errorAt < 8000) box.append(el("p", "note warn", error));
  }

  return {
    send,
    sync,
    fail,
    listKey,
    listButtons,
    renderList,
    renderIdle,
    renderHand,
    renderFoot,
    chooseNode,
    pickCard,
    stallTake,
    quit,
    get showLast() {
      return showLast;
    },
    set showLast(v) {
      showLast = v;
    },
    get serious() {
      return serious;
    },
    set serious(v) {
      serious = v;
    },
    armQuit() {
      quitArmed = Date.now();
    },
  };
}
