// 第 31 条「整窗一张棋桌」的静帧叠层（shoot-a2-bar.mjs --only ta,tb,menu,taopen,tbopen 用；不是产品代码）。
// 收起侧边栏，整个窗口都是棋盘画面（沉浸感），设置菜单按 Esc 才显示；侧边栏融入桌游画面。
// 共用：上沿、侧边栏都不要，整个窗口就是桌面（光照层盖满）；左上角一枚小朱印「枰」= 菜单（Esc 也开），右上角一个淡墨 ×；
//   纸签（这一局的按钮）、棋罐 / 棋盒照之前那一版（产品代码）。
// 甲 ta「桌上的物件」：她的话是桌边一张笺（书法短句头、神色一个字、提议），棋录是一叠棋谱、复盘是一卷、棋缘是一轴，点了展开。
// 乙 tb「一轴竖幅」：桌子右边挂着（立着）一轴竖幅，她的话竖着写在上面；点开往左展开成一幅长卷，侧边栏原来的东西都在卷上。
// menu：按 Esc（或点「枰」）出来的册页菜单；taopen / tbopen：甲点开她的笺、乙展开竖幅。
// 在页面里跑；截图脚本抖一下窗口让棋盘按整窗重排，再叫 window.__a2again() 摆物件。
export function table(sceneName, plan) {
  const $ = (id) => document.getElementById(id);
  const dark = document.documentElement.dataset.theme === "dark";
  const card = document.querySelector(".card");
  const st = document.createElement("style");
  const paper = dark ? "linear-gradient(180deg,#3b332b,#30291f)" : "linear-gradient(180deg,#fbf7ec,#f1e7d2)";
  const ink = dark ? "#e8dcc6" : "#231c16";
  const muted = dark ? "rgba(232,220,198,0.62)" : "rgba(35,28,22,0.6)";
  const ver = "#b8371f";
  st.textContent = `
  #bar,.nline,#oneline{display:none!important}
  .card{grid-template-columns:minmax(0,1fr)!important}
  #side{display:none!important}
  #side.a2shown{display:flex!important}
  .main{padding:0!important}
  .card[data-layout="narrow"] #stage{margin-top:${plan === "menu" ? 58 : 58}px}
  .a2o{position:fixed;z-index:40;font-family:var(--font-song);color:${ink}}
  .a2paper{background:${paper};box-shadow:inset 0 1px 0 rgb(255 255 255 / ${dark ? 0.05 : 0.6}),3px 7px 14px rgb(20 12 4 / ${dark ? 0.6 : 0.35});border-radius:2px}
  .a2seal{display:grid;place-items:center;width:34px;height:34px;border-radius:4px;background:${ver};color:#fbeee4;font:400 21px/1 "A2 Brush";rotate:-4deg;box-shadow:1px 3px 6px rgb(0 0 0 / .35)}
  .a2x{display:grid;place-items:center;width:34px;height:34px;font:300 24px/1 var(--font-song);color:${dark ? "rgba(240,228,210,.7)" : "rgba(35,28,22,.55)"}}
  .a2brush{font-family:"A2 Brush"}
  .a2btnp{display:inline-grid;place-items:center;min-height:32px;padding:0 .9rem;border:1px solid ${ver};color:${ver};border-radius:2px;font:400 1.2rem/1 var(--font-song);letter-spacing:.1em;background:transparent}
  .a2btnq{display:inline-grid;place-items:center;min-height:32px;padding:0 .9rem;border:1px solid ${muted};color:${ink};border-radius:2px;font:400 1.2rem/1 var(--font-song);letter-spacing:.1em}
  .a2lbl{position:absolute;background:${dark ? "#e9dfcb" : "#fffaf0"};color:#2a221a;font:400 13px/1.1 var(--font-song);letter-spacing:.2em;writing-mode:vertical-rl;padding:6px 3px;box-shadow:0 1px 2px rgb(0 0 0 / .25)}
  .a2dim{position:fixed;inset:0;z-index:38;background:rgb(10 6 2 / ${dark ? 0.45 : 0.3})}
  `;
  document.head.append(st);
  const add = (cls, html, css = "") => {
    const d = document.createElement("div");
    d.className = `a2o ${cls}`;
    d.innerHTML = html;
    d.style.cssText += css;
    document.body.append(d);
    return d;
  };
  // 角落：左上「枰」= 菜单（Esc），右上 ×
  const seal = add("", `<div class="a2seal" title="菜单（Esc）">枰</div>`, "left:10px;top:10px");
  seal.dataset.a2act = "";
  add("", `<div class="a2x" aria-label="关掉">×</div>`, "right:8px;top:8px");

  const narrowNow = () => card.dataset.layout === "narrow";
  const say = "这一手有点意思。";
  const items = [];
  const place = () => {
    for (const e of items.splice(0)) e.remove();
    const B = $("stage").getBoundingClientRect();
    const W = innerWidth;
    const H = innerHeight;
    const narrow = narrowNow();
    const L = B.left;
    const R = W - B.right;
    const push = (e) => (items.push(e), e);
    // —— 她的话：甲是一张笺，乙是一轴竖幅；窄窗口都是棋盘上面一张横笺 ——
    if (narrow) {
      const w = W - 100;
      push(
        add(
          "a2paper",
          `<div style="display:flex;align-items:center;gap:8px;padding:6px 10px"><span class="a2brush" style="font-size:22px;color:${muted}">急</span><span class="a2brush" style="font-size:17px">${say}</span><span style="margin-left:auto;font-size:11px;color:${ver}">换一档？</span></div>`,
          `left:${(W - w) / 2}px;top:9px;width:${w}px;rotate:-0.6deg`,
        ),
      );
    } else if (plan === "ta" || plan === "taopen" || plan === "menu") {
      const w = Math.min(L - 30, 210);
      const fs = w < 150 ? 17 : 21;
      push(
        add(
          "a2paper",
          `<div style="padding:12px 12px 10px">
            <div style="display:flex;align-items:flex-end;gap:8px;margin-bottom:6px"><span class="a2brush" style="font-size:${w < 150 ? 34 : 46}px;line-height:.9;color:${muted}">急</span><span style="font-size:11px;color:${muted};letter-spacing:.1em">她有点急了</span></div>
            <div class="a2brush" style="font-size:${fs}px;line-height:1.35">${say}</div>
            <div style="margin-top:8px;font-size:12px;line-height:1.5;color:${ver}">她提议：下一局换「全力以赴」</div>
            <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap"><span class="a2btnp">换</span><span class="a2btnq">不换</span></div>
            <div style="margin-top:9px;font-size:11px;color:${muted};letter-spacing:.06em">点笺和她说话</div>
          </div>`,
          `left:${(L - w) / 2 + 4}px;top:${B.top + 14}px;width:${w}px;rotate:-1.6deg`,
        ),
      );
      // 右边：一叠棋谱（棋录）、一卷（复盘）、一轴（棋缘）
      const rw = Math.min(R - 36, 120);
      const x = B.right + (R - rw) / 2 - 6;
      const book = push(add("", "", `left:${x}px;top:${B.top + 16}px;width:${rw}px;height:${rw * 1.25}px;rotate:3deg`));
      for (let i = 2; i >= 0; i--) {
        const b = document.createElement("div");
        b.style.cssText = `position:absolute;left:${i * 4}px;top:${i * 5}px;width:${rw - 8}px;height:${rw * 1.18}px;border-radius:2px;background:${i ? (dark ? "#2c3a4a" : "#3d4f63") : dark ? "#33445a" : "#465a70"};box-shadow:2px 4px 8px rgb(0 0 0 / .4);border-left:4px solid rgb(0 0 0 / .25)`;
        book.append(b);
      }
      const lb = document.createElement("div");
      lb.className = "a2lbl";
      lb.textContent = "棋录";
      lb.style.cssText += `right:${rw * 0.24}px;top:${rw * 0.14}px`;
      book.append(lb);
      const scroll = (label, top, tie, w) => {
        const s = push(add("", "", `left:${x - 4}px;top:${top}px;width:${w}px;height:${Math.round(w * 0.2)}px;rotate:-6deg`));
        s.innerHTML = `<div style="position:absolute;inset:0;border-radius:${w * 0.1}px;background:linear-gradient(180deg,#f6efde,#d9c9a6 55%,#b9a47a);box-shadow:2px 5px 9px rgb(0 0 0 / .38)"></div>
          <div style="position:absolute;left:-6px;top:15%;bottom:15%;width:8px;border-radius:3px;background:#5a3a22"></div><div style="position:absolute;right:-6px;top:15%;bottom:15%;width:8px;border-radius:3px;background:#5a3a22"></div>
          <div style="position:absolute;left:${w * 0.58}px;top:-2px;bottom:-2px;width:5px;background:${tie}"></div>
          <div style="position:absolute;left:${w * 0.16}px;top:50%;translate:0 -50%;font:400 12px/1 var(--font-song);letter-spacing:.3em;color:#3a2c1c">${label}</div>`;
        return s;
      };
      scroll("复盘", B.top + 16 + rw * 1.4, "#4a6a8a", rw + 6);
      scroll("棋缘", B.top + 16 + rw * 1.4 + rw * 0.42, ver, rw + 6);
    } else {
      // 乙：右边一轴竖幅
      const w = Math.min(R - 34, 108);
      const top = Math.max(B.top + 18, 54);
      const sl = $("slips").getBoundingClientRect();
      const h = Math.min(B.height * 0.62, 400, sl.top - top - 26);
      const x = B.right + (R - w) / 2;
      const fs = w < 90 ? 20 : 25;
      push(
        add(
          "",
          `<div style="position:absolute;left:-7px;right:-7px;top:-8px;height:10px;border-radius:5px;background:linear-gradient(180deg,#6b4628,#3e2514);box-shadow:0 2px 3px rgb(0 0 0 / .4)"></div>
           <div class="a2paper" style="position:absolute;inset:0;padding:14px 8px"></div>
           <div style="position:absolute;left:-7px;right:-7px;bottom:-8px;height:10px;border-radius:5px;background:linear-gradient(180deg,#6b4628,#3e2514);box-shadow:0 2px 3px rgb(0 0 0 / .4)"></div>
           <div style="position:absolute;right:${w / 2 - fs / 2 - 2}px;top:18px;writing-mode:vertical-rl;font:400 ${fs}px/1.15 'A2 Brush';letter-spacing:.06em">${say}</div>
           <div style="position:absolute;left:8px;top:16px;width:20px;height:20px;border:1.4px solid ${ver};color:${ver};display:grid;place-items:center;font:400 14px/1 'A2 Brush';rotate:-4deg">急</div>
           <div style="position:absolute;left:8px;bottom:14px;writing-mode:vertical-rl;font:400 11px/1.4 var(--font-song);color:${ver};letter-spacing:.1em">换一档？</div>`,
          `left:${x}px;top:${top}px;width:${w}px;height:${h}px`,
        ),
      );
    }
    // —— 展开的样子：侧边栏原来那一页（对话）搬到纸上 ——
    if (plan === "taopen" || plan === "tbopen") {
      const side = $("side");
      side.classList.add("a2shown");
      const host = document.createElement("div");
      host.className = "a2o a2paper";
      const w = narrow ? W - 24 : Math.min(400, W * 0.42);
      const h = narrow ? H - 90 : H - 70;
      const left = narrow ? 12 : plan === "taopen" ? 18 : W - w - 18;
      host.style.cssText += `left:${left}px;top:${narrow ? 60 : 44}px;width:${w}px;height:${h}px;overflow:hidden;rotate:${plan === "taopen" ? -0.8 : 0}deg`;
      if (plan === "tbopen") {
        host.insertAdjacentHTML("beforeend", `<div style="position:absolute;left:-2px;top:-6px;bottom:-6px;width:12px;border-radius:6px;background:linear-gradient(90deg,#6b4628,#3e2514);z-index:2"></div>`);
      }
      side.style.cssText = "display:flex!important;position:absolute;inset:0;background:none;padding:14px 18px 12px 24px";
      side.querySelector(".shead")?.style.setProperty("display", "none");
      host.append(side);
      // 窄窗口的抽屉样式去掉
      side.style.transform = "none";
      document.body.append(host);
      items.push(host);
      // 收回去：右上角一个小字
      host.insertAdjacentHTML("beforeend", `<div style="position:absolute;right:12px;top:10px;font:400 12px/1 var(--font-song);color:${muted};letter-spacing:.1em;z-index:3">收起 ×</div>`);
    }
    // —— Esc 菜单：一本册页 ——
    if (plan === "menu") {
      items.push(add("a2dim", ""));
      const w = narrow ? W - 40 : 330;
      const row = (t, sub = "", on = false) =>
        `<div style="position:relative;display:flex;align-items:baseline;gap:10px;padding:9px 6px;font:400 ${narrow ? 17 : 19}px/1.2 var(--font-song);letter-spacing:.18em">${on ? `<span style="position:absolute;left:-14px;right:30%;bottom:4px;height:8px;background:${ver};opacity:.18;border-radius:4px;rotate:-1deg"></span>` : ""}<span>${t}</span><span style="font-size:12px;letter-spacing:.06em;color:${muted}">${sub}</span></div>`;
      const m = add(
        "a2paper",
        `<div style="padding:${narrow ? 22 : 30}px ${narrow ? 26 : 34}px ${narrow ? 18 : 24}px">
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:${narrow ? 10 : 16}px"><span class="a2brush" style="font-size:${narrow ? 38 : 46}px;line-height:1">棋枰</span><span class="a2seal" style="width:28px;height:28px;font-size:17px">枰</span></div>
          ${row("接着下", "Esc", true)}${row("新局", "对弈 · 认真")}${row("复盘这一局")}${row("棋录", "以前的 46 局")}${row("棋缘", "老对手")}${row("设置", "看 · 听 · 按键")}
          <div style="height:1px;margin:10px 0 6px;background:linear-gradient(90deg,transparent,${muted},transparent)"></div>
          ${row("收起小窗", "")}
          <div style="margin-top:10px;font-size:11px;color:${muted};letter-spacing:.08em">Esc 回到棋桌 · 上下键挑 · 回车</div>
        </div>`,
        `left:${(W - w) / 2}px;top:${narrow ? 70 : Math.max(20, (H - 470) / 2)}px;width:${w}px;z-index:41;rotate:-0.4deg`,
      );
      items.push(m);
    }
  };
  window.__a2again = place;
}
