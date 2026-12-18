// @ts-check
// 入场（index.html 的 #boot）：小窗一打开先是这一页。左边就是棋桌（棋盘、罐盒和茶；界面上的字、窗、盘上的坐标先藏着，挑了再淡进来），
// 右边大字「棋枰」和印、她竖写的一句、三枚签挑下哪样（五子棋 · 围棋 · 象棋，上回下的那种描框），有没下完的多一行「接着下」。
//   加载中：只靠 CSS 就盖着（不等脚本）；她那一句脚本一跑就写上、淡出来；签是灰的、底下「摆棋盘」三个点。点得穿。
//   好了：每天第一次打开（偏好的 entranceDay 不是今天）停着等你挑：点一枚签就进那种棋，回车、Esc 进上回那种；整页淡掉，记下今天。
//     同一天再打开，好了就和以前一样直接淡掉。聊天里叫的、休息提醒叫的开局（start 的 by 不是 you）不等，直接淡掉。
//   自动化的浏览器（页面测试、截图脚本；navigator.webdriver）不等，免得挡着点按钮；截图要看入场时在地址上加 ?entrance。
// 她那一句按时辰挑（ENTRANCE_LINES），是固定的几句，不问模型（这时候插件还没起来）。竖着题在墙上，不带标点，一列一句。

/** 时辰分六段（小时，含头不含尾）。 */
export const BANDS = /** @type {const} */ ([
  ["late", 0, 5],
  ["dawn", 5, 9],
  ["morning", 9, 12],
  ["noon", 12, 17],
  ["dusk", 17, 20],
  ["evening", 20, 24],
]);

/** @typedef {(typeof BANDS)[number][0]} Band */

/** 她留在纸笺上的话：每段几句，换行是竖写的换列。 @type {Record<Band, string[]>} */
export const ENTRANCE_LINES = {
  late: ["更深露重\n只下一局", "灯还亮着\n陪你一局"],
  dawn: ["晨露未干\n先手给你", "鸟才叫过\n来得真早"],
  morning: ["竹影正清\n棋摆好了", "日上东墙\n来一局"],
  noon: ["茶已温好\n等你落子", "午后无事\n手谈一局"],
  dusk: ["日落西墙\n下完再走", "掌灯了\n再下一局"],
  evening: ["月上竹梢\n来一局", "等你好一会儿\n今日下哪样"],
};

/** 几点算哪一段。 @param {number} hour @returns {Band} */
export function bandOf(hour) {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return (BANDS.find(([, a, b]) => h >= a && h < b) ?? BANDS[0])[0];
}

/** 这时候她写哪一句。 @param {Date} now @param {() => number} [rnd] */
export function entranceLine(now, rnd = Math.random) {
  const pool = ENTRANCE_LINES[bandOf(now.getHours())];
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}

