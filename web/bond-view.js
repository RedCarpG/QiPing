// @ts-check
// 侧边栏「她和你」页怎么画（docs/board-games/bond.md §3.2、speech-ui-code.md §6）。
// 只画插件给的：她和你现在怎么样（一句话，不写数、不写还差多少）、她记下的事（点开看那一局、删）、最近解锁的。
// 美术先不定：只用 theme.css 的变量，深浅两套跟着走。

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};


/** 删一条要点两次（3 秒内）：第一次按钮变成「删？」。 */
const arming = new Map();

/** 开局名正在改的那一条（key）、改名出错的字。 */
const renaming = { key: null, error: null };
export function renameError(key, error) {
  if (renaming.key === key) renaming.error = error;
  if (!error && renaming.key === key) renaming.key = null;
}

const SVG = "http://www.w3.org/2000/svg";
const KIND_CLS = { en: "k-en", chou: "k-chou", qu: "k-qu", shi: "k-shi" };
/** 手卷上每一段下面最多挂几件旧事（新的在前；全部的在下面「旧事」里）。 */
export const HANG_MAX = 2;

/**
 * 棋缘页头的手卷：两头带轴的横纸，一笔墨线上五处竖着的落款，走过的盖小朱印、写哪天到的，
 * 旧事用细线挂在那时走到的那一段下面（日子 + 恩 / 仇 / 趣 / 师，点了看那一局）。
 * 侧边栏放不下五段（窄窗口）时纸在两轴之间横着滚，打开时滚到现在那一段。
 * fresh：刚走到、还没看过的那一段——落款一笔写出来，再盖印（since：这一段已经播了几毫秒，重画时接着播，不从头来）。
 * @param {HTMLElement} box
 * @param {any} bond
 * @param {any[]} items
 * @param {{ fresh?: number | null, since?: number, onOpen?: (rec: any) => void }} [o]
 */
