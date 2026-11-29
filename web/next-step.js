// 「下一步」主按钮（docs/primer.md §9.1）：启蒙（围棋、象棋）和五子棋残局共用。
// 做对一题、看完演示、学完一课、多选题点了点以后，往下走的那一下放在眼前：
//   · 侧边栏对错说明（她的话）正下方一个实心的大按钮（nextStepNode）；
//   · 棋盘边上一行轻提示「做对了 · 回车 下一题」（main.js 的 #boardnext，也能点；窄窗口侧边栏收在抽屉里，它就是入口）。
// 回车 = 主按钮（stepKey）；上沿那一排（提示 · 下一题 · 回课表）照旧留着，H 提示、Esc 回课表不变。
//
// 一份「下一步」：{ label, lead?, run(), disabled?, at? }
//   label：按钮上的字（「下一题 →」「学完这一课」「好了」）；lead：棋盘上那行前半句（「做对了」「点了 2 个点」）；
//   disabled：还不能按（多选题一个点都没点）；at：棋盘上那行放哪（"top" · "bottom" 避开题所在的那一块；象棋 "river" 放河界中间）。

/**
 * 侧边栏里的主按钮（放在她的话下面）。按了以后焦点回棋盘（课表露着就回课表），接着用方向键、回车。
 * @param {{ label: string, lead?: string, run(): void, disabled?: boolean }} step
 * @param {{ canvas: HTMLElement, listBox: HTMLElement }} ctx
 * @param {string} [note] 按钮旁边的小字（「点了 0 个点」）
 */
export function nextStepNode(step, ctx, note) {
  const row = document.createElement("div");
  row.className = "nextstep";
  const b = document.createElement("button");
  b.type = "button";
  b.className = "nx-go";
  b.textContent = step.label;
  b.disabled = !!step.disabled;
  b.title = step.disabled ? "" : `${step.label.replace(/\s*→$/, "")}（回车）`;
  b.addEventListener("click", () => {
    if (b.disabled) return;
    runStep(step, ctx);
  });
  row.append(b);
  if (note) {
    const s = document.createElement("span");
    s.className = "nx-note";
    s.textContent = note;
    row.append(s);
  }
  return row;
}

/** 按下一步，焦点回到看得见的那一块（棋盘或者课表）。 */
export function runStep(step, ctx) {
  step.run();
  const to = ctx.canvas.hidden ? ctx.listBox : ctx.canvas;
  if (!to.hidden) to.focus({ preventScroll: true });
}

/** 棋盘上那一行的字：「做对了 · 回车 下一题」。 */
export function pillText(step) {
  const what = step.label.replace(/\s*→$/, "");
  return `${step.lead ? `${step.lead} · ` : ""}回车 ${what}`;
}

/**
 * 回车 = 主按钮。棋盘上有光标、正在落子 / 点点（cursorBusy）时回车还是落子；多选题点了点以后回车是「好了」（空格照旧点点）。
 * @returns {boolean} 接了没有
 */
export function stepKey(e, step, cursorBusy) {
  if (e.key !== "Enter" || !step || step.disabled || cursorBusy) return false;
  e.preventDefault();
  step.run();
  return true;
}

/**
 * 键盘提示那一行（三种棋、几种玩法一个格式）：每一项「键 做什么」，「·」隔开，每一项不拆行。
 * items：["方向键 + 回车 下子", "U 悔棋", null, ...]（空的跳过）。回一个 <p class="note keys">。
 */
export function keyHint(items) {
  const p = document.createElement("p");
  p.className = "note keys";
  const list = items.filter(Boolean);
  list.forEach((t, i) => {
    const s = document.createElement("span");
    s.textContent = t;
    p.append(s);
    if (i < list.length - 1) p.append(" · ");
  });
  return p;
}