/** 本机日期 YYYY-MM-DD（偏好里 entranceDay 的写法）。 @param {Date} d */
export function dayOf(d) {
  const p = (/** @type {number} */ n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 等了这么久才好（毫秒）：CSS 的保险（boot-fail，12 秒）已经把盖子淡掉了，不再拿纸笺出来等。 */
export const LATE_MS = 11_500;

/**
 * 好了以后要不要停着等你点「入座」。
 * 动效「关」也停着等：入座这一下不是动效，只是收走时没有动画。
 * @param {{ today: string, seenDay?: unknown, automated: boolean, forced: boolean, late: boolean }} o
 *   seenDay：偏好里的 entranceDay；automated：navigator.webdriver；forced：地址上有 ?entrance；late：过了 LATE_MS 才好
 */
export function shouldWait({ today, seenDay, automated, forced, late }) {
  if (forced) return true;
  if (automated || late) return false;
  return seenDay !== today;
}

/** 淡掉多久（毫秒；和 css/base.css「入场」一致）。 */
export const LEAVE_MS = 420;

/** 停着时藏起来的界面（和 css/base.css「入场」的 :root.entering 一致）：上沿和左列、#wrap 里除了棋盘、摆件、热气、光影的（新局笺、她那一句、纸签……）、侧边栏。 */
export const STAGED = "#bar, #wrap > :not(#props, #stage, .look, #steam), .card > .side";

/** 三种棋：签上、「接着下」那一行的名字。 */
export const KIND_NAMES = { gomoku: "五子棋", go: "围棋", xiangqi: "象棋" };

/**
 * @param {{ el: HTMLElement, still: () => boolean, onPick?: (kind: string) => void, onStage?: (on: boolean) => void, doc?: Document, now?: () => Date }} o
 *   el：#boot；still：动效「关」（直接藏，不淡）；onPick：你挑了哪种棋（停着等的时候才叫；记今天、换棋种）；
 *   onStage：停着（true）、收走（false）时叫，main.js 拿它把盘上的坐标藏起来、写回去
 */
export function createEntrance({ el, still, onPick = () => {}, onStage = () => {}, doc = document, now = () => new Date() }) {
  const line = /** @type {HTMLElement | null} */ (el.querySelector(".boot-line"));
  const full = /** @type {HTMLElement | null} */ (el.querySelector(".boot-full"));
  const picks = /** @type {HTMLButtonElement[]} */ ([...el.querySelectorAll(".boot-pick")]);
  const resumeBtn = /** @type {HTMLButtonElement | null} */ (el.querySelector(".boot-resume"));
  let state = /** @type {"loading" | "waiting" | "gone"} */ ("loading");
  /** 上回下的那种（回车、Esc 进它）。 */
  let current = "gomoku";
  const hide = () => {
    el.hidden = true;
  };
  /** 淡掉：动效「关」直接藏；别的加 .gone，淡完藏。 */
  const leave = () => {
    if (state === "gone") return;
    state = "gone";
    el.classList.remove("wait");
    const root = doc.documentElement;
    if (root.classList.contains("entering")) {
      root.classList.remove("entering");
      onStage(false);
      // 棋桌淡进来（只在停过的时候；WAAPI，不给 .main 挂 transition，免得和它自己的过渡打架）
      if (!still()) for (const n of doc.querySelectorAll(STAGED)) n.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: LEAVE_MS, easing: "ease" });
    }
    doc.removeEventListener("keydown", onKey, true);
    doc.removeEventListener("focusin", onFocus, true);
    for (const b of picks) b.disabled = true;
    if (still()) return hide();
    // transitionend 收；页面测试的假时钟停着时它照样来（CSS 过渡不走定时器）
    el.addEventListener("transitionend", (e) => e.target === el && hide());
    el.classList.add("gone");
  };
  const pick = (/** @type {string} */ k) => {
    if (state !== "waiting") return;
    leave();
    onPick(k);
  };
  /** 等着时：回车、Esc 进上回那种；别的键照常（Tab、上下左右在签之间走），只是不漏到底下的棋盘。 @param {KeyboardEvent} e */
  function onKey(e) {
    if (state !== "waiting") return;
    if (e.key === "Escape" || (e.key === "Enter" && !(/** @type {Element} */ (e.target)?.closest?.(".boot-pick, .boot-resume")))) {
      e.preventDefault();
      e.stopPropagation();
      pick(current);
      return;
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (step) {
      e.preventDefault();
      const at = picks.indexOf(/** @type {HTMLButtonElement} */ (doc.activeElement));
      const to = picks[(Math.max(0, at) + step + picks.length) % picks.length];
      to?.focus();
    }
    if (e.key !== "Tab") e.stopPropagation();
  }
  /** 焦点放到上回那枚签上；不描焦点框（上回那种已经描了框），按方向键走起来才描。 */
  const focusCurrent = () =>
    (picks.find((b) => b.dataset.pick === current) ?? picks[0])?.focus(/** @type {FocusOptions} */ ({ preventScroll: true, focusVisible: false }));
  /** 等着时焦点留在这一页（底下的棋桌开局时会抢焦点，棋盘就描上焦点框）。 @param {FocusEvent} e */
  function onFocus(e) {
    if (state !== "waiting" || el.contains(/** @type {Node} */ (e.target))) return;
    focusCurrent();
  }
  for (const b of picks) b.addEventListener("click", () => pick(b.dataset.pick ?? current));
  resumeBtn?.addEventListener("click", () => pick(resumeBtn.dataset.pick ?? current));
  return {
    /** 写上她那一句（脚本一跑就叫；淡出来是 CSS）。 */
    write(text = entranceLine(now())) {
      // 竖着题成一列：两半之间空一个字
      if (line) line.textContent = text.replace(/\n/g, "\u3000");
      if (full) full.textContent = `${text.replace(/\n/g, "，")}。`;
      el.setAttribute("aria-label", `${text.replace(/\n/g, "，")}。摆棋盘`);
      el.classList.add("said");
    },
    /** 右边那一块的天色：day · dusk · night（css/base.css「入场」的 data-sky）。 */
    sky(/** @type {"day" | "dusk" | "night"} */ band) {
      if (el.dataset.sky !== band) el.dataset.sky = band;
    },
    /** 上回下的那种（描框）、哪种有没下完的（「接着下」那一行；null 不出）。 */
    mark(/** @type {string} */ kind, /** @type {string | null} */ unfinished = null) {
      current = kind;
      for (const b of picks) b.classList.toggle("last", b.dataset.pick === kind);
      if (!resumeBtn) return;
      const name = unfinished && /** @type {Record<string, string>} */ (KIND_NAMES)[unfinished];
      resumeBtn.hidden = !name;
      if (name && unfinished) {
        resumeBtn.dataset.pick = unfinished;
        resumeBtn.innerHTML = `上回那盘${name}没下完<b>接着下 ›</b>`;
      }
    },
    /** 摆好了：wait 停着等你挑，不然直接淡掉。 */
    ready(/** @type {boolean} */ wait) {
      if (state !== "loading") return;
      if (!wait) return leave();
      state = "waiting";
      el.classList.add("wait");
      // 底下的棋桌先藏着，只露出桌面的底子；挑了再淡进来
      doc.documentElement.classList.add("entering");
      onStage(true);
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-label", full?.textContent || "下哪样");
      for (const b of picks) b.disabled = false;
      focusCurrent();
      doc.addEventListener("keydown", onKey, true);
      doc.addEventListener("focusin", onFocus, true);
    },
    /** 不等你了（聊天里叫的开局）：直接淡掉，不记今天。 */
    leave,
    /** @returns {"loading" | "waiting" | "gone"} */
    get state() {
      return state;
    },
  };
}
