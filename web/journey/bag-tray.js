// @ts-check
// 棋袋的那一排：盘左边桌面上摆着手上的几颗子（点一颗就是这一手下它），底下一行袋里还剩几颗、「换一手」。
// 只管画和点；抽子、下子在 level.js 的 LevelGame，哪一盘有袋子由 journey-view.js 定。
import { el } from "./ui.js";
import { stoneById } from "./bag.js";

/**
 * @param {{ pick: (k: number) => void, swap: () => void }} env
 */
export function createBagTray(env) {
  /** @type {HTMLElement | null} */
  let box = null;
  let lastKey = "";

  function ensure() {
    if (box) return;
    const made = el("div", "jr-bag");
    box = made;
    made.setAttribute("role", "group");
    made.setAttribute("aria-label", "手上的棋子");
    made.addEventListener("click", (e) => {
      const b = e.target instanceof Element ? /** @type {HTMLButtonElement | null} */ (e.target.closest("button")) : null;
      if (!b || b.disabled) return;
      if (b.dataset.k !== undefined) env.pick(Number(b.dataset.k));
      else if (b.dataset.swap) env.swap();
    });
    (document.getElementById("card") ?? document.body).append(made);
  }

  /**
   * @param {{ hand: string[], sel: number, left: number, swaps: number, black: boolean, can: boolean, canSwap: boolean, x: number, y: number } | null} o
   */
  function render(o) {
    if (!o) {
      if (box) box.hidden = true;
      lastKey = "";
      return;
    }
    ensure();
    if (!box) return;
    box.hidden = false;
    const key = JSON.stringify([o.hand, o.sel, o.left, o.swaps, o.black, o.can, o.canSwap, Math.round(o.x), Math.round(o.y)]);
    if (key === lastKey) return;
    lastKey = key;
    box.style.setProperty("--x", `${Math.round(o.x)}px`);
    box.style.setProperty("--y", `${Math.round(o.y)}px`);
    box.classList.toggle("white", !o.black);
    const had = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement.dataset.k : undefined;
    box.textContent = "";
    const ul = el("ul", "jr-bag-hand");
    o.hand.forEach((id, k) => {
      const s = stoneById(id);
      if (!s) return;
      const li = el("li");
      const b = /** @type {HTMLButtonElement} */ (el("button", `jr-bag-stone${k === o.sel ? " on" : ""}${id === "plain" ? "" : " sp"}${id === "rock" ? " rock" : ""}`));
      b.type = "button";
      b.dataset.k = String(k);
      b.disabled = !o.can;
      b.setAttribute("aria-pressed", String(k === o.sel));
      b.setAttribute("aria-label", `${s.name}：${s.text}${k === o.sel ? "（这一手下它）" : ""}`);
      b.title = `${s.name}：${s.text}`;
      const disc = el("span", "jr-bag-disc", id === "plain" ? "" : s.ch);
      disc.setAttribute("aria-hidden", "true");
      b.append(disc, el("span", "jr-bag-name", s.name));
      li.append(b);
      ul.append(li);
    });
    box.append(ul);
    box.append(el("p", "jr-bag-left", `袋里还有 ${Math.max(0, o.left - o.hand.length)} 颗`));
    const sw = /** @type {HTMLButtonElement} */ (el("button", "link jr-bag-swap", `换一手（${o.swaps}）`));
    sw.type = "button";
    sw.dataset.swap = "1";
    sw.disabled = !o.canSwap;
    sw.title = "手上的放回袋里，洗过再抽";
    box.append(sw);
    if (had !== undefined) /** @type {HTMLElement | null} */ (box.querySelector(`button[data-k="${had}"]`))?.focus();
  }

  return { render };
}
