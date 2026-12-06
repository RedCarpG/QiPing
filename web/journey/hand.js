// @ts-check
// 游历一关里的卡签「手牌」（docs/board-games/journey-cards-redesign.md §12）：
//   · 你的卡在窗口下沿探出一截，只露顶上一个字；鼠标移上去（键盘 Tab 到、窄窗口点一下）整手展开，每张写名字、路数、这一关的状况。
//   · 关主那一关她带的卡从上沿垂下来，只露底下一个字（她那一路、她背给你的规则）。
//   · 卡起作用的那一下（落石、投石、双子、先手、蓄势……）：那一张自己探出半截，按一枚路数的朱印，过一会儿收回去。
//   · 成路的规则起作用的那一下（先机、石墙、宽限）：盘中按一枚大朱印写成路的名字（和关主登场同一个路子），那一束卡一起探出来。
//   · 消耗卡（解局）：这一关用得上时卡顶上多一枚「用」，展开以后点它那一张就用（窄窗口先点开、再点那一张）。
// 只管画；什么时候起作用由 journey-view.js 叫 press / made。读屏：手牌是一组按钮，每张念全名和卡面的话。

import { GRADES, WAYS, cardById, wayCount, wayOf, waysOf, WAY_NEED } from "./cards.js";

/** 卡探出来按着印的那一下多久（毫秒）。 */
export const PRESS_MS = 2400;
/** 成路的大印：按下、停住、化开（毫秒）。 */
export const MADE_MS = { pop: 220, hold: 1100, fade: 500 };

/** 展开时卡上那一行：卡面的话太长，这里一句短的（这一关的状况另由 status 给）。 */
const SHORT = {
  first: "开局多一颗子",
  charge: "攒子，开局摆上",
  double: "一手下两颗",
  rocks: "每 10 手落石",
  toss: "落子前放一块石",
  borrow: "石头算你的子",
  small: "13 路小盘",
  herRenju: "她受禁手",
  overline: "长连也算赢",
  shallow: "她只看一步",
  mirror: "她照你对称下",
  roomy: "限手的题多几手",
  yourRenju: "你受禁手",
  blind: "你的子会淡掉",
  hush: "她话少",
  review: "过关后能请她讲",
  undo: "悔一手",
  jieju: "题里标正解",
  foresee: "标出她下一手",
};

/**
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {string} [cls]
 * @param {string} [text]
 * @returns {HTMLElementTagNameMap[K]}
 */
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

/**
 * @param {{ game: import("./cards.js").JourneyGame, reduced(): boolean, rerender?(): void, use?(id: string): void }} env
 */
