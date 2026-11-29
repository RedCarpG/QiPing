// 第 31 条「画面」方向的叠层（shoot-a2-bar.mjs --only scene 用；不是产品代码）。
// 把棋局的画面扩大，和当前局相关的按键放在画面里；围棋旁边放棋盒丰富画面。
// 上沿照一（只留棋签、状态）；棋盘下面那一行不要了，棋盘跟着变大；新局、悔棋、认输写成竖着的纸签，立在棋盘右边的桌面上
// （窄窗口：棋盘下面的桌面上横着一排）；围棋、五子棋桌上一黑一白两只棋罐，半露在棋盘左边（窄窗口：下面两角），压在桌面上、棋盘底下。
// 在页面里跑：要 a2-bar-draw.mjs 的 common 一起送进去（shoot-a2-bar.mjs 管）。
export function scene(sceneName) {
  const $ = (id) => document.getElementById(id);
  common(sceneName, "one");
  const narrow = document.querySelector(".card")?.dataset.layout === "narrow";
  const dark = document.documentElement.dataset.theme === "dark";
  $("keyrow").style.cssText += ";display:none!important";
  const st = document.createElement("style");
  st.textContent = `
  #wrap{overflow:visible!important}
  #bar.a2bar{position:relative;z-index:60}
  .a2slips{position:fixed;z-index:60;display:flex;gap:.8rem}
  .a2slip{font:400 1.3rem/1 var(--font-song)!important;letter-spacing:.32em!important;color:var(--text)!important;opacity:1!important;
    padding:.9rem .5rem .6rem!important;border:none!important;border-radius:2px!important;
    background:${dark ? "linear-gradient(180deg,#3d342b,#2f2721)" : "linear-gradient(180deg,#fbf6ea,#efe4cf)"}!important;
    box-shadow:0 1px 0 rgb(255 255 255 / ${dark ? 0.06 : 0.6}) inset, 2px 5px 8px rgb(30 18 8 / ${dark ? 0.6 : 0.34});
    position:relative;min-width:34px;display:inline-flex;align-items:center;justify-content:center}
  .a2slip::after{display:none!important}
  .a2v .a2slip{writing-mode:vertical-rl;text-orientation:upright}
  .a2slip.a2red{color:#fff4ea!important;background:linear-gradient(180deg,#b8432a,#9a311f)!important}
  .a2slip .a2cnt{display:inline-grid;place-items:center;width:1.5rem;height:1.5rem;margin-top:.4rem;border-radius:50%;font-size:1rem;letter-spacing:0;border:1px solid currentColor;opacity:.6;writing-mode:horizontal-tb}
  .a2h .a2slip{letter-spacing:.14em!important;padding:.65rem 1.05rem!important}
  .a2h .a2slip .a2cnt{margin:0 0 0 .3rem}
  `;
  document.head.append(st);
  const box = document.createElement("div");
  box.className = `a2slips ${narrow ? "a2h" : "a2v"}`;
  box.dataset.a2act = "";
  document.body.append(box);
  const slip = (html, cls = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `a2slip ${cls}`;
    b.innerHTML = html;
    return b;
  };
  const items = sceneName === "review" ? [slip("上一手"), slip("下一手"), slip("再来一盘", "a2red")] : [slip("新局", "a2red"), slip(`悔棋<span class="a2cnt">3</span>`), slip("认输")];
  box.append(...items);
  // 每张签微微歪一点，像随手立着的
  items.forEach((b, i) => (b.style.rotate = `${[-1.5, 1, -0.6][i]}deg`));
  const hideActs = () => {
    for (const id of ["act1", "act2", "act3", "swap"]) $(id) && ($(id).style.display = "none");
    document.querySelectorAll("#keyrow .a2btn").forEach((b) => (b.style.display = "none"));
  };
  hideActs();

  const place = () => {
    const B = $("board").getBoundingClientRect();
    const W = $("wrap").getBoundingClientRect();
    if (narrow) {
      box.style.left = `${W.left + W.width / 2 - box.offsetWidth / 2}px`;
      box.style.top = `${B.bottom + (W.bottom - B.bottom) / 2 - box.offsetHeight / 2 + 2}px`;
    } else {
      box.style.flexDirection = "column";
      const x = B.right + (W.right - B.right) / 2 - box.offsetWidth / 2;
      box.style.left = `${Math.min(x, W.right - box.offsetWidth + 4)}px`;
      box.style.top = `${B.bottom - box.offsetHeight - 4}px`;
    }
    if (!["play", "go", "review"].includes(sceneName) || document.querySelector(".a2bowl")) return;
    const S = $("stage").getBoundingClientRect();
    const bowl = (white, cx, cy, r) => {
      const pad = 30;
      const cv = document.createElement("canvas");
      cv.className = "a2bowl";
      const size = (r + pad) * 2;
      cv.width = size * 2;
      cv.height = size * 2;
      cv.style.cssText = `position:absolute;left:${cx - S.left - size / 2}px;top:${cy - S.top - size / 2}px;width:${size}px;height:${size}px;pointer-events:none`;
      const g = cv.getContext("2d");
      g.scale(2, 2);
      const c = size / 2;
      let seed = white ? 7 : 3;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      // 影子（光从左上来）
      g.save();
      g.filter = "blur(9px)";
      g.fillStyle = "rgba(25,14,6,0.45)";
      g.beginPath();
      g.ellipse(c + r * 0.16, c + r * 0.2, r, r * 0.98, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
      // 罐身：枣木
      const wood = g.createRadialGradient(c - r * 0.35, c - r * 0.4, r * 0.1, c, c, r);
      wood.addColorStop(0, "#b07a4a");
      wood.addColorStop(0.6, "#8a5530");
      wood.addColorStop(1, "#4d2c14");
      g.fillStyle = wood;
      g.beginPath();
      g.arc(c, c, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(40,20,6,0.18)";
      for (let k = 0; k < 6; k++) {
        g.lineWidth = 0.8 + rnd();
        g.beginPath();
        g.ellipse(c + (rnd() - 0.5) * 3, c + (rnd() - 0.5) * 3, r * (0.8 + k * 0.035), r * (0.78 + k * 0.035), rnd(), 0, Math.PI * 2);
        g.stroke();
      }
      // 罐口：装满子
      const ri = r * 0.74;
      g.fillStyle = "#24160c";
      g.beginPath();
      g.arc(c, c, ri, 0, Math.PI * 2);
      g.fill();
      g.save();
      g.beginPath();
      g.arc(c, c, ri - 1, 0, Math.PI * 2);
      g.clip();
      const sr = r * 0.17;
      const pts = [];
      for (let k = 0; k < 600 && pts.length < 40; k++) {
        const a = rnd() * Math.PI * 2;
        const d = Math.sqrt(rnd()) * (ri - sr * 0.2);
        const x = c + Math.cos(a) * d;
        const y = c + Math.sin(a) * d;
        if (pts.every(([px, py]) => Math.hypot(px - x, py - y) > sr * 1.5)) pts.push([x, y]);
      }
      pts.sort((p, q) => p[1] - q[1]);
      for (const [x, y] of pts) {
        const sg = g.createRadialGradient(x - sr * 0.35, y - sr * 0.4, sr * 0.1, x, y, sr);
        if (white) {
          sg.addColorStop(0, "#ffffff");
          sg.addColorStop(0.7, "#e4ded2");
          sg.addColorStop(1, "#b9b0a0");
        } else {
          sg.addColorStop(0, "#6a645e");
          sg.addColorStop(0.35, "#1c1916");
          sg.addColorStop(1, "#0b0a09");
        }
        g.fillStyle = "rgba(0,0,0,0.45)";
        g.beginPath();
        g.ellipse(x + sr * 0.15, y + sr * 0.2, sr, sr * 0.9, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = sg;
        g.beginPath();
        g.ellipse(x, y, sr, sr * 0.92, 0, 0, Math.PI * 2);
        g.fill();
      }
      const lip = g.createRadialGradient(c, c, ri * 0.7, c, c, ri);
      lip.addColorStop(0, "rgba(0,0,0,0)");
      lip.addColorStop(1, "rgba(0,0,0,0.5)");
      g.fillStyle = lip;
      g.fillRect(0, 0, size, size);
      g.restore();
      g.strokeStyle = "rgba(255,225,185,0.35)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(c, c, ri + 1, Math.PI * 0.9, Math.PI * 1.7);
      g.stroke();
      $("board").before(cv);
    };
    if (narrow) {
      const y = B.bottom + (W.bottom - B.bottom) / 2 + 2;
      bowl(false, W.left - 10, y, 42);
      bowl(true, W.right + 10, y, 42);
    } else {
      // 棋盘（连木框）几乎占满这一栏，左边只剩一窄条桌面：棋罐从窗口左边半露进来，右沿让开盘框
      const r = 62;
      const x = Math.min(B.left - r - 4, W.left + r * 0.1);
      bowl(false, x, B.bottom - r * 1.3, r);
      bowl(true, x + 6, B.bottom - r * 3.6, r);
    }
  };
  const prev = window.__a2again;
  window.__a2again = () => {
    prev?.();
    hideActs();
    place();
  };
}
