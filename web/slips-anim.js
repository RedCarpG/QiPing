// 棋盘边那列书签换了一套时的动画（下一版）：
// 下完一局「悔棋 · 认输 · 新局」→「复盘 · 再来一局」、点复盘 →「上一手 · 下一手 · 再来一局」这种时候，
// 换下来的那几条从原处抽回棋盘底下（淡掉），新来的一条一条从棋盘那边抽出来（错开一点），两套里都有的那条（「再来一局」）从原位置滑到新位置。
// main.js 的 placeSlips 每次摆完叫一次 after()：按看得见的按钮的字比较，没变就什么都不做（每次 render 都会叫，要便宜）。
// 动效「关」直接换；「少」只淡入淡出、不挪。影子（换下来那几条）是上一次摆好时抄的一份，去掉 id、点不着、读屏不念。

/** 抽出来多久、错开多久、抽回去多久（毫秒）。 */
export const SLIP_IN_MS = 300;
export const SLIP_STAGGER_MS = 55;
export const SLIP_OUT_MS = 200;
const LESS_MS = 140;
const EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** 一套按钮的样子：竖横、按顺序看得见的字。 */
export function slipsKey(/** @type {string} */ dir, /** @type {string[]} */ texts) {
  return `${dir}|${texts.join("|")}`;
}

/**
 * 两套之间每条怎么动（纯算）：before / after 是按顺序的字。回 { stay: [字]（两边都有）, add: [字]（新来的，按顺序）, drop: [字]（换下来的） }。
 * 同一个字出现两次的按出现的先后配对。
 */
export function slipsDiff(/** @type {string[]} */ before, /** @type {string[]} */ after) {
  const left = [...before];
  const stay = [];
  const add = [];
  for (const t of after) {
    const k = left.indexOf(t);
    if (k >= 0) {
      left.splice(k, 1);
      stay.push(t);
    } else add.push(t);
  }
  return { stay, add, drop: left };
}

/**
 * @param {{ motion: () => "normal" | "less" | "off" }} deps
 */
export function slipsAnim({ motion }) {
  /** @type {{ key: string, dir: string, texts: string[], rects: Map<string, DOMRect>[], ghost: HTMLElement, left: number, top: number } | null} */
  let last = null;
  /** 正在抽回去的影子 */
  const ghosts = new Set();

  /** 看得见的按钮（有字的）。 */
  const visible = (/** @type {HTMLElement} */ slips) =>
    /** @type {HTMLElement[]} */ ([...slips.children].filter((b) => b instanceof HTMLElement && !b.hidden && b.getClientRects().length && (b.textContent ?? "").trim()));
  const textOf = (/** @type {HTMLElement} */ b) => (b.textContent ?? "").trim();

  /** 抄一份现在的样子（换的时候当影子用）。 */
  function snapshot(/** @type {HTMLElement} */ slips, /** @type {HTMLElement[]} */ vis) {
    const g = /** @type {HTMLElement} */ (slips.cloneNode(true));
    g.removeAttribute("id");
    g.removeAttribute("role");
    g.removeAttribute("aria-label");
    for (const e of g.querySelectorAll("[id]")) e.removeAttribute("id");
    g.classList.add("slips-ghost");
    g.setAttribute("aria-hidden", "true");
    g.inert = true;
    return { ghost: g, rects: vis.map((b) => b.getBoundingClientRect()) };
  }

  return {
    /** placeSlips 摆完叫：slips 是 #slips，wrap 是它的容器。 */
    after(/** @type {HTMLElement} */ slips, /** @type {HTMLElement} */ wrap) {
      const vis = visible(slips);
      const dir = slips.dataset.dir ?? "v";
      const texts = vis.map(textOf);
      const key = slipsKey(dir, texts);
      const left = slips.offsetLeft;
      const top = slips.offsetTop;
      const prev = last;
      if (prev && prev.key === key) {
        // 没换，只是挪了（窗口变了、棋盘缩放）：影子跟着更新位置
        if (prev.left !== left || prev.top !== top) last = { ...prev, ...snapshot(slips, vis), left, top };
        return;
      }
      last = { key, dir, texts, ...snapshot(slips, vis), left, top };
      const m = motion();
      // 第一次摆、竖横换了（窗口宽窄变了）、没有动效、换下来以后什么都没有：直接换
      if (!prev || prev.dir !== dir || m === "off" || !texts.length) return;
      const diff = slipsDiff(prev.texts, texts);
      if (!diff.add.length && !diff.drop.length) return;
      const v = dir === "v";
      const less = m === "less";
      // 换下来的：抄的那一份摆在原处，两边都有的那几条在影子里藏起来（真的那条会滑过去），剩下的抽回去
      if (diff.drop.length) {
        const g = /** @type {HTMLElement} */ (prev.ghost.cloneNode(true));
        g.style.left = `${prev.left}px`;
        g.style.top = `${prev.top}px`;
        const keep = [...diff.stay];
        const kids = /** @type {HTMLElement[]} */ ([...g.children].filter((b) => b instanceof HTMLElement && !b.hidden && (b.textContent ?? "").trim()));
        for (const b of kids) {
          const k = keep.indexOf(textOf(b));
          if (k >= 0) {
            keep.splice(k, 1);
            b.style.visibility = "hidden";
          }
        }
        wrap.append(g);
        ghosts.add(g);
        const to = less ? "none" : v ? "translate(14px, 0)" : "translate(0, -10px)";
        const a = g.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: to }], { duration: less ? LESS_MS : SLIP_OUT_MS, easing: "ease-in", fill: "forwards" });
        const done = () => {
          g.remove();
          ghosts.delete(g);
        };
        a.addEventListener("finish", done);
        a.addEventListener("cancel", done);
      }
      // 留下来的：从原来的位置滑到新位置（FLIP）
      const before = new Map();
      prev.texts.forEach((t, k) => {
        if (!before.has(t) && prev.rects[k]) before.set(t, prev.rects[k]);
      });
      let n = 0;
      vis.forEach((b, k) => {
        const t = texts[k];
        const was = diff.stay.includes(t) ? before.get(t) : null;
        if (was) {
          if (less) return;
          const now = last?.rects[k];
          if (!now) return;
          const dx = was.left - now.left;
          const dy = was.top - now.top;
          if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
          b.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: SLIP_IN_MS, easing: EASE });
          return;
        }
        // 新来的：从棋盘那边（竖着在右、横着在上）一条条抽出来
        const from = less ? "none" : v ? "translate(18px, 0) scaleY(0.96)" : "translate(0, -12px)";
        b.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], {
          duration: less ? LESS_MS : SLIP_IN_MS,
          delay: less ? 0 : (diff.drop.length ? SLIP_OUT_MS * 0.5 : 0) + n * SLIP_STAGGER_MS,
          easing: EASE,
          fill: "backwards",
        });
        n++;
      });
    },
    /** 换下来还在抽回去的影子有几个（测试用）。 */
    ghosts: () => ghosts.size,
  };
}
