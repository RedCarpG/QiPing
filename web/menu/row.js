// @ts-check
// 新局页的「行」：右栏里每一样都是「标签 + 现在的值 + 换」，点「换」才把别的选项列出来（难度、限时，以后的「性子」「让子」）。
// 只是一层很薄的约定，选项本身还是原来的单选按钮、原来的点击处理，这里只管展开、收起和键盘。
//
// 做一个新行（F4 的「性子」、限时 PR 2 的围棋象棋限时照这个做）：
//   1. index.html 里在 #sheet-body 下放
//        <div id="sheet-xxx" data-row>
//          <div class="lbl" id="lbl-xxx">标签</div>
//          <div class="seg" role="radiogroup" aria-labelledby="lbl-xxx"><button role="radio">…</button>…</div>
//          <button class="row-change link" type="button" aria-expanded="false" aria-label="换标签">换</button>
//          <div class="note"></div>   <!-- 新局页里不出；笺的样子里才出 -->
//        </div>
//   2. 选项按钮的选中状态用 aria-checked（H.setRadio）；收着时 CSS 只露选中的那一个，展开时一档一行。
//   3. 在 css/sheet.css「新局页」一节给它一个 order（右栏从上到下的位置），不用别的版式。
//   4. 本行该不该出由 renderSheet 里对应的 renderXxx 管（hidden 属性），展开状态在行元素的 data-open 上，重画不丢。
// 不在「换」里的行（执子三选一、指点开关）直接用单选或 role="switch"，不套 data-row。

/** @param {Element} row */
export const isOpen = (row) => row.hasAttribute("data-open");

/**
 * 展开 / 收起一行。
 * @param {HTMLElement} row
 * @param {boolean} open
 * @param {boolean} [focus] 展开时焦点到现在选着的那一档，收起时回到「换」
 */
export function setOpen(row, open, focus = false) {
  const btn = /** @type {HTMLElement | null} */ (row.querySelector(".row-change"));
  row.toggleAttribute("data-open", open);
  btn?.setAttribute("aria-expanded", String(open));
  if (!focus) return;
  if (open) /** @type {HTMLElement | null} */ (row.querySelector('[aria-checked="true"]') ?? row.querySelector("button[role=radio]"))?.focus();
  else btn?.focus();
}

/** 收起所有展开着的行（换棋种、开局时用）。 */
export function closeRows() {
  for (const r of document.querySelectorAll("[data-row][data-open]")) setOpen(/** @type {HTMLElement} */ (r), false);
}

/** 接上所有 [data-row]：「换」开关、点选项收回、Esc 先收这一行（再按一次才走别的）、点别处收回。 */
export function initRows() {
  for (const el of document.querySelectorAll("[data-row]")) {
    const row = /** @type {HTMLElement} */ (el);
    row.querySelector(".row-change")?.addEventListener("click", () => setOpen(row, !isOpen(row), true));
    row.querySelector(".seg")?.addEventListener("click", (e) => {
      if (isOpen(row) && /** @type {Element} */ (e.target).closest("button")) setOpen(row, false, true);
    });
    row.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !isOpen(row)) return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(row, false, true);
    });
  }
  document.addEventListener("pointerdown", (e) => {
    for (const r of document.querySelectorAll("[data-row][data-open]")) if (!r.contains(/** @type {Node} */ (e.target))) setOpen(/** @type {HTMLElement} */ (r), false);
  });
}
