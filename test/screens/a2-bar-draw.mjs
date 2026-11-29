// 「上沿太挤」静帧的叠层（shoot-a2-bar.mjs 用；不是产品代码，web/ 一个字没改）。
// 在页面里跑：把真页面的按钮挪个地方、换个样子（点了还是原来那个按钮），再加几样没有的（「新局 ▾」并了玩法 · 难度）。
// 两个方案共用的：
//  - 她的提议（换一档、换成对弈、让子）不占上沿：宽、中挪到侧边栏她最新那句底下（她说的事在她说话的地方答）；窄窗口照 在第二行。
//   - 「新局」和「玩法 · 难度」并成一个「新局 ▾」（本来都是打开新局笺），旁边淡字写这一局的玩法、难度。
//   - 按钮做大：高 ≥ 34，宋体 1.25rem，细墨框。
//   - 宽、中窗口侧边栏头「棋枰」那一条也能拖（主线 cirra.drag 可以挂好几块，按钮上照样拖不动）。
export const DRAW = { common };

function common(scene, plan) {
  // plan：one 一 题签 + 盘下一行（上沿只留棋签和状态，整条能拖；这一局的操作挪到棋盘下沿原来写按键提示那一行）；
  //       two 二 一行，只放这个场景用的（玩法 · 难度、提议都不占；中、窄窗口棋签收成一枚「五 ▾」）
  const $ = (id) => document.getElementById(id);
  const narrow = document.querySelector(".card")?.dataset.layout === "narrow";
  const W = innerWidth;
  const mid = !narrow && W < 1000;
  const bar = $("bar");
  const vis = (e) => e && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).display !== "none";
  const hide = (e) => e && (e.style.display = "none");
  const css = document.createElement("style");
  css.textContent = `
  .a2btn{font:400 1.25rem/1 var(--font-song)!important;letter-spacing:.1em!important;color:var(--text)!important;opacity:1!important;
    min-height:max(2.9rem, 33px);padding:0 1rem!important;border:1px solid var(--edge)!important;border-radius:.35rem!important;
    background:color-mix(in srgb, var(--text) 5%, transparent)!important;white-space:nowrap;flex:none;display:inline-flex;align-items:center;gap:.5rem}
  .a2btn:disabled{opacity:.4!important}
  .a2btn.a2ghost{border-color:transparent!important;background:none!important;padding:0 .6rem!important}
  .a2btn .a2sub{font-size:1.05rem;color:var(--muted);letter-spacing:.04em}
  .a2btn.a2ver{color:var(--vermilion)!important;background:color-mix(in srgb, var(--vermilion) 8%, transparent)!important;border-color:color-mix(in srgb, var(--vermilion) 70%, transparent)!important}
  .a2kind{width:max(2.7rem, 32px)!important;height:max(2.7rem, 32px)!important;font-size:1.35rem!important}
  .a2row{display:flex!important;align-items:center;gap:.6rem;min-height:max(3.6rem, 40px)!important;padding:.35rem .2rem 0!important;justify-content:flex-start!important}
  .a2row::before{content:"";position:absolute;left:8%;right:8%;top:.15rem;height:1px;background:linear-gradient(90deg,transparent,var(--edge) 20%,var(--edge) 80%,transparent)}
  .a2offer{display:flex;align-items:center;flex-wrap:wrap;gap:.6rem;margin:.4rem 0 .6rem;font:1.2rem/1.5 var(--font-song);color:var(--vermilion)}
  .a2offer .a2btn{min-height:max(2.6rem, 32px)}
  .a2bar{height:max(3.1rem, 38px)!important;gap:.8rem!important}
  .a2bar #status{font-size:1.4rem!important}
  #wrap{overflow:clip} /* 截图用：光照画布在假时钟下有时没跟着新高度重算，按 #wrap 裁一下，免得桌面盖到上沿 */
  `;
  document.head.append(css);

  // —— 她的提议：宽、中进侧边栏她最新那句底下；窄窗口留在第二行 ——
  const offer = ["shift", "grad", "hcoffer"].map($).find(vis);
  const putOffer = () => {
    const lat = document.querySelector("#p-game .e.her.latest");
    if (!lat || document.querySelector(".a2offer")) return;
    const o = document.createElement("div");
    o.className = "a2offer";
    o.dataset.a2act = "";
    o.innerHTML = `<span style="flex-basis:100%">她提议：下一局换「全力以赴」</span><button class="a2btn a2ver" type="button">换</button><button class="a2btn" type="button">不换</button>`;
    lat.after(o);
    const sc = document.getElementById("feed");
    if (sc) sc.scrollTop = sc.scrollHeight;
  };
  if (offer && !narrow) {
    hide(offer);
    putOffer();
  } else if (offer && narrow) offer.classList.add("a2btn", "a2ver");

  // —— 「新局 ▾」并了玩法 · 难度（对弈）；启蒙、残局、游历是「换玩法 ▾」 ——
  const ml = $("modeline");
  const modeText = (ml?.textContent ?? "").trim();
  hide(ml);
  const acts = [$("act1"), $("act2"), $("act3")];
  let newBtn = null;
  if (scene === "play") {
    hide($("act3"));
    newBtn = document.createElement("button");
    newBtn.type = "button";
    newBtn.className = "a2btn";
    const sub = narrow || (plan === "two" && mid) ? "" : `<span class="a2sub">对弈 · 认真</span>`;
    newBtn.innerHTML = `新局 ▾${sub}`;
  }
  const swap = $("swap");
  if (vis(swap)) {
    swap.textContent = "换玩法 ▾";
    swap.classList.add("a2btn", "a2ghost");
  }
  for (const a of acts) if (vis(a)) a.classList.add("a2btn");
  for (const k of document.querySelectorAll("#kinds button")) k.classList.add("a2kind");
  if (vis($("nclose"))) $("nclose").classList.add("a2btn", "a2ghost");

  // 侧边栏头也能拖（宽、中）
  const shead = document.querySelector(".shead");
  if (shead && vis(shead) && !narrow) shead.dataset.a2drag = "棋枰";

  if (plan === "one" || plan === "fine") {
    bar.classList.add("a2bar");
    // 上沿：棋签 + 状态（窄窗口状态也回到上沿，第二行只在有提议时出来）
    const st = $("status");
    if (narrow) {
      st.style.cssText += ";display:block!important;flex:1;min-width:0;font-size:1.25rem!important";
      const ns = $("nstatus");
      if (ns) ns.style.display = "none";
      st.textContent = st.textContent || ns?.textContent || "";
      // 窄窗口状态写短的：「第 12 手 · 轮到你」
      const parts = st.textContent.split(" · ");
      st.textContent = parts.filter((x) => !/执/.test(x)).slice(0, 2).join(" · ");
    }
    // 盘下一行：左边「新局 ▾」/「换玩法 ▾」，右边这一局的按钮
    const row = $("keyrow");
    row.querySelectorAll(".note.keys").forEach((n) => n.remove());
    row.classList.add("a2row");
    row.dataset.a2act = "";
    if (newBtn) row.append(newBtn);
    if (vis(swap)) row.append(swap);
    const sp = document.createElement("span");
    sp.style.flex = "1";
    row.append(sp);
    if (scene === "review") {
      // 盘下这一行地方够：上沿挤时收成「‹」「›」的（fitStrip）写回全称
      if (acts[0].title) acts[0].textContent = `‹ ${acts[0].title}`;
      if (acts[1].title) acts[1].textContent = `${acts[1].title} ›`;
      // 复盘：一步步走的两个挨着放中间，右边「再来一盘」
      sp.remove();
      row.style.justifyContent = "center";
      const s2 = document.createElement("span");
      s2.style.flex = "1";
      row.prepend(s2.cloneNode());
      row.append(acts[0], acts[1], s2, acts[2]);
    } else for (const a of acts) if (a.style.display !== "none" && !a.hidden && a.textContent.trim()) row.append(a);
    // 窄窗口「×」留在上沿最右
    if (narrow) bar.append($("nclose"));
    hide(bar.querySelector(".acts"));
    // 键盘提示挪到棋盘悬停（title），这一行不写
  }

  if (plan === "two") {
    bar.classList.add("a2bar");
    // 中、窄：棋签收成一枚（现在下的那种）「五 ▾」，点开再挑
    if (mid || narrow) {
      const ks = [...document.querySelectorAll("#kinds button")];
      const on = ks.find((k) => k.getAttribute("aria-selected") === "true") ?? ks[0];
      for (const k of ks) if (k !== on) hide(k);
      on.textContent = `${on.textContent.trim()[0]}▾`;
      on.style.cssText += ";width:auto!important;padding:0 .5rem!important";
    }
    if (newBtn) $("act2").after(newBtn);
    if (narrow) {
      // 窄窗口状态在第二行（照旧）；上沿：签 · 空 · 按钮 · ×
      const sp = document.createElement("span");
      sp.style.flex = "1";
      bar.insertBefore(sp, bar.querySelector(".acts"));
    }
    if (scene === "review") {
      const a = acts;
      if (mid) {
        a[0].textContent = "‹";
        a[1].textContent = "›";
      }
    }
    bar.querySelector(".acts").style.gap = ".5rem";
    bar.querySelector(".acts").style.alignItems = "center";
  }

  if (plan === "fine") {
    // 美术细图（你挑了一以后）：题签上沿（底下一道淡墨线），按钮是四角框（像题签、印框的角），「新局 ▾」前一道朱签
    const f = document.createElement("style");
    f.textContent = `
    #wrap{overflow:visible!important}
    #bar.a2bar{position:relative;z-index:60}
    #bar.a2bar::after{content:"";position:absolute;left:0;right:0;bottom:-1px;height:1px;pointer-events:none;
      background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--text) 32%,transparent) 12%,color-mix(in srgb,var(--text) 18%,transparent) 70%,transparent)}
    #bar.a2bar #status{letter-spacing:.18em!important}
    .a2row::before{display:none}
    .a2row{position:relative;z-index:60}
    .a2row .a2btn,.a2offer .a2btn{border:none!important;background:none!important;position:relative;padding:0 1.1rem!important}
    .a2row .a2btn::before,.a2row .a2btn::after,.a2offer .a2btn::before,.a2offer .a2btn::after{content:"";position:absolute;width:.7rem;height:.7rem;pointer-events:none;border:0 solid color-mix(in srgb,var(--text) 55%,transparent)}
    .a2row .a2btn::before,.a2offer .a2btn::before{left:0;top:0;border-left-width:1.5px;border-top-width:1.5px}
    .a2row .a2btn::after,.a2offer .a2btn::after{left:auto!important;right:0!important;bottom:0!important;height:.7rem!important;background:none!important;transform:none!important;border-right-width:1.5px;border-bottom-width:1.5px}
    .a2row .a2btn:hover{background:color-mix(in srgb,var(--text) 5%,transparent)!important}
    .a2row .a2btn.a2ghost::before,.a2row .a2btn.a2ghost::after{display:none}
    .a2offer .a2btn.a2ver::before,.a2offer .a2btn.a2ver::after{border-color:var(--vermilion)}
    .a2new{padding-left:1.3rem!important}
    .a2new::before{width:3px!important;height:1.5rem!important;left:.2rem!important;top:50%!important;translate:0 -50%;border:none!important;background:var(--vermilion);border-radius:1px}
    .a2new::after{display:none}
    .a2n{display:inline-grid;place-items:center;min-width:1.5rem;height:1.5rem;margin-left:.15rem;border-radius:50%;font-size:1rem;letter-spacing:0;color:var(--muted);border:1px solid color-mix(in srgb,var(--text) 28%,transparent)}
    `;
    document.head.append(f);
    const nb = [...$("keyrow").querySelectorAll(".a2btn")].find((b) => b.textContent.startsWith("新局"));
    nb?.classList.add("a2new");
  }
  const putBrush = () => {
    if (plan !== "fine") return;
    // 上沿底下一道淡墨线（盘下那一行不另画线：桌面的边已经把它和棋盘分开了；试过一笔干墨，压在桌边上像一道影子）
    if (!document.querySelector(".a2rule")) {
      const r = document.createElement("div");
      r.className = "a2rule";
      r.style.cssText = "position:absolute;left:0;right:0;bottom:0;height:1px;pointer-events:none;background:linear-gradient(90deg,transparent,color-mix(in srgb,var(--text) 35%,transparent) 8%,color-mix(in srgb,var(--text) 20%,transparent) 75%,transparent)";
      $("bar").append(r);
    }
  };
  putBrush();
  // 截之前脚本会抖一下窗口让棋盘重排，页面会重画一遍（按钮的字、侧边栏的话）：这些再摆一次
  window.__a2again = () => {
    if (offer && !narrow) putOffer();
    putBrush();
    if (plan === "fine") {
      const a1 = $("act1");
      const m = a1.textContent.match(/悔棋（(\d+)）/);
      if (m) a1.innerHTML = `悔棋<span class="a2n">${m[1]}</span>`;
    }
    if (scene === "review" && plan !== "two") {
      if (acts[0].title) acts[0].textContent = `‹ ${acts[0].title}`;
      if (acts[1].title) acts[1].textContent = `${acts[1].title} ›`;
    }
  };
}