export function renderScroll(box, bond, items, { fresh = null, since = 0, onOpen } = {}) {
  const stages = Array.isArray(bond.stages) && bond.stages.length ? bond.stages : [{ name: bond.name, date: null }];
  const at = Math.max(0, Math.min(stages.length - 1, bond.stage ?? stages.findIndex((s) => s.name === bond.name)));
  const scroll = el("div", "scroll");
  const paper = el("div", "scroll-paper");
  paper.setAttribute("role", "group");
  paper.setAttribute("aria-label", `棋缘的手卷：走到「${stages[at].name}」`);
  // 一笔墨线：走过的浓、没到的淡（渐变在 --reach 那里断开）
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "scroll-ink");
  svg.setAttribute("viewBox", "0 0 100 10");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const id = `scroll-g-${Math.random().toString(36).slice(2, 8)}`;
  const reach = (at + 0.5) / stages.length;
  svg.innerHTML = `<defs><linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="currentColor" stop-opacity="0.82"/><stop offset="${reach}" stop-color="currentColor" stop-opacity="0.82"/><stop offset="${Math.min(1, reach + 0.04)}" stop-color="currentColor" stop-opacity="0.22"/><stop offset="1" stop-color="currentColor" stop-opacity="0.16"/></linearGradient></defs><path d="M1 5.6 C 14 3.6, 24 7.2, 38 5 S 62 3.4, 76 5.4 S 92 6.4, 99 4.8" fill="none" stroke="url(#${id})" stroke-width="1.6" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  // 墨线跟着那一排一起滚：都放进 track（宽 = 那一排的宽）
  const track = el("div", "scroll-track");
  track.append(svg);
  const row = el("ol", "scroll-row");
  const hangs = stages.map(() => []);
  for (const x of items ?? []) {
    const k = Number.isInteger(x.stage) ? Math.max(0, Math.min(at, x.stage)) : null;
    if (k !== null && hangs[k].length < HANG_MAX) hangs[k].push(x);
  }
  stages.forEach((s, k) => {
    const li = el("li", `st ${k < at ? "done" : k === at ? "now" : "ahead"}${k === fresh ? " fresh" : ""}`);
    if (k === fresh) li.style.setProperty("--since", `${-Math.max(0, since)}ms`);
    li.append(el("i", "st-dot"));
    const name = el("b", "st-name", s.name);
    li.append(name);
    if (k <= at) li.append(el("span", "st-seal"));
    if (s.date) li.append(el("span", "st-date", s.date));
    li.setAttribute("aria-label", k <= at ? `${s.name}${s.date ? `，${s.date} 到的` : ""}${k === at ? "，现在" : ""}` : `${s.name}，还没到`);
    if (hangs[k].length) {
      const ul = el("ul", "st-hang");
      for (const x of hangs[k]) {
        const h = el(x.rec ? "button" : "span", `hang ${KIND_CLS[x.kind] ?? ""}`);
        if (x.rec) {
          h.type = "button";
          h.addEventListener("click", () => onOpen?.(x.rec));
        }
        h.title = `${x.date} ${x.text}${x.rec ? "（点了看那一局）" : ""}`;
        h.setAttribute("aria-label", `${x.date} ${x.text}`);
        h.append(el("span", "hang-d", x.date), el("em", "hang-k", x.tag ?? ""));
        const hl = el("li");
        hl.append(h);
        ul.append(hl);
      }
      li.append(ul);
    }
    row.append(li);
  });
  track.append(row);
  paper.append(track);
  scroll.append(el("span", "rod l"), paper, el("span", "rod r"));
  box.append(scroll);
  // 放不下时滚到现在那一段（不动外面的滚动）
  requestAnimationFrame(() => {
    if (!paper.isConnected || paper.scrollWidth <= paper.clientWidth + 1) return;
    paper.tabIndex = 0;
    const cur = row.children[at];
    paper.scrollLeft = Math.max(0, cur.offsetLeft + cur.offsetWidth / 2 - paper.clientWidth / 2);
  });
  return scroll;
}

const GAME_FULL = { gomoku: "五子棋", go: "围棋", xiangqi: "象棋" };
/** 点开着的那枚印（哪种棋；重画时还开着）。 */
let pinOpen = null;

/**
 * 定品的小印（docs/board-games/gufeng-refs.md §2）：定过品的每种棋一枚，印上竖写品名，下面是哪种棋；
 * 悬停（title）或点开是这一品的说法。不写数、不写「段位」「等级」。pins：[{ game, name, words }]，没定过的棋不在里面。
 */
export function renderPins(box, pins) {
  const list = (Array.isArray(pins) ? pins : []).filter((p) => p && GAME_FULL[p.game] && typeof p.name === "string");
  if (!list.length) return null;
  if (!list.some((p) => p.game === pinOpen)) pinOpen = null;
  const wrap = el("div", "pins");
  const row = el("div", "pin-row");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "她给你定的品");
  const say = el("p", "pin-say");
  say.setAttribute("aria-live", "polite");
  const buttons = [];
  const paint = () => {
    const open = list.find((p) => p.game === pinOpen) ?? null;
    say.hidden = !open;
    say.textContent = open ? `${GAME_FULL[open.game]}「${open.name}」：${open.words}` : "";
    for (const [b, p] of buttons) {
      b.setAttribute("aria-expanded", String(p.game === pinOpen));
      b.classList.toggle("open", p.game === pinOpen);
    }
  };
  for (const p of list) {
    const b = el("button", "pin");
    b.type = "button";
    b.title = p.words;
    b.setAttribute("aria-label", `${GAME_FULL[p.game]}，她给你定的品：${p.name}`);
    b.append(el("span", "pin-seal", p.name), el("span", "pin-game", GAME_FULL[p.game]));
    b.addEventListener("click", () => {
      pinOpen = pinOpen === p.game ? null : p.game;
      paint();
    });
    buttons.push([b, p]);
    row.append(b);
  }
  paint();
  wrap.append(row, say);
  box.append(wrap);
  return wrap;
}

/**
 * data：{ bond: { name, line, stage, stages: [{ name, date }], unlocked: string[], more }, pins?: [{ game, name, words }], items: [{ id, date, text, tag, kind, game, rec? }], openings?: [{ key, game, name, desc, by }] }。
 * onOpen(rec)：点一条看那一局；onForget(id)：删一条；onRename(key, name)、onDropName(key)：开局名改名、删。
 * @param {HTMLElement} box
 * @param {any} data
 * @param {Record<string, any>} [h]
 */
export function renderBond(box, data, { onOpen, onForget, onRename, onDropName, album, onAlbumPick, onAlbumExportAll, albumExported, now = Date.now(), fresh = null, since = 0 } = {}) {
  box.textContent = "";
  if (!data) {
    box.append(el("p", "note", "……"));
    return;
  }
  const { bond, items } = data;

  // 页头：一段手卷+ 她那一句；阶段名写在手卷上，读屏从手卷的标签读
  const head = el("div", "bond-now has-scroll");
  renderScroll(head, bond, items, { fresh, since, onOpen });
  head.append(el("p", "bond-line", bond.line));
  // 定品的小印：她那一句下面
  renderPins(head, data.pins);
  box.append(head);

  // 下面几节：棋谱本、旧事、开局名、新得。窄窗口里每节能收起（默认只开旧事）；说明句挂在节名的悬停上
  const narrow = !!box.closest('[data-layout="narrow"]');
  const albumList = album?.list ?? [];
  const empty = [album && !albumList.length && "棋谱本", !items.length && "旧事", !bond.unlocked.length && "新得"].filter(Boolean);
  if (empty.length === 3 && !(data.openings ?? []).length) {
    renderBondEmpty(box);
    return;
  }

  // 棋谱本（Q3）：在旧事上面
  if (album && albumList.length) {
    const sec = bondSection(box, "album", "棋谱本", { narrow, count: `${albumList.length} 页`, tip: albumTip(album) });
    renderAlbumList(sec, album, { onPick: onAlbumPick, onExportAll: onAlbumExportAll, exported: albumExported, bare: true });
  }

  if (items.length) {
    const sec = bondSection(box, "memo", "旧事", { narrow, count: `${items.length} 件`, tip: "每件能点开看那一局；不想让她记的能删。" });
    // 按棋种分组（只有一种棋时不写组名）；每件前一枚小印写是哪一种（恩 / 仇 / 趣 / 师）
    const games = ["gomoku", "go", "xiangqi"].filter((g) => items.some((x) => (x.game ?? "gomoku") === g));
    for (const g of games) {
      const list = items.filter((x) => (x.game ?? "gomoku") === g);
      if (games.length > 1) sec.append(el("h3", "memo-g", GAME_FULL[g]));
      const ul = el("ul", "memo");
      ul.setAttribute("aria-label", games.length > 1 ? `旧事：${GAME_FULL[g]}` : "旧事");
      for (const x of list) ul.append(memoRow(x, { now, onOpen, onForget }));
      sec.append(ul);
    }
  }

  // 开局名（docs/board-games/bond.md §3.3）：她起的（或者模板的、你改的），能改、能删
  const names = data.openings ?? [];
  if (names.length) {
    const sec = bondSection(box, "names", "开局名", { narrow, count: `${names.length} 路`, tip: "你常下的那几路开局，她起的名字；开局时她会叫它。能改、能删。" });
    const ul = el("ul", "memo names");
    ul.setAttribute("aria-label", "开局名");
    for (const o of names) {
      const li = el("li", "name-row");
      if (renaming.key === o.key) {
        const form = el("form", "name-edit");
        const input = el("input", "name-in");
        input.value = o.name;
        input.maxLength = 6;
        input.setAttribute("aria-label", `给「${o.name}」改个名字（2–6 个汉字）`);
        const ok = el("button", "chip", "改");
        ok.type = "submit";
        const no = el("button", "chip ink", "算了");
        no.type = "button";
        no.addEventListener("click", () => {
          renaming.key = null;
          renaming.error = null;
          renderBond(box, data, { onOpen, onForget, onRename, onDropName, album, onAlbumPick, onAlbumExportAll, albumExported });
        });
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          renaming.error = null;
          onRename?.(o.key, input.value.trim());
        });
        form.append(input, ok, no);
        li.append(form);
        if (renaming.error) li.append(el("p", "name-err", renaming.error));
        setTimeout(() => input.isConnected && input.focus(), 0);
      } else {
        const t = el("span", "memo-t");
        t.append(el("b", "name-n", `「${o.name}」`), el("span", "memo-tag", ` ${o.desc}${o.by === "you" ? " · 你起的" : o.by === "tpl" ? "" : " · 她起的"}`));
        const edit = el("button", "memo-x name-e", "改");
        edit.type = "button";
        edit.setAttribute("aria-label", `给「${o.name}」改名`);
        edit.addEventListener("click", () => {
          renaming.key = o.key;
          renaming.error = null;
          renderBond(box, data, { onOpen, onForget, onRename, onDropName, album, onAlbumPick, onAlbumExportAll, albumExported });
        });
        const id = `name:${o.key}`;
        const sure = now - (arming.get(id) ?? 0) < 3000;
        const del = el("button", `memo-x${sure ? " sure" : ""}`, sure ? "删？" : "×");
        del.type = "button";
        del.setAttribute("aria-label", sure ? `再点一次删掉「${o.name}」` : `删掉「${o.name}」这个名字`);
        del.title = sure ? "再点一次就删了，她不再叫它" : "删掉这个名字，她不再叫它";
        del.addEventListener("click", () => {
          if (Date.now() - (arming.get(id) ?? 0) < 3000) {
            arming.delete(id);
            onDropName?.(o.key);
            return;
          }
          arming.set(id, Date.now());
          del.textContent = "删？";
          del.classList.add("sure");
          del.setAttribute("aria-label", `再点一次删掉「${o.name}」`);
          setTimeout(() => {
            if (!del.isConnected || Date.now() - (arming.get(id) ?? 0) < 3000) return;
            del.textContent = "×";
            del.classList.remove("sure");
          }, 3100);
        });
        li.append(t, edit, del);
      }
      ul.append(li);
    }
    sec.append(ul);
  }

  if (bond.unlocked.length) {
    const sec = bondSection(box, "new", "新得", { narrow, count: `${bond.unlocked.length} 样`, tip: bond.more ? "还有几样她没提，等她自己说。" : "" });
    const gained = el("div", "bond-new");
    for (const t of bond.unlocked) gained.append(el("p", "bond-u", t));
    if (bond.more) gained.append(el("p", "note", "还有几样她没提，等她自己说。"));
    sec.append(gained);
  }

  // 空着的几节不各写一句「还没有」，合成一行
  if (empty.length) box.append(el("p", "note bond-none", `还没有${empty.join("、")}。`));
}

/** 窄窗口里各节收没收（按节记在这次打开小窗的内存里；页面常整页重画）。默认只开旧事。 */
const secOpen = new Map();

/**
 * 棋缘页下面的一节：节名一行（后面淡淡的数），说明句挂在节名的悬停上。
 * 窄窗口里点节名收起、展开；宽窗口一直开着（节名不能点）。返回装内容的那一块。
 */
function bondSection(box, key, title, { narrow, count = "", tip = "" }) {
  const d = el("details", `bond-sec sec-${key}`);
  d.open = narrow ? (secOpen.get(key) ?? key === "memo") : true;
  const s = el("summary", "lbl");
  s.append(el("span", "sec-t", title));
  if (count) s.append(el("small", "sec-n", count));
  if (tip) s.title = tip;
  if (!narrow) {
    s.tabIndex = -1;
    s.addEventListener("click", (e) => e.preventDefault());
  }
  d.append(s);
  d.addEventListener("toggle", () => {
    if (narrow) secOpen.set(key, d.open);
  });
  box.append(d);
  return d;
}

/** 棋谱本那一节节名的悬停：每种棋几页、最多几页。 */
function albumTip(album) {
  const n = album?.counts ?? {};
  const counts = ["gomoku", "go", "xiangqi"].filter((g) => n[g]).map((g) => `${GAME_FULL[g]} ${n[g]} 页`);
  return `${counts.join("、")}（每种棋最多 30 页）。点一页看那一局。`;
}

/** 三节都空着：一个虚线的印位 + 一句。 */
function renderBondEmpty(box) {
  const p = el("div", "bond-empty");
  const slot = el("span", "seal-slot");
  slot.setAttribute("aria-hidden", "true");
  const say = el("p", "note", "还没有旧事，棋谱本也是空的。下几盘，她会记下一些事；下出值得留的一盘，她会问你收不收。");
  say.title = "菜单「棋录」里也能自己把一局收进棋谱本。";
  p.append(slot, say);
  box.append(p);
}

/** 旧事的一件：一枚小印（恩 / 仇 / 趣 / 师）、日子、那件事（有那一局的能点开）；右边删（点两次）。 */
function memoRow(x, { now, onOpen, onForget }) {
  const li = el("li", `memo-${x.kind}`);
  const what = el(x.rec ? "button" : "span", "memo-t");
  if (x.rec) {
    what.type = "button";
    what.title = "看那一局";
    what.addEventListener("click", () => onOpen?.(x.rec));
  }
  if (x.tag) what.append(el("span", `memo-seal ${KIND_CLS[x.kind] ?? ""}`, x.tag));
  what.append(el("span", "memo-d", x.date), document.createTextNode(` ${x.text}`));
  const armedAt = arming.get(x.id) ?? 0;
  const sure = now - armedAt < 3000;
  const del = el("button", `memo-x${sure ? " sure" : ""}`, sure ? "删？" : "×");
  del.type = "button";
  del.setAttribute("aria-label", sure ? `再点一次删掉「${x.text}」` : `删掉「${x.text}」`);
  del.title = sure ? "再点一次就删了，她不再提" : "删掉，她不再提";
  del.dataset.id = x.id;
  del.addEventListener("click", () => {
    if (Date.now() - (arming.get(x.id) ?? 0) < 3000) {
      arming.delete(x.id);
      onForget?.(x.id);
      return;
    }
    arming.set(x.id, Date.now());
    del.textContent = "删？";
    del.classList.add("sure");
    del.setAttribute("aria-label", `再点一次删掉「${x.text}」`);
    setTimeout(() => {
      if (!del.isConnected || Date.now() - (arming.get(x.id) ?? 0) < 3000) return;
      del.textContent = "×";
      del.classList.remove("sure");
      del.setAttribute("aria-label", `删掉「${x.text}」`);
    }, 3100);
  });
  li.append(what, del);
  return li;
}

/** 「开赌」点开了那张单子（页面自己的事，插件不知道）。 */
let wagerPicking = false;

/**
 * 「本局」纸上赌注那一块（docs/board-games/bond.md §3.3，重新设计）。插件的 wagerView（src/bond-play.ts）决定是哪一种：
 * 兑现这一盘的 · 你赢了等你挑 / 写的 · 刚下完欠着的 · 这盘赌了的 · 她不应 · 她提的 · 开赌的单子 · 平时一行「赌一盘？」。
 * 状态没变不重画（输入框里写了一半不被别的消息冲掉）。
 */
export function renderWager(box, w, h = {}) {
  const { onSet, onWelch, onSaid, onSwap, onSkip, onGrip, onLine, onNick, onInk } = h;
  if (!w?.open || w.cur || w.offer || w.refused) wagerPicking = false;
  const sig = JSON.stringify([w, wagerPicking]);
  if (box.dataset.sig === sig && !box.hidden && box.childNodes.length) return;
  box.dataset.sig = sig;
  box.textContent = "";
  const again = () => renderWager(box, w, h);
  const btn = (text, cls, fn, label) => {
    const b = el("button", `chip${cls ? ` ${cls}` : ""}`, text);
    b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    b.addEventListener("click", fn);
    return b;
  };
  const head = (b, text) => {
    const p = el("p", "wager-t");
    p.append(el("b", null, b), document.createTextNode(text));
    box.append(p);
    return p;
  };
  const sub = (text) => box.append(el("p", "wager-s", text));
  const row = (...bs) => {
    const r = el("div", "wager-row");
    r.append(...bs);
    box.append(r);
    return r;
  };
  const show = () => (box.hidden = false);
  const owe = w?.owe?.on ? w.owe : null;
  // 这一盘在兑现欠着的
  if (owe) {
    show();
    if (owe.loser === "her" && owe.stake === "say") {
      const p = head("赌注 ", `她欠你的那句「${owe.line ?? ""}」，说了。`);
      p.append(el("span", "wager-seal", "兑"));
      return;
    }
    head("赌注 ", owe.text);
    if (owe.loser === "you") {
      const r = row();
      if (owe.stake === "say" && !owe.said) r.append(btn("认了", "ink", () => onSaid?.(), `认了：${owe.line ?? "愿赌服输"}`));
      r.append(btn("不认这个", "", () => onWelch?.(), "不认这个赌注（她会记一笔）"));
    }
    return;
  }
  // 你赢了：挑她欠的那句 / 起外号 / 题字
  if (w?.claim) {
    show();
    const c = w.claim;
    if (c.stake === "say") {
      head("你赢了这注 ", "她欠你一句。挑一句，下一盘开局她得说：");
      const r = row(...c.lines.map((l) => btn(l, "", () => onLine?.(l), `让她说：${l}`)));
      r.setAttribute("role", "group");
      r.setAttribute("aria-label", "让她说哪句");
      sub("不挑就由她挑一句。");
      return;
    }
    const nick = c.stake === "nick";
    head("你赢了这注 ", nick ? `给这盘那一路开局起个外号${c.desc ? `（${c.desc}）` : ""}：` : "给这盘题一行字，收进棋谱本：");
    const form = el("form", "wager-form");
    const input = el("input", "name-in wager-in");
    input.maxLength = nick ? 6 : c.max;
    input.placeholder = nick ? "2–6 个汉字" : `最多 ${c.max} 个字`;
    input.setAttribute("aria-label", nick ? "外号（2–6 个汉字）" : `题字（最多 ${c.max} 个字）`);
    const ok = el("button", "chip ink", nick ? "起" : "题");
    ok.type = "submit";
    const no = btn("算了", "", () => onSkip?.());
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (v) (nick ? onNick : onInk)?.(v);
    });
    form.append(input, ok, no);
    box.append(form);
    if (w.note) box.append(el("p", "name-err", w.note));
    return;
  }
  // 刚下完、还没开下一盘：写一行欠着的（下一盘照着摆）
  if (w?.owe && !w.owe.on && !w.cur && !w.open) {
    show();
    head("欠着 ", w.owe.stake === "say" && w.owe.loser === "her" ? `下一盘开局她得说「${w.owe.line ?? ""}」` : `下一盘${w.owe.text.replace(/^这盘/, "")}`);
    return;
  }
  if (!w || !(w.cur || (w.can && w.open))) {
    box.hidden = true;
    return;
  }
  show();
  if (w.cur) {
    head("这盘赌了 ", `${w.cur.name}：${w.cur.text}`);
    return;
  }
  if (w.refused) {
    head("她不赌 ", w.refused.name);
    sub(w.refused.why);
    row(
      btn("换一样", "ink", () => {
        wagerPicking = true;
        renderWager(box, { ...w, refused: null }, h);
      }),
      btn("不赌了", "", () => onSet?.(null)),
    );
    return;
  }
  if (w.offer) {
    head("她想赌 ", w.offer.name);
    sub(`${w.offer.text}。`);
    const r = row(btn("应了", "ink", () => onSet?.(w.offer.stake), `应了：${w.offer.name}`));
    if (w.offer.more) r.append(btn("换一样", "", () => onSwap?.(), "让她换一样赌"));
    r.append(btn("不赌", "", () => onSet?.(null)));
    return;
  }
  if (wagerPicking) {
    head("你开赌 ", "赌什么？");
    const ul = el("ul", "wager-list");
    ul.setAttribute("aria-label", "赌什么");
    for (const s of w.stakes ?? []) {
      const li = el("li");
      const b = el("button", "wager-pick");
      b.type = "button";
      b.append(el("b", null, s.name), el("span", null, s.what));
      b.setAttribute("aria-label", `赌${s.name}：${s.what}`);
      b.addEventListener("click", () => {
        wagerPicking = false;
        onSet?.(s.stake);
      });
      li.append(b);
      ul.append(li);
    }
    if (w.more) ul.append(el("li", "wager-more", "还有几样她没提，熟了再说。"));
    box.append(ul);
    row(
      btn("算了", "", () => {
        wagerPicking = false;
        again();
      }),
    );
    return;
  }
  const p = head("赌一盘？", "");
  p.append(
    btn("开赌", "", () => {
      wagerPicking = true;
      again();
    }),
  );
  if (w.grip) p.append(btn("翻旧账", "", () => onGrip?.(), "翻旧账：用掉你攥着她的那个把柄"));
  else p.append(el("span", "wager-s", "落子前都能开"));
}

// ── 棋谱本（docs/board-games/bond.md §3.4，Q3）─────────────────────────────


/**
 * 「棋缘」页里的棋谱本那一段：每页一行（日期 · 棋 · 结果 — 为什么收），点开看那一页；下面「导出整本」。
 * album：{ list: [{ id, game, date, result, why }], counts }；exported：整本导出的结果（文件名数组 / false 没存成 / null 在存）。
 * @param {HTMLElement} box
 * @param {any} album
 * @param {Record<string, any>} [h]
 */
export function renderAlbumList(box, album, { onPick, onExportAll, exported, hidden = false, bare = false } = {}) {
  // bare：棋缘页里那一节（节名和页数在节名那一行，这里只摆列表和「导出整本」）
  if (!bare) box.append(el("h2", "lbl", "棋谱本"));
  const list = album?.list ?? [];
  if (!list.length) {
    // hidden：棋缘藏着（没有模型，docs/standalone.md §15）：她不问，只能自己收
    box.append(el("p", "note", hidden ? "还没有。点开一局，在复盘那一页「收进棋谱本」。" : "还没有。下出值得留的一盘，她会问你收不收；菜单「棋录」里也能自己收。"));
    return;
  }
  const ul = el("ul", "memo album-list");
  ul.setAttribute("aria-label", "棋谱本");
  for (const p of list) {
    const li = el("li", "album-row");
    const b = el("button", "memo-t");
    b.type = "button";
    // 一行放不下时末尾省略号（以前硬切），悬停写全
    b.title = `看这一页：${p.date} ${GAME_FULL[p.game] ?? ""} · ${p.result} — ${p.why}`;
    if (bare) {
      // 前面一枚小印写哪种棋（五 / 围 / 象），后面日子、结果、为什么收
      const seal = el("span", "memo-seal k-game", (GAME_FULL[p.game] ?? "").slice(0, 1));
      seal.setAttribute("aria-label", GAME_FULL[p.game] ?? "");
      b.append(seal, el("span", "memo-d", p.date), document.createTextNode(` ${p.result}`), el("span", "memo-tag", ` — ${p.why}`));
    } else b.append(el("span", "memo-d", p.date), document.createTextNode(` ${GAME_FULL[p.game] ?? ""} · ${p.result}`), el("span", "memo-tag", ` — ${p.why}`));
    b.addEventListener("click", () => onPick?.(p.id));
    li.append(b);
    ul.append(li);
  }
  box.append(ul);
  const all = el("button", "link", "导出整本");
  all.type = "button";
  all.addEventListener("click", () => onExportAll?.());
  if (bare) {
    const foot = el("p", "note links album-foot");
    foot.append(all);
    box.append(foot);
  } else {
    const n = album.counts ?? {};
    const counts = ["gomoku", "go", "xiangqi"].filter((g) => n[g]).map((g) => `${GAME_FULL[g]} ${n[g]} 页`);
    const foot = el("p", "note links");
    foot.append(document.createTextNode(`${counts.join("、")}（每种棋最多 30 页）。 `));
    foot.append(all);
    box.append(foot);
  }
  if (exported !== undefined) box.append(exportNote(exported, "Markdown"));
}

/** 棋谱本导出那一行（桌面版另存为的挂上完整位置）。 */
function exportNote(files, what) {
  const p = el("p", "note", exportWords(files, what));
  if (files && !Array.isArray(files)) showFull(p, exportFull(files.how, files.where, files.files));
  return p;
}

/**
 * 导出存好了写在哪（插件回的 how、where，src/hand-out.ts）：浏览器下载的、你选的文件夹里的（桌面版另存为）、数据文件夹 exports 里的。
 * 桌面版另存为只写文件夹的名字，完整的位置挂在那一行上（exportFull、showFull：鼠标悬停、读屏）。
 * how 是 "unsaved"（桌面版另存为取消了）时给 null：那一行写 NOT_SAVED。
 */
export function exportWhere(how, where) {
  if (how === "unsaved") return null;
  if (how === "download") return "浏览器下载的";
  if (how === "saved" && where) return `${folderName(where)} 里的`;
  return "插件数据文件夹 exports 里的";
}
export const NOT_SAVED = "没存：另存为取消了。";

/** 路径的最后一节（D:\棋谱\ → 棋谱）；盘符、根目录这种没有最后一节的照原样。 */
export function folderName(where) {
  const parts = String(where).split(/[\\/]+/).filter(Boolean);
  const last = parts.at(-1);
  return !last || /^[A-Za-z]:$/.test(last) ? String(where) : last;
}

/** 桌面版另存为存到的完整位置（一个文件一条，用「、」隔开）；不是另存为的给 null。 */
export function exportFull(how, where, files) {
  if (how !== "saved" || !where || !files?.length) return null;
  const sep = String(where).includes("\\") ? "\\" : "/";
  const dir = String(where).replace(/[\\/]+$/, "");
  return files.map((f) => `${dir}${sep}${f}`).join("、");
}

/** 那一行挂上完整位置：鼠标悬停（title）看得到，读屏念得到（后面一段藏起来的字）。full 是 null 时拿掉。 */
export function showFull(node, full) {
  for (const c of [...node.children]) if (c.classList.contains("sr-only")) c.remove();
  if (!full) return void node.removeAttribute("title");
  node.title = full;
  const sr = document.createElement("span");
  sr.className = "sr-only";
  sr.textContent = ` ${full}`;
  node.append(sr);
}

/** files：文件名数组（写进了数据文件夹）、{ files, how, where }（单独运行：浏览器下载、桌面版另存为）、false 没存成、null 在存。 */
function exportWords(files, what) {
  if (files === null) return "在存……";
  if (!files) return "没存成：看看数据文件夹能不能写。";
  const list = Array.isArray(files) ? files : files.files;
  const where = Array.isArray(files) ? exportWhere() : exportWhere(files.how, files.where);
  if (where === null) return NOT_SAVED;
  return `存好了：${where} ${list.join("、")}${what ? `（${what}）` : ""}。`;
}

const EXPORT_WHAT = { gomoku: "文本", go: "SGF，Sabaki、KaTrain 能打开", xiangqi: "PGN 和中文记谱" };

/**
 * 棋谱本的一页（插件的 pageView）：头一行、题记、为什么收、关键一手、赌注；看这局 / 复盘 / 导出 / 拿掉（点两次）。
 * 题记是模板的（叫不了模型那次）能「让她写一句」再叫一次。
 * @param {HTMLElement} box
 * @param {any} page
 * @param {Record<string, any>} [h]
 */
export function renderAlbumPage(box, page, { onBack, onView, onReview, onExport, onRemove, onInscribe, exported, inscribing, hidden = false, now = Date.now() } = {}) {
  box.textContent = "";
  // hidden：棋缘藏着（没有模型）：从「棋录」进来、回「棋录」；题记是模板那一句，不写「她题」、没有「让她写一句」
  const back = el("button", "link alb-back", hidden ? "‹ 回到棋录" : "‹ 回到棋缘");
  back.type = "button";
  back.addEventListener("click", () => onBack?.());
  box.append(back);
  if (!page) {
    box.append(el("p", "note", "这一页找不到了。"));
    return;
  }
  box.append(el("h2", "lbl", "棋谱本"));
  const head = el("div", "bond-now alb-head");
  head.append(el("b", "bond-name", page.head), el("p", "bond-line", `${page.date} · ${page.result} · ${page.moves} ${page.unit}`));
  box.append(head);
  // 题记
  const ins = el("figure", "alb-ins");
  if (inscribing && !hidden) ins.append(el("p", "alb-q wait", "她在想写什么……"));
  else if (page.inscription) {
    ins.append(el("blockquote", "alb-q", page.inscription.text));
    ins.append(el("figcaption", "memo-tag", hidden ? (page.inscription.by === "her" ? "她的题记" : "题记") : page.inscription.by === "her" ? "她的题记" : "她的题记（那时叫不了模型，先用的现成的一句）"));
  } else ins.append(el("p", "alb-q none", "还没有题记。"));
  if (!hidden && !inscribing && (!page.inscription || page.inscription.by === "tpl")) {
    const again = el("button", "link", "让她写一句");
    again.type = "button";
    again.addEventListener("click", () => onInscribe?.(page.id));
    ins.append(again);
  }
  box.append(ins);
  box.append(el("h3", "lbl sub", "为什么收"));
  const why = el("ul", "alb-why");
  for (const r of page.reasons) why.append(el("li", null, r));
  box.append(why);
  const facts = el("p", "note alb-facts");
  const bits = [];
  if (page.key) bits.push(`关键一手：第 ${page.key} ${page.unit}`);
  if (page.bet) bits.push(`赌注：${page.bet}`);
  if (page.ink) bits.push(`题字：「${page.ink.text}」（${page.ink.by === "you" ? "你题的" : "她题的"}）`);
  if (page.stage && !hidden) bits.push(`收的时候你们是${page.stage}`);
  facts.textContent = bits.join("；");
  if (bits.length) box.append(facts);
  const row = el("div", "wager-row alb-acts");
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "这一页");
  const btn = (text, cls, fn, label) => {
    const b = el("button", `chip${cls ? ` ${cls}` : ""}`, text);
    b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    b.addEventListener("click", fn);
    return b;
  };
  row.append(btn("看这局", "", () => onView?.(page.id)), btn("复盘", "", () => onReview?.(page.id), page.key ? `复盘，停在第 ${page.key} ${page.unit}` : "复盘"), btn("导出", "", () => onExport?.(page.id)));
  const id = `album:${page.id}`;
  const sure = now - (arming.get(id) ?? 0) < 3000;
  const del = btn(sure ? "拿掉？" : "拿掉", sure ? "sure" : "", () => {
    if (Date.now() - (arming.get(id) ?? 0) < 3000) {
      arming.delete(id);
      onRemove?.(page.id);
      return;
    }
    arming.set(id, Date.now());
    del.textContent = "拿掉？";
    del.setAttribute("aria-label", "再点一次，从棋谱本里拿掉这一页");
    setTimeout(() => {
      if (!del.isConnected || Date.now() - (arming.get(id) ?? 0) < 3000) return;
      del.textContent = "拿掉";
      del.setAttribute("aria-label", "从棋谱本里拿掉这一页");
    }, 3100);
  }, sure ? "再点一次，从棋谱本里拿掉这一页" : "从棋谱本里拿掉这一页");
  row.append(del);
  box.append(row);
  if (exported !== undefined) box.append(exportNote(exported, EXPORT_WHAT[page.game]));
  if (!page.there) box.append(el("p", "note", "对局记录里已经没有这一局了，副本在棋谱本里；看的时候放回对局记录。"));
}

/**
 * 一局完了她问收不收（offer：插件的 offerView）；你在「以前的」里点「收进棋谱本」碰上满了也用这一块（只画换掉哪一页）。
 * 满了：挑一页换掉（下拉，旧的在前）。added：刚收好（{ id } 或 { error }）。
 * @param {HTMLElement} box
 * @param {any} offer
 * @param {Record<string, any>} [h]
 */
export function renderAlbumOffer(box, offer, { onKeep, onDecline, onSee, added, hidden = false } = {}) {
  box.textContent = "";
  if (added?.id) {
    box.hidden = false;
    const p = el("p", "wager-t");
    p.append(el("b", null, "收好了"), document.createTextNode(hidden ? " 在「棋录 ▸ 棋谱本」里。 " : " 在「棋缘 ▸ 棋谱本」里。 "));
    const see = el("button", "link", "去看");
    see.type = "button";
    see.addEventListener("click", () => onSee?.(added.id));
    p.append(see);
    box.append(p);
    return;
  }
  if (!offer) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  const line = el("p", "wager-t");
  line.append(el("b", null, "棋谱本"), document.createTextNode(" 这盘……收进本子？"));
  box.append(line);
  if (offer.reasons?.length) box.append(el("p", "note", offer.reasons.join("；")));
  const row = el("div", "wager-row");
  let pick = null;
  if (offer.full) {
    box.append(el("p", "note", `本子里${GAME_FULL[offer.game]}满 30 页了：收下要换掉一页。`));
    const lab = el("label", "alb-swap");
    lab.append(el("span", null, "换掉 "));
    pick = el("select", "alb-pick");
    pick.setAttribute("aria-label", "换掉哪一页");
    for (const p of offer.pages ?? []) {
      const o = el("option", null, `${p.date} ${p.result} — ${p.why}`);
      o.value = p.id;
      pick.append(o);
    }
    lab.append(pick);
    box.append(lab);
  }
  const keep = el("button", "chip ink", offer.full ? "换掉并收下" : "收下");
  keep.type = "button";
  keep.addEventListener("click", () => onKeep?.(offer.recordId, pick ? pick.value : undefined));
  const no = el("button", "chip", "不用");
  no.type = "button";
  no.addEventListener("click", () => onDecline?.());
  row.append(keep, no);
  box.append(row);
  if (added?.error && !offer.full) box.append(el("p", "note", added.error));
}
