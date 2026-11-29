// shoot-journey-feel.mjs 叠上去的那一层（在页面里跑，page.evaluate(OVERLAY, o)）：盘边的卡签、卡起作用时按的朱印、成路的朱印、关主带的路数。
// 是示意，不是产品代码。o：{ scene: act | made | boss | boss-on, tag: a | b | c, mk: m1 | m2 | null, narrow, dark, snap }。
export const OVERLAY = (o) => {
  const $ = (id) => document.getElementById(id);
  // 全用视口坐标：叠层 fixed 铺满；棋盘画出来的范围按格点算（画布比盘大，窄窗口尤其）
  const C = $("board").getBoundingClientRect();
  const k = C.width / $("board").offsetWidth;
  const pt = (i) => {
    const [x, y] = window.__boardGamesPointOf(i);
    return [C.left + x * k, C.top + y * k];
  };
  const [x0, y0] = pt(0);
  const [x1, y1] = pt(224);
  const step = (x1 - x0) / 14;
  const pad = step * 1.25;
  const B = { left: x0 - pad, top: y0 - pad, right: x1 + pad, bottom: y1 + pad, width: x1 - x0 + 2 * pad, height: y1 - y0 + 2 * pad };
  const W = { left: 0, top: 0, width: innerWidth, height: innerHeight };
  const bx = B.left;
  const by = B.top;
  const ink = o.dark ? "#d9cdb4" : "#2b2219";
  const paper = o.dark ? "#3a332a" : "#f4ecda";
  const zhu = "#b8322a";
  const brush = `'BG Brush', 'STKaiti', 'KaiTi', serif`;
  const song = `'BG Serif', 'SimSun', serif`;
  const layer = document.createElement("div");
  layer.style.cssText = "position:fixed;inset:0;z-index:60;pointer-events:none";
  document.body.append(layer);
  const add = (css, html = "", to = layer) => {
    const n = document.createElement("div");
    n.style.cssText = `position:absolute;${css}`;
    n.innerHTML = html;
    to.append(n);
    return n;
  };
  const boss = o.scene.startsWith("boss");
  // 你手上的：先声成了路（先机），石阵 2 / 3
  const MINE = [
    { way: "先", wayName: "先声", made: "先机", cards: ["先手", "蓄势", "双子"] },
    { way: "石", wayName: "石阵", made: null, n: 2, cards: ["落石", "投石"] },
  ];
  // 关主「捉弄」带的：石阵（落石她挑落点、投石）
  const HERS = [{ way: "石", wayName: "石阵", made: null, cards: ["落石", "投石"], note: "她挑落点" }];
  const hot = o.scene === "act" || o.scene === "hover" ? "落石" : null; // 你这边起作用的那一张
  const herHot = o.scene === "boss-on" ? "落石" : null;
  const madeHot = o.scene === "made";

  // 刚起作用的那一格：盘上一圈朱
  const ringAt = (name) => {
    const m = /^([A-O])(\d+)$/.exec(name);
    const i = (15 - Number(m[2])) * 15 + (m[1].charCodeAt(0) - 65);
    const [x, y] = pt(i);
    const r = step * 0.62;
    add(`left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px;border:2px solid ${zhu};border-radius:50%;opacity:.85`);
  };
  if (o.scene === "act" || o.scene === "hover" || o.scene === "boss-on") ringAt(o.snap?.level?.rocks?.[0] ?? "D7");

  // 印：一个或两个字的方印。fill：朱底；否则朱框墨字（还没起作用）
  const seal = (txt, size, { fill = true, rot = -4, dim = false, row = false } = {}) => {
    const v = [...txt].length > 1;
    return `<div style="display:inline-flex;flex-direction:${row ? "row" : "column"};align-items:center;justify-content:center;
      width:${v && row ? size * 1.75 : size}px;height:${v && !row ? size * 1.75 : size}px;border-radius:${size * 0.1}px;rotate:${rot}deg;
      ${fill ? `background:${zhu};color:#f7eadc;` : `border:1.5px solid ${zhu};color:${zhu};background:${o.dark ? "#2a241e" : "#fbf6ea"};`}
      font:400 ${size * 0.72}px/0.98 ${brush};opacity:${dim ? 0.55 : 0.95};box-shadow:${fill ? "0 0 0 1px rgba(184,50,42,.25)" : "none"}">${[...txt].map((c) => `<span>${c}</span>`).join("")}</div>`;
  };

  // ── 甲 竖签：纸签立在桌上，一路一束（顶上路数的印），成了路的那束顶上一枚朱印写成路的名字 ──
  const slips = (groups, x0, y0, { w = 26, h = 128, her = false, gap = 4, flat = false } = {}) => {
    let x = x0;
    if (flat) {
      // 窄窗口：纸签横着放（地方只有一指高），路数的印放在一束的左边
      for (const g of groups) {
        add(`left:${x}px;top:${y0 + (g.made ? -4 : 2)}px`, g.made ? seal(g.made, 16, { rot: -3 }) : seal(g.way, 18, { fill: false, rot: -3 }));
        x += g.made ? 20 : 22;
        for (const c of g.cards) {
          const on = c === (her ? herHot : hot);
          add(`left:${x}px;top:${y0}px;width:34px;height:22px;background:${paper};border:1px solid ${o.dark ? "#5a4f40" : "#cdbd9c"};box-sizing:border-box;
            box-shadow:1px 2px 3px rgba(0,0,0,${o.dark ? 0.45 : 0.18});${g.made ? `border-left:3px solid ${zhu};` : ""}
            font:400 12px/20px ${song};text-align:center;color:${ink}`, c);
          if (on) add(`left:${x + 18}px;top:${y0 - 12}px`, seal(g.way, 18, { rot: -8 }));
          x += 34 + 3;
        }
        x += 6;
      }
      return;
    }
    for (const g of groups) {
      const gx = x;
      for (const c of g.cards) {
        const on = c === (her ? herHot : hot);
        const n = add(
          `left:${x}px;top:${y0}px;width:${w}px;height:${h}px;background:${paper};border:1px solid ${o.dark ? "#5a4f40" : "#cdbd9c"};
           box-shadow:1px 2px 3px rgba(0,0,0,${o.dark ? 0.45 : 0.18});display:flex;flex-direction:column;align-items:center;padding-top:6px;box-sizing:border-box;
           ${g.made ? `border-top:3px solid ${zhu};` : ""}`,
          `<div style="writing-mode:vertical-rl;font:400 15px/1 ${song};letter-spacing:.18em;color:${ink}">${c}</div>`,
        );
        if (on) add(`left:${x - 6}px;top:${y0 + h - 40}px`, seal(g.way, 30, { rot: -8 }));
        x += w + gap;
      }
      // 这一束顶上：路数的印（成了路：朱底的成路名）
      const mid = (gx + x - gap) / 2;
      if (g.made) {
        const big = madeHot && o.mk === "m2";
        const sz = big ? 34 : 22;
        add(`left:${mid - sz / 2}px;top:${y0 - sz * 1.75 - 6}px`, seal(g.made, sz, { rot: -3 }));
        if (big) add(`left:${mid - 46}px;top:${y0 - sz * 1.75 - 26}px;width:92px;height:${sz * 1.75 + 40}px;border-radius:50%;background:radial-gradient(closest-side, rgba(184,50,42,.18), transparent)`);
      } else {
        add(`left:${mid - 11}px;top:${y0 - 28}px`, seal(g.way, 22, { fill: false, rot: -3 }));
        add(`left:${mid + 13}px;top:${y0 - 24}px;font:11px ${song};color:${o.dark ? "#a89a82" : "#7a6a55"}`, `${g.n ?? g.cards.length}/3`);
      }
      x += 12;
    }
  };

  // ── 乙 盘边小印：一张卡一枚两个字的小印，贴着棋盘外沿排一列（没起作用：朱框；起作用、成了路：朱底） ──
  const seals = (groups, x0, y0, { dir = "col", her = false } = {}) => {
    let x = x0;
    let y = y0;
    const sz = 22;
    for (const g of groups) {
      if (g.made) {
        const big = madeHot && o.mk === "m2";
        const s2 = big ? 32 : 26;
        add(`left:${x - (s2 - sz) / 2}px;top:${y}px`, seal(g.made, s2, { rot: -3 }));
        if (big) add(`left:${x - 30}px;top:${y - 16}px;width:${sz + 60}px;height:${s2 * 1.75 + 32}px;border-radius:50%;background:radial-gradient(closest-side, rgba(184,50,42,.2), transparent)`);
        if (dir === "col") y += s2 * 1.75 + 8;
        else x += s2 + 8;
      }
      for (const c of g.cards) {
        const on = c === (her ? herHot : hot);
        add(`left:${x}px;top:${y}px`, seal(c, on ? sz + 4 : sz, { fill: on || !!g.made, rot: on ? -7 : -2, dim: !on && !g.made }));
        if (dir === "col") y += sz * 1.75 + 6;
        else x += sz + 6;
      }
      if (dir === "col") y += 10;
      else x += 12;
    }
  };

  // ── 丙 盘上一行题签：棋盘上沿外一行小字，一路一段 ──
  const line = (groups, x, y, { her = false, align = "left", width = 400 } = {}) => {
    const part = (g) =>
      `<span style="color:${zhu};font-family:${brush};font-size:15px">${g.way}</span> ` +
      g.cards.map((c) => `<span style="${c === (her ? herHot : hot) ? `color:${zhu};border-bottom:2px solid ${zhu};` : ""}">${c}</span>`).join("·") +
      (g.made ? ` <span style="color:#f7eadc;background:${zhu};padding:0 3px;border-radius:2px;font-family:${brush};${madeHot && o.mk === "m2" ? "font-size:17px;box-shadow:0 0 8px rgba(184,50,42,.6)" : ""}">${g.made}</span>` : ` <span style="opacity:.6">${g.n ?? g.cards.length}/3</span>`);
    add(`left:${x}px;top:${y}px;width:${width}px;text-align:${align};font:13px/1.5 ${song};color:${ink};white-space:nowrap`, (her ? `<span style="opacity:.7">关主带 </span>` : "") + groups.map(part).join(`<span style="opacity:.35"> ｜ </span>`));
  };


  // ── 丁 手牌：你的卡签从屏幕下沿探出一截，只露顶上一个字；鼠标移上去整手展开。她的从上沿垂下来，只露底下一个字 ──
  // 起作用的那一张自己探出来一截、按一枚路数的印；成了路的那一束顶上一道朱
  const INFO = { 先手: "开局多一颗子", 蓄势: "攒了 1 颗", 双子: "这关还剩 1 次", 落石: "第 20 手落 M8", 投石: "这关还剩 1 次" };
  const HER_INFO = { 落石: "落点她挑", 投石: "每关一次" };
  const hand = (groups, { her = false, open = false } = {}) => {
    const nw = o.narrow;
    const cw = nw ? 40 : 56;
    const ch = nw ? 118 : 150;
    const peek = nw ? 30 : 34;
    const ids = groups.flatMap((g) => g.cards.map((c) => ({ g, c })));
    const total = ids.length * (cw + 4) + (groups.length - 1) * 14 + (groups.some((g) => g.made) ? (nw ? 22 : 28) : 0);
    const cx = nw ? W.width / 2 : (B.left + B.right) / 2;
    // 一条带子，超出的裁掉：卡像是从窗口外面 / 上沿底下伸出来的
    const top0 = her ? (o.narrow ? 70 : 50) : 0;
    const box = add(her ? `left:0;right:0;top:${top0}px;height:${ch}px;overflow:hidden` : `left:0;right:0;bottom:0;height:${ch + 30}px;overflow:hidden`);
    const H = her ? ch : ch + 30;
    let x = cx - total / 2;
    for (const g of groups) {
      if (g.made) {
        const sz = nw ? 16 : 20;
        const big = madeHot && o.mk === "m2";
        const flat = !open && !big && !madeHot;
        const y = her ? peek - sz * 1.75 - 2 : flat ? H - peek + 6 : H - (open ? ch - 6 : big ? 92 : peek) - (big ? 30 : 0);
        add(`left:${x - (flat ? sz * 0.6 : 0)}px;top:${Math.max(2, y)}px`, seal(g.made, flat ? sz - 2 : big ? sz + 10 : sz, { rot: -4, row: flat }), box);
        if (big) add(`left:${x - 30}px;top:${y - 20}px;width:${total * 0.62}px;height:120px;border-radius:50%;background:radial-gradient(closest-side, rgba(184,50,42,.22), transparent)`, "", box);
        x += nw ? 22 : 28;
      }
      g.cards.forEach((c, k) => {
        const on = c === (her ? herHot : hot);
        const rise = open ? ch - 8 : on ? (nw ? 66 : 84) : madeHot && g.made ? (nw ? 66 : 84) : peek;
        const top = her ? rise - ch : H - rise;
        const rot = open ? (k - (g.cards.length - 1) / 2) * 2.2 : 0;
        const card = add(
          `left:${x}px;top:${top}px;width:${cw}px;height:${ch}px;box-sizing:border-box;background:${paper};
           border:1px solid ${o.dark ? "#5a4f40" : "#cdbd9c"};border-radius:3px;rotate:${rot}deg;transform-origin:50% ${her ? "0%" : "100%"};
           box-shadow:0 ${her ? 3 : -2}px 6px rgba(0,0,0,${o.dark ? 0.5 : 0.18});${g.made ? (her ? `border-bottom:3px solid ${zhu};` : `border-top:3px solid ${zhu};`) : ""}
           display:flex;flex-direction:${her ? "column-reverse" : "column"};align-items:center;padding:${nw ? 3 : 5}px 3px;gap:${nw ? 4 : 6}px`,
          `<div style="font:400 ${nw ? 20 : 26}px/1 ${brush};color:${on ? zhu : ink}">${c[0]}</div>
           <div style="font:400 ${nw ? 11 : 13}px/1.2 ${song};color:${ink};letter-spacing:.1em">${c}</div>
           <div style="display:flex;gap:3px;align-items:center">${seal(g.way, nw ? 12 : 14, { fill: false, rot: 0 })}<span style="font:${nw ? 9 : 10}px ${song};color:${o.dark ? "#a89a82" : "#7a6a55"}">${g.wayName}</span></div>
           <div style="font:${nw ? 9 : 11}px/1.35 ${song};color:${o.dark ? "#b9ab92" : "#6a5a45"};text-align:center;padding:0 2px">${(her ? HER_INFO : INFO)[c] ?? ""}</div>`,
          box,
        );
        if (on) add(`left:${x + cw - (nw ? 16 : 20)}px;top:${her ? rise - 26 : H - rise - 8}px`, seal(g.way, nw ? 20 : 26, { rot: -10 }), box);
        x += cw + 4;
      });
      x += 14;
    }
    // 展开时：鼠标停在手牌上（示意一个指针）
    if (open && !her) add(`left:${cx + 18}px;top:${innerHeight - 40}px;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:14px solid ${ink};rotate:-25deg;filter:drop-shadow(0 0 1px ${paper})`);
  };
  if (o.tag === "d") {
    hand(MINE, { open: o.scene === "hover" });
    if (boss) hand(HERS, { her: true });
  } else if (!o.narrow) {
    if (o.tag === "a") {
      slips(MINE, 22, 272, { h: 100 });
      if (boss) slips(HERS, B.right + 18, 140, { her: true, h: 108 });
    } else if (o.tag === "b") {
      seals(MINE, B.right + 12, by + 20);
      if (boss) seals(HERS, bx - 36, 262, { her: true });
    } else {
      line(MINE, bx + 6, by - 24, { width: B.width });
      if (boss) line(HERS, bx, by - 24, { her: true, align: "right", width: B.width - 6 });
    }
  } else {
    const below = B.bottom - W.top;
    if (o.tag === "a") {
      slips(MINE, W.width - 240, below + 34, { flat: true });
      if (boss) slips(HERS, 12, below + 34, { her: true, flat: true });
    } else if (o.tag === "b") {
      seals(MINE, W.width - 214, below + 22, { dir: "row" });
      if (boss) seals(HERS, 14, below + 22, { dir: "row", her: true });
    } else {
      line(MINE, 12, below + 22, { width: W.width - 24, align: "right" });
      if (boss) line(HERS, 12, below + 44, { her: true, width: W.width - 24, align: "left" });
    }
  }

  // 成路「先机」的大印：A 盘中按一枚大印（盘面略暗），随后落到签上；B 只在签上按（上面已经画大了一圈）
  if (madeHot && o.mk === "m1") {
    add(`left:${bx}px;top:${by}px;width:${B.width}px;height:${B.height}px;background:rgba(0,0,0,${o.dark ? 0.18 : 0.08})`);
    const sz = Math.round(B.width * 0.13);
    add(`left:${bx + B.width * 0.62}px;top:${by + B.height * 0.16}px;filter:drop-shadow(0 0 6px rgba(184,50,42,.35))`, seal("先机", sz, { rot: -5 }));
  }

  // 关主带路数：登场时「捉弄」那枚印下面再按一枚小的「石阵」；落到盘角以后跟在名字印旁边
  if (boss) {
    const bs = $("bossseal");
    // 假时钟下登场的动画没收尾：这一盘下了几手了，印照产品落到盘角
    if (bs && o.scene === "boss-on") {
      bs.style.transition = "none";
      bs.dataset.at = "corner";
    }
    if (bs && !bs.hidden) {
      const r = bs.getBoundingClientRect();
      const mid = bs.dataset.at === "mid";
      const sz = mid ? 22 : o.narrow ? 13 : 16;
      add(`left:${r.left - W.left + (mid ? 4 : r.width + 4)}px;top:${mid ? r.bottom - W.top + 6 : r.top - W.top}px`, seal("石阵", sz, { fill: false, rot: -2 }));
    }
  }
};
