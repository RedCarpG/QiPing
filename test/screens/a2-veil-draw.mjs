// 第 31 条「整窗一张棋桌」乙′ 的静帧叠层（shoot-a2-bar.mjs --only tc,tcmenu,tcnew,tclog,tcbond,tcset,tctalk；不是产品代码）。
// 乙案：纸签、册页、竖幅、横笺都不好看；要看菜单点进去的样子、菜单里缺的东西。
// 乙′：不用纸。字直接写在桌上（墨字，四周一圈桌色的晕，压在木纹上也读得清）：
//   - 她的话：宽窗口在棋盘右边竖着一行书法（神色一枚小朱印），提议跟在下面；窄窗口在棋盘上面横着一行，像字幕。点她的话：她最近几句像字幕一样浮出来，底下一行「和她说…」。
//   - 这一局的按钮：只有字（悔棋 · 认输 · 新局），没有底；新局朱色。
//   - 左上一枚小朱印「枰」= 菜单（Esc 也开），右上一个 ×。
//   - Esc 菜单：整窗一层墨色（深色）/ 宣纸色（浅色）的蒙层，桌子在底下糊开；左边大字「棋枰」、一列菜单，选中那一项底下一笔朱墨；
//     菜单：接着下 · 新局 · 换棋（五 围 象）· 玩法（对弈 指点 启蒙 残局 游历）· 和她说话 · 复盘这一局 · 棋录 · 棋缘 · 设置 · 收起小窗。
//   - 点进去（新局、棋录、棋缘、设置）：同一层蒙层，左边菜单还在（选中那一项朱墨），右边是那一页（现在侧边栏、新局笺里的东西原样搬过来，只是没有纸）。
export function veil(sceneName, plan) {
  const $ = (id) => document.getElementById(id);
  const dark = document.documentElement.dataset.theme === "dark";
  const card = document.querySelector(".card");
  const ink = dark ? "#efe4cf" : "#1f1812";
  const muted = dark ? "rgba(239,228,207,0.6)" : "rgba(31,24,18,0.58)";
  const halo = dark ? "rgba(18,11,6,0.92)" : "rgba(238,226,200,0.95)";
  const ver = dark ? "#e0583c" : "#b8371f";
  const glow = `0 0 3px ${halo},0 0 7px ${halo},0 0 14px ${halo}`;
  const st = document.createElement("style");
  st.textContent = `
  #bar,.nline,#oneline{display:none!important}
  .card{grid-template-columns:minmax(0,1fr)!important}
  #side{display:none!important}
  .main{padding:0!important}
  .card[data-layout="narrow"] #stage{margin-top:52px}
  /* 棋盘往上挪，下面给对话框让出一条（棋盘整体往上移一点，给下面的对话腾出空间；产品里 layout() 按这一条算盘的边长） */
  .card:not([data-layout="narrow"]) #stage{margin-bottom:${innerWidth < 900 ? 44 : 60}px!important}
  .v-box{position:fixed}
  .v-box > svg.v-wash{position:absolute;inset:-10px -16px;width:calc(100% + 32px);height:calc(100% + 20px);z-index:-1;pointer-events:none}
  .v-o{position:fixed;z-index:40;font-family:var(--font-song);color:${ink}}
  .v-t{text-shadow:${glow}}
  .v-seal{display:grid;place-items:center;width:32px;height:32px;border-radius:4px;background:#b8371f;color:#fbeee4;font:400 20px/1 "A2 Brush";rotate:-4deg;box-shadow:1px 2px 5px rgb(0 0 0 / .3);opacity:.92}
  .v-x{display:grid;place-items:center;width:32px;height:32px;font:300 24px/1 var(--font-song);color:${muted};text-shadow:${glow}}
  /* 纸签 → 只有字 */
  #slips > button{background:none!important;box-shadow:none!important;color:${ink}!important;text-shadow:${glow};font-size:1.45rem!important;letter-spacing:.35em!important;rotate:0deg!important;padding:.5rem .4rem!important}
  #slips > button.red,#slips > button.primary{color:${ver}!important}
  #slips[data-dir="v"]{gap:1.6rem!important}
  #slips .cnt{border:none!important;opacity:.65;width:auto!important;height:auto!important;font-size:1.05rem!important;margin:.3rem 0 0!important}
  #slips[data-dir="h"] .cnt{margin:0 0 0 .2rem!important}
  /* 蒙层 */
  .v-veil{position:fixed;inset:0;z-index:45;backdrop-filter:blur(7px) saturate(.75);background:${dark ? "rgb(12 8 5 / 0.68)" : "rgb(240 231 212 / 0.74)"}}
  .v-menu{position:fixed;z-index:46;color:${ink};font-family:var(--font-song)}
  .v-item{position:relative;display:flex;align-items:baseline;gap:.9rem;padding:${innerWidth < 900 && innerWidth >= 600 ? '.26rem' : '.42rem'} 0;letter-spacing:.22em;white-space:nowrap}
  .v-item small{font-size:12px;letter-spacing:.06em;color:${muted}}
  .v-on > span:first-of-type{color:${dark ? "#fff3e6" : "#fffaf2"}}
  .v-sw{position:absolute;left:-18px;top:50%;translate:0 -50%;height:1.9em;z-index:-1}
  .v-kind{display:inline-grid;place-items:center;width:30px;height:30px;margin-right:.35rem;border:1px solid ${muted};border-radius:3px;font:400 15px/1 var(--font-scene);letter-spacing:0}
  .v-k{width:32px!important;height:32px!important;margin:0!important;background:${halo};box-shadow:0 1px 4px rgb(0 0 0 / .2)}
  .v-kind.on{background:${ink};color:${dark ? "#1b130c" : "#f3ead8"};border-color:${ink}}
  .v-page{position:fixed;z-index:46;overflow:hidden}
  .v-page #side{display:flex!important;position:absolute;inset:0;background:none!important;padding:0!important;transform:none!important}
  .v-page #side .side-more{display:none!important}
  .v-page .sheet{position:static!important;width:auto!important;max-height:none!important;background:none!important;box-shadow:none!important;border:none!important;margin:0!important;padding:0!important}
  .v-page .sheet::before,.v-page .sheet::after{display:none!important}
  `;
  document.head.append(st);
  const add = (cls, html, css = "") => {
    const d = document.createElement("div");
    d.className = cls;
    d.innerHTML = html;
    d.style.cssText += css;
    document.body.append(d);
    return d;
  };
  // 左上：「枰」= 菜单（Esc），旁边三枚棋签直接换棋（棋盘左上角也能直接换棋）
  add(
    "v-o",
    `<div style="display:flex;align-items:center;gap:8px"><div class="v-seal" title="菜单（Esc）">枰</div><span style="width:6px"></span><span class="v-kind v-k on">五</span><span class="v-kind v-k">围</span><span class="v-kind v-k">象</span></div>`,
    "left:10px;top:9px",
  );
  add("v-o", `<div class="v-x" aria-label="关掉">×</div>`, "right:8px;top:8px");
  const swash = (w) =>
    `<svg class="v-sw" viewBox="0 0 300 40" preserveAspectRatio="none" style="width:${w}px"><path fill="${ver}" opacity="0.88" d="M2 22 C 20 8, 60 6, 120 9 C 190 12, 250 8, 292 14 C 298 18, 296 26, 288 28 C 240 33, 180 31, 120 33 C 70 35, 30 36, 8 32 C 0 30, -2 26, 2 22 Z"/></svg>`;

  const items = [];
  const say = "这一手有点意思。";
  const place = () => {
    for (const e of items.splice(0)) e.remove();
    const narrow = card.dataset.layout === "narrow";
    const B = $("stage").getBoundingClientRect();
    const W = innerWidth;
    const H = innerHeight;
    const push = (e) => (items.push(e), e);
    // —— 她的话：棋盘下面一个淡淡的对话框，平常只有她刚说的那一句；点了往上展开前几条（——
    const bw = narrow ? W - 24 : Math.min(B.width * 0.86, 620);
    const bx = narrow ? 12 : B.left + (B.width - bw) / 2;
    const fsl = narrow ? 16 : W < 900 ? 16 : 19;
    const boxTop = narrow ? B.bottom + 10 : B.bottom + (H - B.bottom - (W < 900 ? 36 : 44)) / 2;
    const talk = plan === "tctalk";
    // 平常（tc）只有那一抹墨（空的）；她刚说话（tcsay）那一句浮在上面，过几秒淡掉；点开（tctalk）往上长
    // 第五版：宽、中窗口最后一句竖着写在右边（带提议），
    // 下面那一抹墨只放对话记录（平常空着，点了往上展开）；窄窗口右边没地方，最后一句照第四版浮在墨上
    const said = narrow && (plan === "tcsay" || talk);
    if (!narrow) {
      const R = W - B.right;
      const sl = $("slips").getBoundingClientRect();
      const x = Math.max(B.right + R / 2, sl.right + 40);
      const fsv = R < 150 ? 24 : 30;
      const top = Math.max(56, B.top + 24);
      push(
        add(
          "v-o v-t",
          `<div style="display:flex;flex-direction:column;align-items:center;gap:10px">
            <span style="display:grid;place-items:center;width:24px;height:24px;border:1.5px solid ${ver};color:${ver};font:400 16px/1 'A2 Brush';rotate:-4deg;text-shadow:none;background:${halo}">急</span>
            <span style="writing-mode:vertical-rl;font:400 ${fsv}px/1.1 'A2 Brush';letter-spacing:.08em">${say}</span>
            <span style="writing-mode:vertical-rl;font:400 12px/1.3 var(--font-song);letter-spacing:.16em;color:${ver};margin-top:4px">换全力以赴？</span>
            <span style="font:400 13px/1 var(--font-song);letter-spacing:.1em;display:flex;gap:10px"><span style="color:${ver}">换</span><span style="color:${muted}">｜</span><span>不换</span></span>
          </div>`,
          `left:${x - 30}px;width:60px;top:${top}px`,
        ),
      );
    }
    const wash = `<svg class="v-wash" viewBox="0 0 400 60" preserveAspectRatio="none"><defs><filter id="vdry" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.02 0.18" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="9"/><feGaussianBlur stdDeviation="1.2"/></filter></defs><g filter="url(#vdry)" opacity="${talk ? (dark ? 0.5 : 0.3) : dark ? 0.34 : 0.2}"><path fill="${dark ? "#0b0704" : "#2a1d12"}" d="M10 14 C 60 6, 160 9, 250 7 C 320 6, 370 10, 392 18 C 398 28, 396 40, 388 48 C 330 55, 230 52, 150 54 C 90 56, 40 53, 12 47 C 2 40, 2 22, 10 14 Z"/></g></svg>`;
    const older = [
      ["开局还算稳，你这手挂得早了点。", 0.5],
      ["先手在我这儿，我往中间压一压，看你怎么应。", 0.7],
      ...(narrow ? [] : [[say, 0.95]]),
    ];
    const last = !said
      ? `<div style="display:flex;align-items:center;justify-content:${narrow ? "flex-start" : "center"};gap:10px;min-height:${W < 900 && !narrow ? 34 : 40}px;padding:0 14px;color:${muted};font:400 12px/1 var(--font-song);letter-spacing:.2em">▴ 对话记录</div>`
      : `<div style="display:flex;align-items:center;gap:10px;white-space:nowrap;min-height:${W < 900 && !narrow ? 34 : 40}px;padding:0 14px;text-shadow:${glow}">
          <span style="display:grid;place-items:center;width:20px;height:20px;border:1.3px solid ${ver};color:${ver};font:400 13px/1 'A2 Brush';rotate:-4deg">急</span>
          <span style="font:400 ${fsl}px/1.2 'A2 Brush';letter-spacing:.06em">${say}</span>
          <span style="margin-left:auto;font:400 ${narrow ? 12 : 13}px/1 var(--font-song);letter-spacing:.06em;color:${ver}">${narrow ? "换一档？" : "她提议换「全力以赴」"}</span>
          <span style="font:400 13px/1 var(--font-song);color:${ver}">换</span><span style="color:${muted};font-size:12px">｜</span><span style="font:400 13px/1 var(--font-song)">不换</span>
          ${talk ? "" : `<span style="font:400 11px/1 var(--font-song);color:${muted};margin-left:6px">▴</span>`}
        </div>`;
    // 提议不跟着那句话淡掉：她没说话时也留在框的右边（小字）
    const offerOnly = narrow && !said ? `<div style="position:absolute;right:14px;top:50%;translate:0 -50%;display:flex;gap:8px;align-items:center;font:400 12px/1 var(--font-song);color:${ver};letter-spacing:.06em;text-shadow:${glow}">${narrow ? "换一档？" : "她提议换「全力以赴」"}<span>换</span><span style="color:${muted}">｜</span><span style="color:${ink}">不换</span></div>` : "";
    const box = push(
      add(
        "v-o v-box",
        wash +
        offerOnly +
        (talk
          ? `<div style="padding:12px 16px 2px;text-align:left;text-shadow:${glow}">${older.map(([t, a]) => `<div style="opacity:${a};font:400 ${narrow ? 14 : 16}px/1.55 var(--font-song);margin:3px 0">${t}</div>`).join("")}</div>`
          : "") +
          (narrow || !talk ? last : "") +
          (talk
            ? `<div style="margin:2px 14px 0;text-shadow:${glow};display:flex;align-items:center;border-top:1px solid ${muted};padding:9px 2px;font:400 14px/1 var(--font-song);color:${muted}">和她说…<span style="margin-left:auto;font-size:12px">回车 · Esc 收起</span></div>
               <div style="display:flex;gap:16px;padding:0 16px 12px;text-shadow:${glow};font:400 13px/1 var(--font-song);letter-spacing:.08em"><span>这步怎么样</span><span>我是不是要输了</span></div>`
            : ""),
        `left:${bx}px;width:${bw}px;box-sizing:border-box;${talk ? `bottom:${H - boxTop - (W < 900 && !narrow ? 36 : 42)}px` : `top:${boxTop}px`}`,
      ),
    );
    if (narrow) {
      const sl = $("slips");
      sl.style.top = `${boxTop + (W < 900 ? 40 : 44) + 14}px`;
    }
    // —— 菜单和点进去的页 ——
    if (plan === "tc" || plan === "tcsay" || plan === "tctalk") return;
    push(add("v-veil", ""));
    const page = { tcnew: "新局", tclog: "棋录", tcbond: "棋缘", tcset: "设置" }[plan] ?? null;
    const on = page ?? "接着下";
    const fs = narrow ? 16 : W < 900 ? 15 : 20;
    const row = (t, sub = "", extra = "") => `<div class="v-item ${t === on ? "v-on" : ""}" style="font-size:${fs}px">${t === on ? swash(narrow ? 200 : 230) : ""}<span>${t}</span>${extra}<small>${sub}</small></div>`;
    // 换棋、玩法放在最上面，大的签和字（换棋和玩法的选项要明显）
    const tight = narrow || W < 900;
    const ks = tight ? 40 : 50;
    const big = (t, on) => `<span style="position:relative;display:grid;place-items:center;width:${ks}px;height:${ks}px;border:1.5px solid ${on ? ink : muted};border-radius:5px;font:400 ${tight ? 20 : 25}px/1 var(--font-scene);${on ? `background:${ink};color:${dark ? "#1b130c" : "#f3ead8"}` : ""}">${t}${on ? `<span style="position:absolute;right:-4px;top:-4px;width:9px;height:9px;border-radius:50%;background:${ver}"></span>` : ""}</span>`;
    const kinds = `<div style="display:flex;gap:${tight ? 10 : 14}px;margin:6px 0 ${tight ? 10 : 16}px">${big("五", true)}${big("围")}${big("象")}</div>`;
    const chip = (t, on) => `<span style="position:relative;padding:4px 2px;font:400 ${tight ? 16 : 18}px/1.2 var(--font-song);letter-spacing:.12em;${on ? `color:${dark ? "#fff3e6" : "#fffaf2"}` : ""}">${on ? swash(narrow ? 64 : 74).replace('style="width:', 'style="left:-10px;width:') : ""}${t}</span>`;
    const modes = `<div style="display:flex;flex-wrap:wrap;gap:${tight ? "6px 14px" : "8px 22px"};margin:6px 0 4px">${chip("对弈", true)}${chip("指点")}${chip("启蒙")}${chip("残局")}${chip("游历")}</div>`;
    const lab = (t) => `<div style="font-size:12px;letter-spacing:.3em;color:${muted}">${t}</div>`;
    const menuHtml = `
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:${narrow ? 10 : 18}px"><span style="font:400 ${narrow ? 40 : W < 900 ? 38 : 60}px/1 'BG Big','A2 Brush'">棋枰</span><span class="v-seal" style="width:26px;height:26px;font-size:16px">枰</span></div>
      ${lab("换棋")}${kinds}${lab("玩法")}${modes}
      <div style="height:1px;margin:${narrow ? 8 : 14}px 0 ${narrow ? 4 : 8}px;background:linear-gradient(90deg,${muted},transparent)"></div>
      ${row("接着下", "Esc")}${row("新局", "对弈 · 认真")}${row("和她说话", "今天还能说 71 句")}${row("复盘这一局")}${row("棋录", "以前的 46 局")}${row("棋缘", "老对手")}${row("设置", "看 · 听 · 这种棋 · 她 · 按键")}
      <div style="height:1px;margin:${narrow ? 8 : 12}px 0;background:linear-gradient(90deg,${muted},transparent)"></div>
      ${row("收起小窗")}
      <div style="margin-top:${narrow ? 10 : 18}px;font-size:12px;color:${muted};letter-spacing:.08em">Esc 回到棋桌 · ↑ ↓ 挑 · 回车</div>`;
    // 窄窗口点进去的页：菜单收起来，只留「‹ 菜单」和页名
    if (!(narrow && page)) push(add("v-menu", menuHtml, narrow ? `left:28px;right:20px;top:54px` : `left:${Math.max(40, W * 0.07)}px;top:${Math.max(12, (H - (W < 900 ? 500 : 660)) / 2)}px;width:${W < 900 ? 340 : 360}px`));
    if (!page) return;
    const pw = narrow ? W - 36 : Math.min(470, W - (Math.max(40, W * 0.07) + (W < 900 ? 300 : 360)) - 50);
    const px = narrow ? 18 : W - pw - Math.max(30, W * 0.05);
    const top = narrow ? 64 : 40;
    if (narrow) push(add("v-menu", `<div style="display:flex;align-items:baseline;gap:14px"><span style="font-size:14px;color:${muted};letter-spacing:.1em">‹ 菜单</span><span style="font:400 26px/1 'A2 Brush'">${page}</span></div>`, `left:18px;top:14px`));
    const pg = push(add("v-page", "", `left:${px}px;top:${top}px;width:${pw}px;height:${H - top - 24}px`));
    const side = $("side");
    if (page === "新局") {
      const sh = $("sheet");
      sh.hidden = false;
      pg.append(sh);
    } else {
      pg.append(side);
      // B3 起没有页签了：直接露那一页
      const want = page === "棋缘" ? "p-bond" : page === "设置" ? "p-settings" : "p-game";
      for (const p of side.querySelectorAll(":scope > .page")) p.hidden = p.id !== want;
      if (page === "棋录") document.querySelector('#p-game .sub2 [data-sub="old"]')?.click();
    }
  };
  window.__a2again = place;
}
