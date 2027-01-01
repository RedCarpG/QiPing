// @ts-check
// 入场（index.html 的 #boot）：小窗一打开先是这一页。左边就是棋桌（棋盘、罐盒和茶；界面上的字、窗、盘上的坐标先藏着，挑了再淡进来），
// 右边大字「棋枰」和印、她竖写的一句、三枚签挑下哪样（五子棋 · 围棋 · 象棋，上回下的那种字下一笔墨线），哪种有没下完的局，那枚签右边盖一枚「续」。
//   加载中：只靠 CSS 就盖着（不等脚本）；她那一句脚本一跑就写上、淡出来；签是灰的、底下「摆棋盘」三个点。点得穿。
//   好了：关掉 30 分钟以上再打开（偏好的 leftAt；没记过就看今天挑过没有）停着等你挑：指着（或方向键走到）一枚签停一会儿，左边棋桌就换成那种棋（preview）；
//     点一枚签就进那种棋，回车、Esc 进现在摆着的那种：先在左边换好（prepare，换完才往下走），整页往右淡出去，淡完棋桌再滑回原位；记下今天。
//     刚关又开的，好了就和以前一样直接淡掉。聊天里叫的、休息提醒叫的开局（start 的 by 不是 you）不等，直接淡掉。
//   自动化的浏览器（页面测试、截图脚本；navigator.webdriver）不等，免得挡着点按钮；截图要看入场时在地址上加 ?entrance。
// 她那一句按时辰挑（ENTRANCE_LINES），是固定的几句，不问模型（这时候插件还没起来）。竖着题在墙上，不带标点，一列一句。
// 窗里桌上、墙上的影子按季节换（seasonOf，挂 data-season、data-orchid）；鼠标一动几层各挪一点（视差，挂 --px / --py），动效「关」不挪。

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

/** 季节的影子：春兰（3–5 月）、夏竹（6–8）、秋菊（9–11）、冬梅（12–2）。 */
export const SEASONS = /** @type {const} */ (["plum", "plum", "orchid", "orchid", "orchid", "bamboo", "bamboo", "bamboo", "chrys", "chrys", "chrys", "plum"]);

/** 春兰几种（css/base.css「入场」的 data-orchid 1–3）。 */
export const ORCHIDS = 3;

/**
 * 这一天投哪一丛影子：季节看月份；兰按日子轮换，同一天不变。
 * @param {Date} d
 * @returns {{ season: (typeof SEASONS)[number], orchid: number }}
 */
export function seasonOf(d) {
  const day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
  return { season: SEASONS[d.getMonth()], orchid: (day % ORCHIDS) + 1 };
}

/** 视差：每帧往鼠标那头追几成（越大跟得越紧）。 */
export const PARALLAX_EASE = 0.12;

/** 等了这么久才好（毫秒）：CSS 的保险（boot-fail，12 秒）已经把盖子淡掉了，不再拿纸笺出来等。 */
export const LATE_MS = 11_500;

/** 关掉多久以后再打开，入场停着等你挑（毫秒）。 */
export const AWAY_MS = 30 * 60_000;

/**
 * 好了以后要不要停着等你挑。
 * 隔了 AWAY_MS 以上再打开停着；刚关又开的直接淡掉，进上回那盘。没记过关掉的时刻（leftAt）照旧按天：今天还没挑过就停。
 * 动效「关」也停着等：挑这一下不是动效，只是收走时没有动画。
 * @param {{ today: string, seenDay?: unknown, now?: number, leftAt?: unknown, automated: boolean, forced: boolean, late: boolean }} o
 *   seenDay：偏好里的 entranceDay；now、leftAt：现在、偏好里上回关掉的时刻（毫秒）；automated：navigator.webdriver；forced：地址上有 ?entrance；late：过了 LATE_MS 才好
 */
export function shouldWait({ today, seenDay, now, leftAt, automated, forced, late }) {
  if (forced) return true;
  if (automated || late) return false;
  if (typeof leftAt === "number" && typeof now === "number") return now - leftAt > AWAY_MS;
  return seenDay !== today;
}

/** 淡掉多久（毫秒；和 css/base.css「入场」一致）。 */
export const LEAVE_MS = 420;

/** 指着一枚签停多久才换左边的棋桌（毫秒）：划过去的不换。 */
export const PREVIEW_MS = 220;

/** 挑了以后最多等左边换好多久（毫秒）：过了照样走。 */
export const PREPARE_MAX_MS = 4000;