export function createHand(env) {
  /** @type {HTMLElement | null} */
  let mine = null;
  /** @type {HTMLElement | null} */
  let hers = null;
  /** @type {HTMLElement | null} */
  let big = null;
  /** 正在探出来的卡：id → { until 到什么时候, seal 按不按印（成路那一束只探出来、不按小印） }。 */
  const hot = new Map();
  const herHot = new Map();
  let open = false;
  let lastKey = "";
  let timers = [];
  /** 上一下是不是鼠标（鼠标悬停就展开了，点一下直接用；触屏要先点开）。 */
  let mouse = false;

  function ensure() {
    if (mine) return;
    const card = document.getElementById("card") ?? document.body;
    mine = el("div", "jr-deck");
    mine.setAttribute("role", "group");
    mine.setAttribute("aria-label", "你手上的卡");
    // 窄窗口、触屏没有悬停：点一下展开、再点收起；点到外面也收起
    mine.addEventListener("pointerdown", (e) => (mouse = e.pointerType === "mouse"));
    mine.addEventListener("click", (e) => {
      if (!(e.target instanceof Element) || !e.target.closest(".jr-hcard")) return;
      // 能用的卡（解局）：展开着、鼠标（悬停已经展开）、键盘（detail 0）点它就用
      const usable = /** @type {HTMLElement} */ (e.target.closest(".jr-hcard")).dataset.use;
      if (usable && (open || mouse || e.detail === 0)) {
        mouse = false;
        env.use?.(usable);
        return;
      }
      mouse = false;
      open = !open;
      mine?.classList.toggle("open", open);
    });
    mine.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        open = false;
        mine?.classList.remove("open");
        /** @type {HTMLElement | null} */ (document.activeElement)?.blur?.();
      }
    });
    document.addEventListener("pointerdown", (e) => {
      if (open && mine && !(e.target instanceof Node && mine.contains(e.target))) {
        open = false;
        mine.classList.remove("open");
      }
    });
    hers = el("div", "jr-deck her");
    hers.setAttribute("role", "group");
    hers.setAttribute("aria-label", "关主带的卡");
    big = el("div", "jr-madeseal");
    big.setAttribute("aria-hidden", "true");
    big.hidden = true;
    card.append(mine, hers);
    (document.getElementById("board")?.parentElement ?? card).append(big);
  }

  /** 一张卡签。 */
  /** @param {{ ch: string, name: string, way: any, sub: string, label: string, made?: boolean, grade?: number, hotNow?: boolean, her?: boolean, seal?: boolean, use?: string | null }} o */
  function cardEl({ ch, name, way, sub, label, made, grade = 0, hotNow, her, seal = true, use = null }) {
    const b = el("button", `jr-hcard${made ? " made" : ""}${hotNow ? " hot" : ""}${use ? " use" : ""}`);
    b.type = "button";
    b.setAttribute("aria-label", label);
    if (use) b.dataset.use = use;
    const head = el("span", "jr-hch", ch);
    const nm = el("span", "jr-hname", name);
    if (grade) nm.append(el("small", grade >= 2 ? "top" : "", GRADES[grade]));
    const w = el("span", "jr-hway");
    if (way) w.append(el("span", "jr-way", way.seal), way.name);
    const s = el("span", "jr-hsub", sub);
    if (her) b.append(s, w, nm, head);
    else b.append(head, nm, w, s);
    if (hotNow && seal && way) b.append(el("span", "jr-hpress", way.seal));
    if (use) b.append(el("span", "jr-huse", "用"));
    return b;
  }

  /** 把一手卡按路数分束：[{ way, ids }]，成了路的在前；不归路数的一束在最后。 */
  function groupsOf(ids) {
    const count = wayCount(ids);
    const out = [];
    for (const w of waysOf(env.game)) {
      const these = ids.filter((id) => wayOf(id) === w.id);
      if (these.length) out.push({ way: w, ids: these, made: (count[w.id] ?? 0) >= WAY_NEED });
    }
    const rest = ids.filter((id) => !wayOf(id));
    if (rest.length) out.push({ way: null, ids: rest, made: false });
    return out.sort((a, b) => Number(b.made) - Number(a.made));
  }

  /**
   * 画一遍。o：null（不在一关里）收起来；否则 { cards: 手上的卡, fine: 磨过的（磨两次的记两次）, v2: 新规矩（有路数）, status(id) 这一关的状况,
   *   usable?(id) 这一关现在能点着用（解局）,
   *   her: null | { way: 路数 id, hand: [{ name, note }], rules: 关主背给你的卡 id }, center: 手牌中线（窗口的 x） }。
   */
  function render(o) {
    ensure();
    if (!mine || !hers) return;
    if (!o) {
      mine.hidden = true;
      hers.hidden = true;
      if (open) {
        open = false;
        mine.classList.remove("open");
      }
      return;
    }
    const now = Date.now();
    for (const [k, t] of hot) if (t.until <= now) hot.delete(k);
    for (const [k, t] of herHot) if (t.until <= now) herHot.delete(k);
    // 一样的就不重画（重画会丢掉焦点、打断悬停）
    const key = JSON.stringify([o.cards, o.fine, o.v2, o.cards.map((id) => o.status(id)), o.cards.map((id) => !!o.usable?.(id)), o.her, [...hot.keys()], [...herHot.keys()], Math.round(o.center), Math.round(o.top ?? 0)]);
    mine.hidden = !o.cards.length;
    hers.hidden = !o.her;
    if (key === lastKey) return;
    lastKey = key;
    mine.style.setProperty("--x", `${Math.round(o.center)}px`);
    hers.style.setProperty("--x", `${Math.round(o.center)}px`);
    hers.style.setProperty("--top", `${Math.round(o.top ?? 0)}px`);
    mine.textContent = "";
    for (const g of o.v2 ? groupsOf(o.cards) : [{ way: null, ids: o.cards, made: false }]) {
      const box = el("div", `jr-hgroup${g.made ? " made" : ""}`);
      if (g.made && g.way) box.append(el("span", "jr-hmade", g.way.made.name));
      for (const id of g.ids) {
        const c = cardById(id);
        if (!c) continue;
        const grade = o.fine.filter((x) => x === id).length;
        const use = o.usable?.(id) ? id : null;
        const sub = o.status(id) ?? SHORT[id] ?? "";
        const said = grade >= 2 && c.transcend ? c.transcend : grade && c.fine ? c.fine : c.text;
        box.append(
          cardEl({
            ch: [...c.name][0],
            name: c.name,
            way: g.way,
            sub,
            made: g.made,
            grade,
            use,
            hotNow: hot.has(id),
            seal: hot.get(id)?.seal ?? false,
            label: `${use ? "用 " : ""}${c.name}${grade ? `（${GRADES[grade]}）` : ""}${g.way ? `，${g.way.name}${g.made ? `，成路「${g.way.made.name}」` : ""}` : ""}：${said}${sub && sub !== SHORT[id] ? `（${sub}）` : ""}`,
          }),
        );
      }
      mine.append(box);
    }
    hers.textContent = "";
    if (o.her) {
      const way = WAYS[o.her.way] ?? null;
      const box = el("div", "jr-hgroup");
      for (const h of o.her.hand ?? []) box.append(cardEl({ ch: [...h.name][0], name: h.name, way, sub: h.note, label: `关主带的${way ? `${way.name}：` : ""}${h.name}，${h.note}`, hotNow: herHot.has(h.name), her: true }));
      if (box.childElementCount) hers.append(box);
      const rest = el("div", "jr-hgroup");
      for (const id of o.her.rules ?? []) {
        const c = cardById(id);
        if (c) rest.append(cardEl({ ch: [...c.name][0], name: c.name, way: null, sub: SHORT[id] ?? "", label: `关主背给你的：${c.name}：${c.text}`, her: true }));
      }
      if (rest.childElementCount) hers.append(rest);
    }
  }

  /** 你的这一张起作用了：探出来、按印（过 PRESS_MS 收回去）。her：关主的那一张（按名字）。 */
  function press(id, her = false, seal = true) {
    (her ? herHot : hot).set(id, { until: Date.now() + PRESS_MS, seal });
    lastKey = "";
    const t = setTimeout(() => {
      lastKey = "";
      env.rerender?.();
    }, PRESS_MS + 20);
    timers.push(t);
  }

  /** 成路的规则起作用：盘中按一枚大朱印（名字），这一路的卡一起探出来。delay：关主登场正在播时等它播完。 */
  function made(wayId, ids, delay = 0) {
    ensure();
    const way = WAYS[wayId];
    if (!way || !big) return;
    for (const id of ids) if (wayOf(id) === wayId) press(id, false, false);
    const go = () => {
      if (!big) return;
      big.textContent = "";
      for (const ch of way.made.name) big.append(el("span", "", ch));
      big.hidden = false;
      big.classList.remove("fade");
      // 少动：不砸，直接出来再淡掉
      big.classList.toggle("still", env.reduced());
      void big.offsetWidth;
      big.classList.add("in");
      timers.push(setTimeout(() => big?.classList.add("fade"), MADE_MS.pop + MADE_MS.hold));
      timers.push(
        setTimeout(() => {
          if (!big) return;
          big.hidden = true;
          big.classList.remove("in", "fade");
        }, MADE_MS.pop + MADE_MS.hold + MADE_MS.fade),
      );
    };
    if (delay > 0) timers.push(setTimeout(go, delay));
    else go();
  }

  function stop() {
    for (const t of timers) clearTimeout(t);
    timers = [];
    hot.clear();
    herHot.clear();
    lastKey = "";
    if (big) big.hidden = true;
    render(null);
  }

  return {
    render,
    press,
    made,
    stop,
    get open() {
      return open;
    },
    /** 测试、截图：展开 / 收起。 */
    setOpen(v) {
      ensure();
      open = !!v;
      mine?.classList.toggle("open", open);
    },
    hotIds: () => [...hot.keys()],
    herHotIds: () => [...herHot.keys()],
  };
}
