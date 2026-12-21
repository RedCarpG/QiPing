// 排版重叠检查（在页面里跑）：字压着字、子元素掉出带框的父元素、字被裁掉一半、字出了窗口。
//   const found = await page.evaluate(scanLayout, { ignore: ["#fx"] });
// 截图脚本 shoot-overlap.mjs 和页面测试 layout-overlap.dom.test.ts 共用。整个函数要能原样送进页面：不引外面的东西。
// 回来的每一条：{ kind, a, b?, box: [x, y, w, h] }；kind 是
//   text   两段字（不同元素）压在一起，而且叠的地方上面没有不透明的东西盖着（盖着的是有意的浮层，不算）
//   spill  子元素出了父元素的框（父元素有边框或底色、overflow 是 visible），出去 > 2 像素
//   cut    字被 overflow 不是 visible、也不能滚的祖先裁掉一截（text-overflow: ellipsis 的不算）
//   off    字有一截在窗口外面（在能滚的那一层里、滚过去看得见的不算）
//   under  字被一块不透明的小东西盖住（不是它的祖先；那一层里有一大块不透明的——一张纸、一页——是有意的浮层，不算）
// 规矩：看不见的（display none、visibility hidden、透明度 < 0.05、clip-path: inset(50%) 的读屏专用字、收起的 <details> 里的、整块在窗口外或被祖先裁没了）都不查；aria-hidden 的照查（看得见）。
export function scanLayout(opts = {}) {
  const ignore = opts.ignore ?? [];
  const vw = innerWidth;
  const vh = innerHeight;
  const out = [];
  const csCache = new Map();
  const cs = (e) => {
    let s = csCache.get(e);
    if (!s) csCache.set(e, (s = getComputedStyle(e)));
    return s;
  };
  const ignored = (e) => ignore.some((sel) => e.closest(sel));
  const visCache = new Map();
  /** 看得见：自己和祖先都没藏、累计透明度 ≥ 0.05。 */
  const visible = (e) => {
    if (visCache.has(e)) return visCache.get(e);
    let ok = true;
    const s = cs(e);
    if (s.display === "none" || s.visibility === "hidden" || s.visibility === "collapse") ok = false;
    else if (+s.opacity < 0.05) ok = false;
    // 只给读屏的（1px 方块 + clip-path: inset(50%) 那一套）
    else if (/^inset\(50%/.test(s.clipPath)) ok = false;
    // 收起的 <details> 里的内容（summary 除外）：高度收成 0 裁掉了，量得到位置但看不见
    else if (e.parentElement?.tagName === "DETAILS" && !e.parentElement.open && e.tagName !== "SUMMARY") ok = false;
    else if (e.parentElement) ok = visible(e.parentElement);
    visCache.set(e, ok);
    return ok;
  };
  const scrolls = (s) => /auto|scroll/.test(s.overflowX) || /auto|scroll/.test(s.overflowY);
  const clips = (s) => s.overflowX !== "visible" || s.overflowY !== "visible";
  const inter = (a, b) => {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    const r = Math.min(a.x + a.w, b.x + b.w);
    const btm = Math.min(a.y + a.h, b.y + b.h);
    return r > x && btm > y ? { x, y, w: r - x, h: btm - y } : null;
  };
  const R = (r) => ({ x: r.left, y: r.top, w: r.width, h: r.height });
  const clipCache = new Map();
  /** 祖先裁出来的那个框（overflow 不是 visible 的祖先的 padding 框 ∩ 窗口）；hard：被不能滚的祖先裁的那一部分另记。 */
  const BIG = { x: -1e6, y: -1e6, w: 2e6, h: 2e6 };
  const clipOf = (e) => {
    if (clipCache.has(e)) return clipCache.get(e);
    let c = { x: 0, y: 0, w: vw, h: vh };
    let hard = BIG;
    let soft = BIG;
    const p = e.parentElement;
    if (p) {
      ({ c, hard, soft } = clipOf(p));
      const s = cs(p);
      if (clips(s) && s.display !== "contents") {
        const b = p.getBoundingClientRect();
        // <html>、<body> 的 clientWidth 是真窗口的宽；固定画面（web/stage.js 在 <html> 上设 zoom、框换回缩放前的坐标）时和框不是一套，用框
        const root = p === document.documentElement || p === document.body;
        const box = { x: b.left + p.clientLeft, y: b.top + p.clientTop, w: (!root && p.clientWidth) || b.width, h: (!root && p.clientHeight) || b.height };
        c = c && inter(c, box);
        if (scrolls(s)) soft = soft && inter(soft, box);
        else hard = hard && inter(hard, box);
      }
      // position: fixed 的跳出祖先的裁切（只剩窗口）
      if (cs(e).position === "fixed") {
        c = { x: 0, y: 0, w: vw, h: vh };
        hard = BIG;
        soft = BIG;
      }
    }
    const r = { c, hard, soft };
    clipCache.set(e, r);
    return r;
  };
  const name = (e) => {
    let s = e.tagName.toLowerCase();
    if (e.id) s += `#${e.id}`;
    else if (typeof e.className === "string" && e.className.trim()) s += "." + e.className.trim().split(/\s+/).slice(0, 2).join(".");
    const host = e.id ? null : e.closest("[id]");
    if (host && host !== e) s = `${host.tagName.toLowerCase()}#${host.id} ${s}`;
    const t = (e.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 16);
    return t ? `${s}「${t}」` : s;
  };
  const solid = (s) => {
    if (s.backgroundImage && s.backgroundImage !== "none") return true;
    if (s.backdropFilter && s.backdropFilter !== "none") return true;
    const m = s.backgroundColor.match(/[\d.]+/g);
    if (!m) return false;
    const a = m.length > 3 ? +m[3] : 1;
    return a >= 0.6;
  };
  // 纸常常是 ::before 画的（「本局」那张笺），也算
  const opaque = (e) => {
    if (solid(cs(e))) return true;
    for (const pe of ["::before", "::after"]) {
      const s = getComputedStyle(e, pe);
      if (s.content === "none" || s.position !== "absolute") continue;
      if (solid(s)) return true;
    }
    return false;
  };
  const framed = (e) => {
    const s = cs(e);
    const bw = ["Top", "Right", "Bottom", "Left"].some((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== "none" && !/rgba?\([^)]*,\s*0\)$/.test(s[`border${k}Color`]));
    return bw || opaque(e);
  };
  /** 「出框」查到哪一层：子孙里在流里的（自己不是 absolute / fixed），中间没有裁切的祖先；只报最外面那一个。 */
  const spills = (p, pb) => {
    const found = [];
    const walk = (e) => {
      for (const ch of e.children) {
        if (!visible(ch) || ignored(ch)) continue;
        const s = cs(ch);
        if (s.position === "fixed") continue;
        // absolute 的装饰（角标、影子）不算；但 absolute 铺满的页（inset: 0 的 #p-game）里面的照查
        const abs = s.position === "absolute";
        const cb = R(ch.getBoundingClientRect());
        const over = Math.max(pb.x - cb.x, cb.x + cb.w - (pb.x + pb.w), pb.y - cb.y, cb.y + cb.h - (pb.y + pb.h));
        // 铺满它的定位祖先（inset: 0 那样）的当在流里
        const op = abs ? ch.offsetParent : null;
        const ob = op ? R(op.getBoundingClientRect()) : null;
        const fills = !!ob && Math.abs(cb.w - ob.w) < ob.w * 0.15 && Math.abs(cb.h - ob.h) < ob.h * 0.15;
        if (abs && !fills) continue;
        if (!abs && cb.w >= 1 && cb.h >= 1 && over > 2) {
          found.push({ ch, over, cb });
          continue;
        }
        if (clips(s)) continue;
        walk(ch);
      }
    };
    walk(p);
    return found;
  };

  // ── 字：每个文字节点的每一行
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.data.trim()) continue;
    const owner = n.parentElement;
    if (!owner || !visible(owner) || ignored(owner)) continue;
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(owner.tagName)) continue;
    const col = cs(owner).color.match(/[\d.]+/g);
    if (col && col.length > 3 && +col[3] < 0.05) continue;
    range.selectNodeContents(n);
    const { c, hard, soft } = clipOf(owner);
    const os = cs(owner);
    const ownBox = clips(os) && !scrolls(os) ? R(owner.getBoundingClientRect()) : null;
    // 有意截的（省略号、几行截断）不算
    let ell = false;
    for (let a = owner, k = 0; a && k < 3; a = a.parentElement, k++) if (cs(a).textOverflow === "ellipsis" || (cs(a).webkitLineClamp ?? "none") !== "none") ell = true;
    const area = (x) => (x ? x.w * x.h : 0);
    for (const rr of range.getClientRects()) {
      const r = R(rr);
      if (r.w < 2 || r.h < 2) continue;
      const seen = c && inter(r, c);
      if (!seen) continue;
      // 自己裁自己的（一行截断加省略号）：拿来比字压字的只算露出来的那一截
      const shown = ownBox ? inter(seen, ownBox) : seen;
      if (shown) texts.push({ owner, r: shown, full: r });
      if (ell || area(seen) >= area(r) * 0.9) continue;
      // 看得见一截：是能滚的那一层截的（滚过去就看得见）不算；是不能滚的祖先或窗口截的才算
      if (area(soft && inter(r, soft)) < area(r) * 0.9) continue;
      const byHard = area(hard && inter(r, hard)) < area(r) * 0.9;
      out.push({ kind: byHard ? "cut" : "off", a: name(owner), box: [r.x, r.y, r.w, r.h] });
    }
  }

  // ── 字压字：叠的地方最上面的东西里，有没有不透明的、又不是下面那段字的祖先的（有就是有意盖住的浮层）
  const above = (x, y, low) => {
    for (const e of document.elementsFromPoint(x, y)) {
      if (e === low || e.contains(low)) return false;
      if (opaque(e) && visible(e)) return true;
    }
    return false;
  };
  const seenPair = new Set();
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const A = texts[i];
      const B = texts[j];
      if (A.owner === B.owner) continue;
      const k = inter(A.r, B.r);
      if (!k || k.w < 3 || k.h < Math.min(A.r.h, B.r.h) * 0.3) continue;
      const cx = k.x + k.w / 2;
      const cy = k.y + k.h / 2;
      // 谁在下面：elementsFromPoint 里先碰到谁的（或它的祖先）谁在上面
      const stack = document.elementsFromPoint(cx, cy);
      const ia = stack.findIndex((e) => e === A.owner || e.contains(A.owner));
      const ib = stack.findIndex((e) => e === B.owner || e.contains(B.owner));
      const low = ia < 0 && ib < 0 ? null : ia < 0 ? A.owner : ib < 0 ? B.owner : ia < ib ? B.owner : A.owner;
      if (low && above(cx, cy, low)) continue;
      const key = `${name(A.owner)}|${name(B.owner)}`;
      if (seenPair.has(key)) continue;
      seenPair.add(key);
      out.push({ kind: "text", a: name(A.owner), b: name(B.owner), box: [k.x, k.y, k.w, k.h] });
    }

  // ── 字被一块小的、不透明的东西盖住（整张纸、整页盖住桌上的字是有意的，不算）
  const seenUnder = new Set();
  for (const T of texts) {
    const x = T.r.x + T.r.w / 2;
    const y = T.r.y + T.r.h / 2;
    for (const e of document.elementsFromPoint(x, y)) {
      if (e === T.owner || e.contains(T.owner)) break;
      if (T.owner.contains(e) || ignored(e) || !visible(e) || !solid(cs(e))) continue;
      // 盖住它的那一层（往上找到和这段字共同的祖先为止）里有一大块不透明的（一张纸、一页）：有意的浮层
      let big = false;
      for (let a = e; a && !a.contains(T.owner); a = a.parentElement) {
        const b = a.getBoundingClientRect();
        if (opaque(a) && b.width * b.height > 40000) big = true;
      }
      if (big) break;
      const key = `${name(T.owner)}|${name(e)}`;
      if (!seenUnder.has(key)) {
        seenUnder.add(key);
        out.push({ kind: "under", a: name(T.owner), b: name(e), box: [T.r.x, T.r.y, T.r.w, T.r.h] });
      }
      break;
    }
  }

  // ── 子元素出了带框的父元素
  for (const p of document.body.querySelectorAll("*")) {
    if (!visible(p) || ignored(p) || !framed(p)) continue;
    const s = cs(p);
    if (clips(s) || s.display === "contents" || s.display === "inline") continue;
    const pb = R(p.getBoundingClientRect());
    if (pb.w < 2 || pb.h < 2) continue;
    const { c } = clipOf(p);
    if (!c || !inter(pb, c)) continue;
    for (const { ch, over, cb } of spills(p, pb)) out.push({ kind: "spill", a: name(ch), b: name(p), over: Math.round(over), box: [cb.x, cb.y, cb.w, cb.h] });
  }
  for (const f of out) f.box = f.box.map((v) => Math.round(v));
  return out;
}