/** 停着时藏起来的界面（和 css/base.css「入场」的 :root.entering 一致）：上沿和左列、#wrap 里除了棋盘、摆件、热气、光影的（新局笺、她那一句、纸签……）、侧边栏。 */
export const STAGED = "#bar, #wrap > :not(#props, #stage, .look, #steam), .card > .side";

/**
 * @param {{ el: HTMLElement, still: () => boolean, onPick?: (kind: string) => void, onStage?: (on: boolean) => void,
 *   preview?: (kind: string) => void, prepare?: (kind: string, done: () => void) => void, doc?: Document, now?: () => Date }} o
 *   el：#boot；still：动效「关」（直接藏，不淡）；onPick：你挑了哪种棋（停着等的时候才叫；记今天）；
 *   onStage：停着（true）、收走（false）时叫，main.js 拿它把盘上的坐标藏起来、写回去，收走时棋桌滑回原位；
 *   preview：指着一枚签停了一会儿，左边换成那种棋；prepare：挑了，左边换成那种棋，换好叫 done（可以同步叫），这一页才收走
 */
export function createEntrance({ el, still, onPick = () => {}, onStage = () => {}, preview = () => {}, prepare = (_k, done) => done(), doc = document, now = () => new Date() }) {
  const line = /** @type {HTMLElement | null} */ (el.querySelector(".boot-line"));
  const full = /** @type {HTMLElement | null} */ (el.querySelector(".boot-full"));
  const picks = /** @type {HTMLButtonElement[]} */ ([...el.querySelectorAll(".boot-pick")]);
  let state = /** @type {"loading" | "waiting" | "picking" | "gone"} */ ("loading");
  const sea = seasonOf(now());
  el.dataset.season = sea.season;
  el.dataset.orchid = String(sea.orchid);
  /** 视差：鼠标在窗口里的位置（-1 到 1）和现在挪到哪；只在追的时候排帧 */
  const aim = { x: 0, y: 0 };
  const at = { x: 0, y: 0 };
  let frame = 0;
  const win = doc.defaultView;
  const drift = () => {
    frame = 0;
    at.x += (aim.x - at.x) * PARALLAX_EASE;
    at.y += (aim.y - at.y) * PARALLAX_EASE;
    const near = Math.abs(aim.x - at.x) < 0.002 && Math.abs(aim.y - at.y) < 0.002;
    if (near) Object.assign(at, aim);
    el.style.setProperty("--px", at.x.toFixed(3));
    el.style.setProperty("--py", at.y.toFixed(3));
    if (!near) frame = win?.requestAnimationFrame(drift) ?? 0;
  };
  /** @param {PointerEvent} e */
  const onMove = (e) => {
    if (state === "gone" || still() || !win) return;
    aim.x = Math.max(-1, Math.min(1, (e.clientX / win.innerWidth) * 2 - 1));
    aim.y = Math.max(-1, Math.min(1, (e.clientY / win.innerHeight) * 2 - 1));
    if (!frame) frame = win.requestAnimationFrame(drift);
  };
  doc.addEventListener("pointermove", onMove, { passive: true });
  /** 上回下的那种（回车、Esc 进它）。 */
  let current = "gomoku";
  const hide = () => {
    el.hidden = true;
  };
  /** 停过的话：界面露出来、棋桌滑回原位（动效开着时等这一页淡完才叫）。 */
  const unstage = () => {
    const root = doc.documentElement;
    if (!root.classList.contains("entering")) return;
    root.classList.remove("entering");
    onStage(false);
    // 界面淡进来（WAAPI，不给 .main 挂 transition，免得和它自己的过渡打架）
    if (!still()) for (const n of doc.querySelectorAll(STAGED)) n.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: LEAVE_MS, easing: "ease" });
  };
  /** 淡掉：动效「关」直接藏；别的加 .gone（停过的往右淡出去），淡完藏，再让棋桌滑回原位。 */
  const leave = () => {
    if (state === "gone") return;
    state = "gone";
    el.classList.remove("wait");
    if (hover) win?.clearTimeout(hover);
    hover = 0;
    doc.removeEventListener("keydown", onKey, true);
    doc.removeEventListener("focusin", onFocus, true);
    doc.removeEventListener("pointermove", onMove);
    if (frame) win?.cancelAnimationFrame(frame);
    frame = 0;
    for (const b of picks) b.disabled = true;
    if (still()) {
      unstage();
      return hide();
    }
    // transitionend 收（淡和挪各来一次，收一次）；页面测试的假时钟停着时它照样来（CSS 过渡不走定时器）
    let out = false;
    const off = () => {
      if (out) return;
      out = true;
      hide();
      unstage();
    };
    el.addEventListener("transitionend", (e) => e.target === el && off());
    if (doc.documentElement.classList.contains("entering")) el.classList.add("out");
    el.classList.add("gone");
  };
  /** 挑了：先在左边换好，再收走这一页。 */
  const pick = (/** @type {string} */ k) => {
    if (state !== "waiting") return;
    state = "picking";
    // 左边还要等一会儿（棋桌没摆好、正换棋种）：别的签淡下去，底下「摆棋盘」三个点，看得出点上了（base.css 的 .picking）
    el.classList.add("picking");
    if (hover) win?.clearTimeout(hover);
    hover = 0;
    for (const b of picks) b.setAttribute("aria-disabled", "true");
    let fired = false;
    /** @type {any} */
    let guard = 0;
    const go = () => {
      if (fired) return;
      fired = true;
      if (guard) win?.clearTimeout(guard);
      for (const b of picks) b.removeAttribute("aria-disabled");
      leave();
      onPick(k);
    };
    guard = win?.setTimeout(go, PREPARE_MAX_MS) ?? 0;
    prepare(k, go);
  };
  /** 指着、走到哪一枚签：停一会儿再换左边的棋桌。 */
  let hover = 0;
  const aimAt = (/** @type {HTMLButtonElement} */ b) => {
    const k = b.dataset.pick;
    if (state !== "waiting" || !k) return;
    if (hover) win?.clearTimeout(hover);
    hover =
      win?.setTimeout(() => {
        hover = 0;
        if (state !== "waiting") return;
        // 指着换过去的：焦点也挪过去（不描框），回车进的就是左边摆着的那种
        if (doc.activeElement !== b) b.focus(/** @type {FocusOptions} */ ({ preventScroll: true, focusVisible: false }));
        preview(k);
      }, PREVIEW_MS) ?? 0;
  };
  /** 等着时：回车、Esc 进上回那种；别的键照常（Tab、上下左右在签之间走），只是不漏到底下的棋盘。 @param {KeyboardEvent} e */
  function onKey(e) {
    // 挑了、左边正换着：键都不漏到底下的棋桌
    if (state === "picking") {
      if (e.key !== "Tab") e.stopPropagation();
      return;
    }
    if (state !== "waiting") return;
    if (e.key === "Escape" || (e.key === "Enter" && !(/** @type {Element} */ (e.target)?.closest?.(".boot-pick")))) {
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
    if ((state !== "waiting" && state !== "picking") || el.contains(/** @type {Node} */ (e.target))) return;
    focusCurrent();
  }
  for (const b of picks) {
    b.addEventListener("click", () => pick(b.dataset.pick ?? current));
    b.addEventListener("pointerenter", () => aimAt(b));
    b.addEventListener("focus", () => aimAt(b));
  }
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
    /** 上回下的那种（描墨线）、哪种有没下完的（那枚签右边盖一枚「续」；null 不盖）。 */
    mark(/** @type {string} */ kind, /** @type {string | null} */ unfinished = null) {
      current = kind;
      for (const b of picks) {
        b.classList.toggle("last", b.dataset.pick === kind);
        const open = b.dataset.pick === unfinished;
        b.toggleAttribute("data-unfinished", open);
        if (open) b.setAttribute("aria-description", "上回那盘没下完，接着下");
        else b.removeAttribute("aria-description");
      }
    },
    /** 左边正换棋种：糊着的棋桌盖上来（像镜头失焦），换好了再揭开（对上焦）。 */
    veil(/** @type {boolean} */ on) {
      el.classList.toggle("boot-swap", on && state !== "gone");
      // 棋桌摆好了：「摆棋盘」淡掉；已经挑了的马上就收走，留着
      if (!on && state !== "picking") el.classList.remove("settling");
    },
    /** 摆好了：wait 停着等你挑，不然直接淡掉；settling：签先能点，棋桌还没摆好（「摆棋盘」接着留着）。 */
    ready(/** @type {boolean} */ wait, settling = false) {
      if (state !== "loading") return;
      if (!wait) return leave();
      state = "waiting";
      el.classList.add("wait");
      el.classList.toggle("settling", settling);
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
    /** @returns {"loading" | "waiting" | "picking" | "gone"} */
    get state() {
      return state;
    },
  };
}
