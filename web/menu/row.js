// @ts-check
// 新局页的「行」：右栏里每一样一行，三列——标签 | 现在的值 | 最右一列（交换图标「换」，或者开关）。
// 点「换」在这一行下沿出一个贴着它的小单子（和这一行一样宽，浮在下面几行上面，不推开它们），列出别的选项。
// 只是一层很薄的约定，选项本身还是原来的单选按钮、原来的点击处理，这里只管展开、收起、躲窗口下沿和键盘。
//
// 做一个新行（F4 的「性子」、限时 PR 2 的围棋象棋限时照这个做）：
//   1. index.html 里在 #sheet-body 下放
//        <div id="sheet-xxx" data-row>
//          <div class="lbl" id="lbl-xxx">标签</div>
//          <span class="row-val"></span>   <!-- 现在的值：sheet.js 的 paintRowVals 照选着的那一档写 -->
//          <div class="seg" role="radiogroup" aria-labelledby="lbl-xxx"><button role="radio">…</button>…</div>
//          <button class="row-change link" type="button" aria-expanded="false" aria-haspopup="true" aria-label="换标签" title="换标签">
//            <svg class="wi" aria-hidden="true"><use href="#wi-swap" /></svg></button>
//          <div class="note"></div>   <!-- 新局页里不出；笺的样子里才出 -->
//        </div>
//   2. 选项按钮的选中状态用 aria-checked（H.setRadio）；收着时小单子不出，值那一列写选着的；展开时一档一行，选着的带一个朱点。
//      可以多选的（花样）用 .chips 里 aria-pressed 的小签，点了不收（一次勾几样）。
//      单子里要分两段的（让子：谁让谁 + 几子）把几个 .seg 包进一个 .chips；挑了不收的那一段加 data-stay。
//   3. 在 css/sheet.css「新局页」一节给它一个 order（右栏从上到下的位置），不用别的版式。
//   4. 本行该不该出由 renderSheet 里对应的 renderXxx 管（hidden 属性），展开状态在行元素的 data-open 上，重画不丢。
// 不在「换」里的行（执子三选一、指点开关）直接用单选或 role="switch"，不套 data-row。
// 窄窗口（手机）同样三列；限时、花样、让子那几行整行搬进「更多」一行的小单子（sheet.js 的 foldMore），在里面一段一样、选项摊开。

import { motion } from "../motion.js";

/** 收起时小单子留着淡掉的那一下（毫秒；css/sheet.css 的 np-pop-shut 0.1 秒，多留一点给最后一帧）。 */
export const SHUT_MS = 120;
/** @type {WeakMap<Element, number>} */
const shutT = new WeakMap();

/** 收起淡掉的那一下拿掉（又展开了、到时候了）。 @param {HTMLElement} row */
function unshut(row) {
  clearTimeout(shutT.get(row));
  shutT.delete(row);
  row.removeAttribute("data-shut");
}

/** @param {Element} row */
export const isOpen = (row) => row.hasAttribute("data-open");

/** 小单子里能点的那几个（单选或小签）。 @param {Element} row */
const items = (row) => /** @type {HTMLElement[]} */ ([...row.querySelectorAll(":is(.seg, .chips) button")].filter((b) => !(/** @type {HTMLElement} */ (b).hidden)));

/**
 * 展开 / 收起一行。
 * @param {HTMLElement} row
 * @param {boolean} open
 * @param {boolean} [focus] 展开时焦点到现在选着的那一档，收起时回到「换」
 */
export function setOpen(row, open, focus = false) {
  const btn = /** @type {HTMLElement | null} */ (row.querySelector(".row-change"));
  if (open) for (const r of document.querySelectorAll("[data-row][data-open]")) if (r !== row) setOpen(/** @type {HTMLElement} */ (r), false);
  const was = isOpen(row);
  row.toggleAttribute("data-open", open);
  unshut(row);
  // 收起：单子留一下淡掉（点不到，往哪边开的照旧），动效「关」、窗口藏着时直接收
  if (!open && was && motion() !== "off" && !document.hidden) {
    row.setAttribute("data-shut", "");
    shutT.set(
      row,
      setTimeout(() => {
        unshut(row);
        if (!isOpen(row)) row.removeAttribute("data-up");
      }, SHUT_MS),
    );
  } else row.removeAttribute("data-up");
  btn?.setAttribute("aria-expanded", String(open));
  // 窗口下沿放不下：小单子改贴着这一行上沿往上开
  if (open) {
    const pop = /** @type {HTMLElement | null} */ (row.querySelector(":is(.seg, .chips)"));
    const r = pop?.getBoundingClientRect();
    if (r && r.height && r.bottom > innerHeight - 6 && row.getBoundingClientRect().top - r.height > 6) row.setAttribute("data-up", "");
  }
  if (!focus) return;
  if (open) (/** @type {HTMLElement | null} */ (row.querySelector('[aria-checked="true"]')) ?? items(row)[0])?.focus();
  else btn?.focus();
}

/** 收起所有展开着的行（换棋种、开局时用）。 */
export function closeRows() {
  for (const r of document.querySelectorAll("[data-row][data-open]")) setOpen(/** @type {HTMLElement} */ (r), false);
}

/** 接上所有 [data-row]：「换」开关、点单选收回、Esc 先收这一行（再按一次才走别的）、点别处收回、上下键在单子里走。 */
export function initRows() {
  for (const el of document.querySelectorAll("[data-row]")) {
    const row = /** @type {HTMLElement} */ (el);
    const change = /** @type {HTMLElement | null} */ (row.querySelector(":scope > .row-change"));
    change?.addEventListener("click", () => setOpen(row, !isOpen(row), true));
    // 整行都点得开（标签、值、空白处）：「换」那个图标只是看得出能换。小单子里点的、行里别的按钮（开关、「?」）不算；
    // 键盘照旧停在「换」上（焦点框画在整行上，css/sheet.css），回车、空格开关
    row.addEventListener("click", (e) => {
      const t = /** @type {Element} */ (e.target);
      if (!change?.offsetParent || t.closest("[data-row]") !== row) return;
      if ([...row.querySelectorAll(":scope > :is(.seg, .chips, .more-pop)")].some((p) => p.contains(t)) || t.closest("button, a, input, [role=switch]")) return;
      setOpen(row, !isOpen(row), true);
    });
    // 点了一档就收；[data-stay] 里的不收（让子的「谁让谁」：挑了还要挑几子）
    row.addEventListener("click", (e) => {
      const b = /** @type {Element} */ (e.target).closest(".seg button");
      if (isOpen(row) && b && !b.closest("[data-stay]")) setOpen(row, false, true);
    });
    row.addEventListener("keydown", (e) => {
      if (!isOpen(row)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(row, false, true);
        return;
      }
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step) return;
      const list = items(row);
      const i = list.indexOf(/** @type {HTMLElement} */ (document.activeElement));
      e.preventDefault();
      list[(i + step + list.length) % list.length]?.focus();
    });
    // 焦点走出这一行（Tab 走了）：收起
    row.addEventListener("focusout", (e) => {
      if (isOpen(row) && e.relatedTarget instanceof Node && !row.contains(e.relatedTarget)) setOpen(row, false);
    });
  }
  document.addEventListener("pointerdown", (e) => {
    for (const r of document.querySelectorAll("[data-row][data-open]")) if (!r.contains(/** @type {Node} */ (e.target))) setOpen(/** @type {HTMLElement} */ (r), false);
  });
}
