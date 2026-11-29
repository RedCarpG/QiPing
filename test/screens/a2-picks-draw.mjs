// shoot-a2-picks.mjs 的叠层：每幕一个函数，在页面里跑（转成字符串送进去，不能用这个文件里别的东西），
// 拿 shoot-a2-picks.mjs 里 overlay() 给的工具：{ variant, $, V, stage, boardR, stR, add, seal, big, STAGES }。
// 只是给人挑方向的样子，不是产品代码。
export const DRAW = {
  // —— 第 4 条：棋缘页头 ——
  bond: ({ variant, $, V, seal, STAGES }) => {
    const now = document.querySelector("#bond .bond-now");
    const at = 3; // 老对手
    const dates = ["10-02", "10-09", "10-21", "11-15", ""];
    now.style.cssText = "background:none;border:none;box-shadow:none;padding:0.4rem 0 0.6rem";
    if (variant === "a") {
      // 甲 五枚印：走过的白文朱印，现在的朱印外加一圈，没到的淡墨虚框；下面一行小字日子；再下面她那句
      const row = document.createElement("div");
      row.style.cssText = "display:flex;justify-content:space-between;align-items:flex-start;padding:0.2rem 0.4rem 0";
      STAGES.forEach((n, i) => {
        const cell = document.createElement("div");
        cell.style.cssText = "display:flex;flex-direction:column;align-items:center;gap:0.45rem;min-width:4.6rem";
        const s = seal(n, { size: 1.55, kind: i <= at ? "solid" : "ghost", rot: [-5, 4, -3, -6, 3][i] });
        if (i === at) s.style.boxShadow = `0 0 0 3px ${V("--bg-solid") || "#f6f0e3"}, 0 0 0 4.5px ${V("--vermilion")}`;
        if (i < at) s.style.opacity = "0.78";
        const d = document.createElement("span");
        d.textContent = i === at ? "现在" : dates[i] || "还没到";
        d.style.cssText = `font:1.05rem/1 var(--font-song);color:${i === at ? V("--vermilion") : V("--muted")};letter-spacing:0.04em`;
        cell.append(s, d);
        row.append(cell);
      });
      const line = document.createElement("p");
      line.textContent = "她开始记你赢她的那几盘了。";
      line.style.cssText = "margin:0.9rem 0.2rem 0;font:1.3rem/1.6 var(--font-song);color:var(--text)";
      now.replaceChildren(row, line);
    }
    if (variant === "b") {
      // 乙 一段手卷：两头卷轴，中间一笔墨线，五个阶段是五处竖着的落款，走过的盖小朱印；旧事挂在对应阶段下面
      const W = 340;
      const H = 230;
      const ink = V("--text");
      const ver = V("--vermilion");
      const muted = V("--muted");
      const xs = [44, 104, 164, 230, 296];
      const hang = { 2: ["11-10", "金鸡独立"], 3: ["11-15", "翻盘"] };
      let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;overflow:visible">
        <defs><linearGradient id="a2paper" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="color-mix(in srgb, ${V("--panel") || "#f3ecdd"} 100%, transparent)"/><stop offset="1" stop-color="color-mix(in srgb, ${V("--panel") || "#efe6d4"} 92%, ${ink})"/></linearGradient></defs>
        <rect x="10" y="6" width="${W - 20}" height="${H - 12}" fill="url(#a2paper)" stroke="color-mix(in srgb, ${ink} 18%, transparent)" stroke-width="0.8"/>
        <rect x="2" y="0" width="10" height="${H}" rx="4" fill="color-mix(in srgb, #6b4a2b 85%, ${ink})"/>
        <rect x="${W - 12}" y="0" width="10" height="${H}" rx="4" fill="color-mix(in srgb, #6b4a2b 85%, ${ink})"/>
        <rect x="0" y="${H / 2 - 14}" width="14" height="28" rx="3" fill="color-mix(in srgb, #3a2a1c 90%, ${ink})"/>
        <path d="M22 62 C 80 54, 120 70, 170 60 S 260 52, ${W - 24} 64" fill="none" stroke="${ink}" stroke-width="2.6" stroke-linecap="round" opacity="0.8" filter="url(#a2bleed)"/>
        <path d="M ${xs[at] + 14} 61 C 270 56, 300 60, ${W - 24} 64" fill="none" stroke="${V("--panel") || "#f3ecdd"}" stroke-width="3.2" stroke-linecap="round" opacity="0.75"/>`;
      STAGES.forEach((n, i) => {
        const x = xs[i];
        const op = i <= at ? 0.92 : 0.3;
        svg += `<text x="${x}" y="78" writing-mode="tb" font-family="A2 Brush" font-size="${i === at ? 23 : 19}" fill="${ink}" opacity="${op}" letter-spacing="1">${n}</text>`;
        if (i <= at) svg += `<g transform="translate(${x - 8} ${82 + n.length * (i === at ? 24 : 20)}) rotate(${i % 2 ? 5 : -5})"><rect width="${i === at ? 18 : 13}" height="${i === at ? 18 : 13}" rx="2" fill="${ver}" opacity="0.9" filter="url(#a2rough)"/></g>`;
        svg += `<circle cx="${x}" cy="62" r="${i === at ? 4.5 : 2.6}" fill="${i <= at ? ink : "none"}" stroke="${ink}" stroke-width="1" opacity="${op}"/>`;
        if (hang[i]) {
          const [d, t] = hang[i];
          svg += `<line x1="${x + 18}" y1="66" x2="${x + 18}" y2="148" stroke="${muted}" stroke-width="0.8" stroke-dasharray="2 2"/>
            <text x="${x + 18}" y="152" writing-mode="tb" font-family="var(--font-song)" font-size="11" fill="${muted}">${d}</text>
            <text x="${x + 32}" y="152" writing-mode="tb" font-family="A2 Brush" font-size="15" fill="${i === 3 ? ver : ink}" opacity="0.85">${t}</text>`;
        }
      });
      svg += `</svg>`;
      const line = document.createElement("p");
      line.textContent = "她开始记你赢她的那几盘了。";
      line.style.cssText = "margin:0.6rem 0.2rem 0;font:1.3rem/1.6 var(--font-song);color:var(--text)";
      now.innerHTML = svg;
      now.append(line);
    }
  },
  // —— 第 4 条：升阶那一刻（棋盘上按一枚新印）——
  rankup: ({ variant, $, V, boardR, stR, add, seal }) => {
    const b = boardR();
    const st = stR();
    if (variant === "a1" || variant === "a2") {
      const s = seal("老对手", { size: 5.2, kind: "solid", rot: -6, font: "A2 Big" });
      s.style.position = "absolute";
      s.style.zIndex = "6";
      s.style.pointerEvents = "none";
      add(s);
      const r = s.getBoundingClientRect();
      s.style.left = `${b.left - st.left + b.width / 2 - r.width / 2}px`;
      s.style.top = `${b.top - st.top + b.height / 2 - r.height / 2}px`;
      if (variant === "a1") {
        // 从上面落下来：大一圈、半透明、投一片影
        s.style.transform = "scale(1.45) translateY(-14px)";
        s.style.opacity = "0.55";
        s.style.boxShadow = "0 40px 50px rgb(0 0 0 / 0.25)";
      } else {
        // 按下：朱色往纸里洇开一圈（淡），盘面暗一点
        const bleed = document.createElement("div");
        bleed.style.cssText = `position:absolute;left:${b.left - st.left + b.width / 2 - 150}px;top:${b.top - st.top + b.height / 2 - 150}px;width:300px;height:300px;border-radius:50%;background:radial-gradient(circle, color-mix(in srgb, ${V("--vermilion")} 26%, transparent) 0 38%, color-mix(in srgb, ${V("--vermilion")} 8%, transparent) 55%, transparent 70%);filter:url(#a2bleed);z-index:5;pointer-events:none`;
        const dim = document.createElement("div");
        dim.style.cssText = `position:absolute;inset:0;background:rgb(40 28 16 / 0.12);z-index:4;pointer-events:none`;
        add(dim);
        add(bleed);
        s.style.opacity = "0.95";
      }
    }
    if (variant === "a3") {
      // 落定：印收进侧边栏，压在她那句话上面
      const lat = document.querySelector("#p-game .e.her.latest");
      const box = document.createElement("div");
      box.style.cssText = "display:flex;align-items:center;gap:0.8rem;margin:0.4rem 0 0.2rem";
      const s = seal("老对手", { size: 1.5, kind: "solid", rot: -6 });
      const t = document.createElement("span");
      t.textContent = "棋缘 · 到了「老对手」";
      t.style.cssText = `font:1.15rem/1.4 var(--font-song);color:${V("--vermilion")};letter-spacing:0.06em`;
      box.append(s, t);
      lat.before(box);
    }
  },
  // —— 第 4 条：开局「请」——
  open: ({ variant, V, boardR, stR, add, seal }) => {
    const b = boardR();
    const st = stR();
    const s = seal("请", { size: 9, kind: "line", rot: -4, font: "A2 Big" });
    s.style.cssText += `;position:absolute;z-index:6;pointer-events:none;border-width:3px;padding:0.6rem 0.9rem 0.5rem`;
    add(s);
    const r = s.getBoundingClientRect();
    s.style.left = `${b.left - st.left + b.width / 2 - r.width / 2}px`;
    s.style.top = `${b.top - st.top + b.height / 2 - r.height / 2}px`;
    const k = { c1: [0.22, 0.97, 0], c2: [0.5, 1, 0], c3: [0.16, 1.07, 2.5] }[variant];
    s.style.opacity = String(k[0]);
    s.style.transform = `scale(${k[1]})`;
    if (k[2]) s.style.filter = `url(#a2rough) blur(${k[2]}px)`;
  },
  // —— 第 12 条：最新一句 ——
  chat: ({ variant }) => {
    const lat = document.querySelector("#p-game .e.her.latest");
    const p = lat.querySelector("p");
    if (variant === "a") {
      lat.classList.remove("brush");
      p.style.cssText = "font:1.4rem/1.75 var(--font-song);color:var(--ink-brown, var(--text))";
    }
    if (variant === "b") {
      const html = p.innerHTML;
      const cut = html.indexOf("，") + 1;
      p.innerHTML = `<span style="display:block;font:2rem/1.3 var(--font-brush);margin-bottom:0.2rem">${html.slice(0, cut)}</span><span style="font:1.4rem/1.75 var(--font-song);letter-spacing:0">${html.slice(cut)}</span>`;
    }
  },
  // —— 第 13 条：侧边栏中间 ——
  side: ({ variant, V }) => {
    const sub = document.querySelector("#p-game .sub2");
    const box = document.createElement("div");
    box.style.cssText = "margin:3.4rem 0.2rem 0;position:relative";
    const ink = V("--text");
    const ver = V("--vermilion");
    const muted = V("--muted");
    if (variant === "a") {
      // 甲 一笔水墨的「势」：中线上面是你占优，下面是她；一笔粗细有变化的墨线，最后一手一点朱
      const vals = [0, 0.05, -0.1, 0.02, 0.18, 0.12, 0.3, 0.22, -0.05, -0.28, -0.2, 0.08, 0.26];
      const W = 330;
      const H = 120;
      const x = (i) => 18 + (i / (vals.length - 1)) * (W - 40);
      const y = (v) => H / 2 - v * (H / 2 - 12) * 1.6;
      // 粗细：越往后越粗，转折处细（像一笔拖下来）
      const up = [];
      const dn = [];
      vals.forEach((v, i) => {
        const w = 0.8 + 2.6 * (i / (vals.length - 1)) * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7)));
        up.push(`${x(i)},${y(v) - w}`);
        dn.unshift(`${x(i)},${y(v) + w}`);
      });
      const area = `M${x(0)},${H / 2} ` + vals.map((v, i) => `L${x(i)},${y(v)}`).join(" ") + ` L${x(vals.length - 1)},${H / 2} Z`;
      box.innerHTML = `<div style="display:flex;align-items:baseline;gap:0.6rem;margin-bottom:0.3rem"><span style="font:1.9rem/1 var(--font-brush);color:${ink}">势</span><span style="font:1.1rem/1 var(--font-song);color:${muted};letter-spacing:0.06em">第 12 手 · 你稍好</span></div>
        <svg width="${W}" height="${H}" style="display:block;overflow:visible">
          <line x1="10" x2="${W - 14}" y1="${H / 2}" y2="${H / 2}" stroke="${muted}" stroke-width="0.8" stroke-dasharray="1 4" opacity="0.7"/>
          <text x="0" y="16" font-size="11" fill="${muted}" font-family="var(--font-song)">你</text>
          <text x="0" y="${H - 4}" font-size="11" fill="${muted}" font-family="var(--font-song)">她</text>
          <path d="${area}" fill="${ink}" opacity="0.07" filter="url(#a2bleed)"/>
          <polygon points="${up.join(" ")} ${dn.join(" ")}" fill="${ink}" opacity="0.82" filter="url(#a2bleed)"/>
          <circle cx="${x(vals.length - 1)}" cy="${y(vals.at(-1))}" r="4.5" fill="${ver}"/>
          <circle cx="${x(9)}" cy="${y(vals[9])}" r="9" fill="none" stroke="${ver}" stroke-width="1" opacity="0.6"/>
          <text x="${x(9) + 12}" y="${y(vals[9]) + 14}" font-size="11" fill="${ver}" font-family="var(--font-song)">第 9 手 她压上来</text>
        </svg>`;
    }
    if (variant === "b") {
      // 乙 她的神色：一个书法字（静 / 疑 / 喜……跟着她的评估换），底下一团极淡的墨
      box.style.cssText += ";display:flex;flex-direction:column;align-items:center;margin-top:2.2rem";
      box.innerHTML = `<div style="position:relative;width:9rem;height:9rem;display:grid;place-items:center">
          <div style="position:absolute;inset:0.6rem;border-radius:50%;background:radial-gradient(circle, color-mix(in srgb, ${ink} 10%, transparent) 0 40%, transparent 70%);filter:url(#a2bleed)"></div>
          <span style="position:relative;font:7.2rem/1 'A2 Brush';color:${ink};opacity:0.72">疑</span>
        </div>
        <span style="margin-top:0.2rem;font:1.1rem/1 var(--font-song);color:${muted};letter-spacing:0.12em">她在算你右下那块</span>`;
    }
    sub.after(box);
  },
  // —— 第 28 条：游历地图 ——
  map: ({ variant, $, V }) => {
    const map = document.querySelector("#primer-list .jr-map");
    const legend = document.querySelector("#primer-list .jr-legend");
    const ink = V("--text");
    const ver = V("--vermilion");
    const muted = V("--muted");
    const SHORT = { 局: "局", 题: "题", 棋摊: "摊", 茶歇: "茶", 奇遇: "遇", 守: "守", 精英: "精", 开局: "始", 关主: "主" };
    if (variant === "b") {
      // 乙 只换格子：印章样的小方 + 毛笔线
      const st = document.createElement("style");
      st.textContent = `
        .jr-node{min-width:0!important;padding:0.25rem 0.55rem 0.2rem!important;border-radius:0.25rem!important;font:1.55rem/1.2 "A2 Brush"!important;letter-spacing:0.08em;background:transparent!important;border:1.2px solid color-mix(in srgb, ${ink} 28%, transparent)!important;color:color-mix(in srgb, ${ink} 40%, transparent)!important;filter:url(#a2rough)}
        .jr-node.done{background:${ver}!important;border-color:${ver}!important;color:${V("--seal-ink")}!important;opacity:0.82}
        button.jr-node.open{border:1.6px solid ${ver}!important;color:${ver}!important}
        .jr-node.here{background:${ver}!important;border-color:${ver}!important;color:${V("--seal-ink")}!important;box-shadow:0 0 0 3px ${V("--bg-solid") || "#f6f0e3"},0 0 0 4.5px ${ver}}
        .jr-node.boss{font-size:1.9rem!important;padding:0.35rem 0.8rem!important;border:2px solid ${ver}!important;color:${ver}!important;border-radius:0.3rem!important}
        .jr-node.elite::before{content:""!important}
        .jr-lines line{stroke:${ink}!important;stroke-dasharray:none!important;stroke-width:1.1!important;opacity:0.28;stroke-linecap:round}
        .jr-lines line.walked{stroke-width:3.2!important;opacity:0.82;filter:url(#a2bleed)}
        .jr-l{font-family:var(--font-song)}`;
      document.head.append(st);
      document.querySelectorAll(".jr-node").forEach((n) => {
        const t = n.textContent.replace("◆", "").trim();
        if (t === "精英") n.textContent = "精英";
      });
      legend.innerHTML = `<span style="color:${ver}">朱印</span> 走过 · <span style="color:${ver}">朱印带圈</span> 现在在这 · <span style="color:${ver}">朱框</span> 能去 · 淡墨框 还没到`;
      return;
    }
    // 甲 舆图：一张纸上一条山路，格子换成路边的小印，关主在山顶
    const mr = map.getBoundingClientRect();
    const nodes = [...map.querySelectorAll(".jr-node")].map((n, i) => {
      const r = n.getBoundingClientRect();
      const t = n.textContent.replace("◆", "").trim();
      const cls = n.classList;
      return { t, x: r.left + r.width / 2 - mr.left, y: r.top + r.height / 2 - mr.top, done: cls.contains("done"), here: cls.contains("here"), open: cls.contains("open"), boss: cls.contains("boss"), elite: cls.contains("elite"), i };
    });
    const lines = [...map.querySelectorAll(".jr-lines line")].map((l) => ({ x1: +l.getAttribute("x1"), y1: +l.getAttribute("y1"), x2: +l.getAttribute("x2"), y2: +l.getAttribute("y2"), walked: l.classList.contains("walked") }));
    // 摆得不那么方：同一层左右错开一点、上下起伏（像山路）；线头跟着节点走
    const jit = (n) => [Math.sin(n.i * 2.3) * 22, Math.cos(n.i * 1.7) * 10 + (n.boss ? -16 : 0)];
    const near = (x, y) => {
      let best = null;
      let bd = 1e9;
      for (const n of nodes) {
        const d = Math.abs(n.x - x) + Math.abs(n.y - y) * 0.5;
        if (d < bd) (bd = d), (best = n);
      }
      return best;
    };
    const P = (n) => [n.x + jit(n)[0], n.y + jit(n)[1]];
    const W = mr.width;
    const H = mr.height;
    let svg = `<svg width="${W}" height="${H}" style="position:absolute;left:0;top:0;overflow:visible;pointer-events:none"><defs><linearGradient id="a2mtn" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${ink}" stop-opacity="0.11"/><stop offset="0.75" stop-color="${ink}" stop-opacity="0.02"/><stop offset="1" stop-color="${ink}" stop-opacity="0"/></linearGradient></defs>`;
    // 远山：三层淡墨，关主那座最高
    const top = nodes.find((n) => n.boss);
    const [tx, ty] = P(top);
    svg += `<path d="M0 ${H * 0.62} C ${W * 0.15} ${H * 0.4}, ${W * 0.25} ${H * 0.45}, ${W * 0.33} ${H * 0.3} S ${tx - 40} ${ty + 10}, ${tx} ${ty - 30} S ${W * 0.72} ${H * 0.3}, ${W * 0.8} ${H * 0.38} S ${W * 0.95} ${H * 0.45}, ${W} ${H * 0.55} L ${W} ${H} L 0 ${H} Z" fill="url(#a2mtn)" filter="url(#a2bleed)"/>
      <path d="M0 ${H * 0.82} C ${W * 0.2} ${H * 0.66}, ${W * 0.38} ${H * 0.72}, ${W * 0.5} ${H * 0.62} S ${W * 0.8} ${H * 0.7}, ${W} ${H * 0.66} L ${W} ${H} L 0 ${H} Z" fill="url(#a2mtn)" opacity="0.7" filter="url(#a2bleed)"/>
      <path d="M${tx - 70} ${ty + 30} Q ${tx} ${ty - 44}, ${tx + 70} ${ty + 30}" fill="none" stroke="${ink}" stroke-width="1.6" opacity="0.35" filter="url(#a2bleed)"/>`;
    // 路
    for (const l of lines) {
      const a = near(l.x1, l.y1);
      const b = near(l.x2, l.y2);
      if (!a || !b || a === b) continue;
      const [x1, y1] = P(a);
      const [x2, y2] = P(b);
      const mx = (x1 + x2) / 2 + (y1 - y2) * 0.18 * (a.i % 2 ? 1 : -1);
      const my = (y1 + y2) / 2 + 6;
      svg += l.walked
        ? `<path d="M${x1} ${y1} Q ${mx} ${my}, ${x2} ${y2}" fill="none" stroke="${ink}" stroke-width="3.4" stroke-linecap="round" opacity="0.85" filter="url(#a2bleed)"/>`
        : `<path d="M${x1} ${y1} Q ${mx} ${my}, ${x2} ${y2}" fill="none" stroke="${ink}" stroke-width="1.2" stroke-linecap="round" stroke-dasharray="1 6" opacity="0.45"/>`;
    }
    svg += `</svg>`;
    const layer = document.createElement("div");
    layer.style.cssText = `position:absolute;left:${mr.left}px;top:${mr.top}px;width:${W}px;height:${H}px;z-index:5;pointer-events:none`;
    // 纸：盖住原来的方框
    layer.innerHTML = svg;
    map.style.visibility = "hidden";
    for (const n of nodes) {
      const [x, y] = P(n);
      const c = document.createElement("div");
      const big = n.boss;
      const ch = big ? "捉弄" : SHORT[n.t] ?? n.t[0];
      const kind = n.done || n.here ? "solid" : n.open ? "line" : "ghost";
      const size = big ? 1.9 : n.here ? 1.7 : 1.45;
      c.style.cssText = `position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px`;
      const s = document.createElement("div");
      s.style.cssText = `display:flex;flex-direction:column;align-items:center;padding:0.25rem 0.32rem 0.18rem;border-radius:0.28rem;font:400 ${size}rem/1.02 "A2 Brush";rotate:${(n.i % 3) * 4 - 4}deg;filter:url(#a2rough);`;
      if (kind === "solid") s.style.cssText += `background:${ver};color:${V("--seal-ink")};opacity:${n.here ? 1 : 0.8}`;
      else if (kind === "line") s.style.cssText += `border:1.6px solid ${ver};color:${ver};background:color-mix(in srgb, ${V("--bg-solid") || "#f6f0e3"} 70%, transparent)`;
      else s.style.cssText += `border:1.1px solid color-mix(in srgb, ${ink} 30%, transparent);color:color-mix(in srgb, ${ink} 38%, transparent)`;
      if (big) s.style.cssText += `;border:2.4px solid ${ver};color:${ver}`;
      for (const k of ch) s.append(Object.assign(document.createElement("span"), { textContent: k }));
      c.append(s);
      const cap = document.createElement("span");
      cap.textContent = big ? "" : n.elite ? "精英 · 局" : n.t;
      cap.style.cssText = `font:1rem/1 var(--font-song);color:${kind === "ghost" ? muted : ink};opacity:${kind === "ghost" ? 0.7 : 0.85};letter-spacing:0.04em;white-space:nowrap`;
      c.append(cap);
      if (n.here) {
        // 现在在这：路边一个小人影（一笔墨点 + 斗笠）
        const fig = document.createElement("div");
        fig.innerHTML = `<svg width="26" height="34" viewBox="0 0 26 34"><path d="M3 11 Q13 2 23 11 Z" fill="${ink}" opacity="0.85"/><circle cx="13" cy="14" r="3" fill="${ink}"/><path d="M13 16 Q9 24 7 32 M13 16 Q15 24 19 32 M13 19 L20 23" stroke="${ink}" stroke-width="2.4" stroke-linecap="round" fill="none" opacity="0.85"/></svg>`;
        fig.style.cssText = `position:absolute;left:${x + 34}px;top:${y - 26}px`;
        layer.append(fig);
      }
      layer.append(c);
    }
    document.body.append(layer);
    // 层号、方框藏起来（图例改成印的说法）
    document.querySelectorAll("#primer-list .jr-l").forEach((e) => (e.style.visibility = "hidden"));
    legend.innerHTML = `<span style="color:${ver}">朱印</span> 走过 · 小人 现在在这 · <span style="color:${ver}">朱框</span> 能去 · 淡墨 还没到`;
  },
  // —— 第 29 条：关主登场 ——
  boss: async ({ variant, V, boardR, stR, add, big, seal }) => {
    const b = boardR();
    const st = stR();
    const ink = V("--text");
    const ver = V("--vermilion");
    if (variant === "a1" || variant === "a2") {
      const dim = document.createElement("div");
      dim.style.cssText = `position:absolute;inset:0;background:rgb(30 20 12 / ${variant === "a1" ? 0.1 : 0.16});z-index:4;pointer-events:none`;
      add(dim);
      await big("捉弄", b.width * 0.24, ink, { x: b.left + b.width / 2, y: b.top + b.height / 2 - 10, alpha: variant === "a1" ? 0.55 : 0.95, scale: variant === "a1" ? 1.3 : 1 });
      if (variant === "a2") {
        const s = seal("关主", { size: 1.7, kind: "solid", rot: 6 });
        s.style.cssText += `;position:absolute;z-index:7;left:${b.left - st.left + b.width / 2 + b.width * 0.2}px;top:${b.top - st.top + b.height / 2 + b.height * 0.06}px`;
        add(s);
      }
    }
    if (variant === "a3") {
      // 落成盘角一枚印（左上；右上是终局的印）
      const s = seal("捉弄", { size: 1.9, kind: "line", rot: -6, font: "A2 Big" });
      s.style.cssText += `;position:absolute;z-index:6;left:${b.width * 0.035}px;top:${b.height * 0.04}px;border-width:2px;background:color-mix(in srgb, ${V("--bg-solid") || "#f6f0e3"} 55%, transparent)`;
      add(s);
    }
    if (variant === "b") {
      const s = document.getElementById("status");
      s.innerHTML = `游历 · 第 6 层 · <span style="color:${ver};font:400 1.9rem/1 var(--font-brush);letter-spacing:0.06em">关主「捉弄」</span>`;
      const pg = document.querySelector("#p-primer");
      pg.querySelectorAll(".lbl").forEach((l) => l.textContent.includes("关主") && (l.style.color = ver));
      const ask = pg.querySelector(".pr-ask");
      if (ask) ask.innerHTML = ask.innerHTML.replace("关主「捉弄」", `<span style="color:${ver}">关主「捉弄」</span>`);
      const lat = [...pg.querySelectorAll(".pr-say")].at(-1);
      if (lat) lat.style.cssText = `font:2.3rem/1.35 "A2 Brush";color:${ink};letter-spacing:0.04em`;
      const head = pg.querySelector(".e");
      if (head) head.style.color = ver;
    }
  },
  // —— 第 13 条确认：页签怎么分（A 回顾并进「复盘」· B 新的一页「棋录」）——
  //   幕名 pages-a / pages-b / pages-narrow；方向 talk 对话页 · look 这一局的回顾 · old 以前的 · a / b 窄窗口
  pages: ({ name, variant, $, V }) => {
    const plan = name === "pages-b" || variant === "b" ? "b" : "a";
    const page = name === "pages-narrow" ? "talk" : variant;
    const ink = V("--text");
    const ver = V("--vermilion");
    const muted = V("--muted");
    // 页签：「对局」改「对话」；B 在后面多一页「棋录」
  // B3 起侧边栏页签、底下那一行都删了（这一幕画的是 的方案）：没有就不画
    const relabel = (nav, attr) => {
      const g = nav?.querySelector(`[${attr}="game"]`);
      if (!g) return;
      g.textContent = "对话";
      if (plan === "b") {
        const n = g.cloneNode(true);
        n.textContent = "棋录";
        n.setAttribute(attr, "a2log");
        n.removeAttribute("id");
        n.classList.remove("on");
        g.after(n);
      }
    };
    relabel(document.querySelector(".tabs"), "data-tab");
    const tray = $("traytabs");
    if (tray) relabel(tray, "data-open");
    const pick = (sel) => {
      document.querySelectorAll(".tabs [data-tab]").forEach((b) => b.classList.toggle("on", b.matches(sel)));
    };
    const pg = $("p-game");
    const sub = pg.querySelector(".sub2");
    if (page === "talk") {
      pick('[data-tab="game"]');
      // 对话页：上面不要「这一局 · 以前的」，只留「今天还能说 71 句」
      sub.querySelectorAll("[data-sub]").forEach((b) => (b.style.display = "none"));
      const narrow = name === "pages-narrow";
      const box = document.createElement("div");
      if (narrow) {
        // 窄窗口不另占一行：放进上面那一行左边（原来「这一局 · 以前的」的地方），她最新那句不被挤走
        box.style.cssText = "display:flex;align-items:center;gap:0.5rem;margin:-0.6rem 0;order:-1";
        box.innerHTML = `<span style="position:relative;display:grid;place-items:center;width:2.8rem;height:2.8rem">
            <span style="position:absolute;inset:0.2rem;border-radius:50%;background:radial-gradient(circle, color-mix(in srgb, ${ink} 12%, transparent) 0 40%, transparent 70%);filter:url(#a2bleed)"></span>
            <span style="position:relative;font:2.3rem/1 'A2 Brush';color:${ink};opacity:0.75">疑</span></span>
          <span style="font:1.05rem/1.3 var(--font-song);color:${muted};letter-spacing:0.1em">她在算你右下那块</span>`;
      } else {
        box.style.cssText = "display:flex;flex-direction:column;align-items:center;margin:2.2rem 0.2rem 0;position:relative";
        box.innerHTML = `<div style="position:relative;width:9rem;height:9rem;display:grid;place-items:center">
            <div style="position:absolute;inset:0.6rem;border-radius:50%;background:radial-gradient(circle, color-mix(in srgb, ${ink} 10%, transparent) 0 40%, transparent 70%);filter:url(#a2bleed)"></div>
            <span style="position:relative;font:7.2rem/1 'A2 Brush';color:${ink};opacity:0.72">疑</span>
          </div>
          <span style="margin-top:0.2rem;font:1.1rem/1 var(--font-song);color:${muted};letter-spacing:0.12em">她在算你右下那块</span>`;
      }
      if (narrow) sub.prepend(box);
      else sub.after(box);
      return;
    }
    // 回顾那一页（A 是「复盘」、B 是「棋录」）：上面「这一局 · 以前的」照旧
    // 先点「以前的」（点了会重排页签），再标回顾那一页
    if (page === "old") sub.querySelector('[data-sub="old"]').click();
    pick(plan === "a" ? '[data-tab="review"]' : '[data-tab="a2log"]');
    $("left").style.display = "none";
    if (page === "old") {
      const note = document.createElement("p");
      note.style.cssText = `margin:0.8rem 0.4rem 0;font:1.05rem/1.5 var(--font-song);color:${muted}`;
      note.textContent = plan === "a" ? "点一局，这一页就换成那一局的复盘（折线、转折、她讲的）。" : "点一局看那一局的势和记事；要一步步看，点那一局下面的「复盘」。";
      $("olds").after(note);
      return;
    }
    // look：这一局到现在——一笔水墨的「势」+ 这一局发生的事
    for (const id of ["feed", "askbox", "endcard", "intro", "gopanel", "wager", "album-offer"]) $(id) && ($(id).style.display = "none");
    const box = document.createElement("div");
    box.style.cssText = "margin:1.4rem 0.2rem 0;position:relative";
    const vals = [0, 0.05, -0.1, 0.02, 0.18, 0.12, 0.3, 0.22, -0.05, -0.28, -0.2, 0.08, 0.26];
    const W = 340;
    const H = 120;
    const x = (i) => 18 + (i / (vals.length - 1)) * (W - 40);
    const y = (v) => H / 2 - v * (H / 2 - 12) * 1.6;
    const up = [];
    const dn = [];
    vals.forEach((v, i) => {
      const w = 0.8 + 2.6 * (i / (vals.length - 1)) * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7)));
      up.push(`${x(i)},${y(v) - w}`);
      dn.unshift(`${x(i)},${y(v) + w}`);
    });
    const area = `M${x(0)},${H / 2} ` + vals.map((v, i) => `L${x(i)},${y(v)}`).join(" ") + ` L${x(vals.length - 1)},${H / 2} Z`;
    const ev = [
      ["第 1 手", "你下在中间", ""],
      ["第 4 手", "她说你挂得早了点", ""],
      ["第 7 手", "你斜着连成三", ""],
      ["第 9 手", "她压上来，你落了下风", "turn"],
      ["第 10 手", "你挡住了", ""],
      ["第 12 手", "你又稍好一点（现在）", "now"],
    ];
    box.innerHTML = `<div style="display:flex;align-items:baseline;gap:0.6rem;margin-bottom:0.3rem"><span style="font:1.9rem/1 var(--font-brush);color:${ink}">势</span><span style="font:1.1rem/1 var(--font-song);color:${muted};letter-spacing:0.06em">第 12 手 · 你稍好</span></div>
      <svg width="${W}" height="${H}" style="display:block;overflow:visible">
        <line x1="10" x2="${W - 14}" y1="${H / 2}" y2="${H / 2}" stroke="${muted}" stroke-width="0.8" opacity="0.5"/>
        <text x="0" y="16" font-size="11" fill="${muted}" font-family="var(--font-song)">你</text>
        <text x="0" y="${H - 4}" font-size="11" fill="${muted}" font-family="var(--font-song)">她</text>
        <path d="${area}" fill="${ink}" opacity="0.07" filter="url(#a2bleed)"/>
        <polygon points="${up.join(" ")} ${dn.join(" ")}" fill="${ink}" opacity="0.82" filter="url(#a2bleed)"/>
        <circle cx="${x(vals.length - 1)}" cy="${y(vals.at(-1))}" r="4.5" fill="${ver}"/>
        <circle cx="${x(9)}" cy="${y(vals[9])}" r="9" fill="none" stroke="${ver}" stroke-width="1" opacity="0.6"/>
      </svg>
      <div style="margin:1.1rem 0 0.3rem;font:1.05rem/1 var(--font-song);color:${muted};letter-spacing:0.12em">这一局到现在</div>
      <ol style="list-style:none;margin:0;padding:0;border-left:1.5px solid color-mix(in srgb, ${ink} 25%, transparent)">
        ${ev
          .map(
            ([t, s, k]) =>
              `<li style="position:relative;padding:0.32rem 0 0.32rem 1rem;font:1.15rem/1.4 var(--font-song);color:${k === "turn" ? ver : ink}">
                <span style="position:absolute;left:-0.3rem;top:0.75rem;width:0.5rem;height:0.5rem;border-radius:50%;background:${k ? ver : `color-mix(in srgb, ${ink} 45%, transparent)`}"></span>
                <span style="color:${muted};margin-right:0.6rem;font-size:1rem">${t}</span>${s}</li>`,
          )
          .join("")}
      </ol>
      <p style="margin:0.9rem 0 0;font:1rem/1.5 var(--font-song);color:${muted}">${plan === "a" ? "下完了，这一页接着就是复盘：线上点哪一手，棋盘跳到哪一手。" : "下完了去「复盘」一步步看；这一页的记事跟着这一局存进「以前的」。"}</p>`;
    sub.after(box);
  },
  // —— 主页签的写法：主页签只有「对局 · 棋缘 · 设置」，「对话 · 复盘 · 棋录」是对局里的一行 ——
  //   幕名 pages-c（talk 对话 · log 棋录 · review 复盘）；pages-narrow 的 c
  pagesC: ({ name, variant, $, V }) => {
    const page = name === "pages-narrow" ? "talk" : variant;
    const ink = V("--text");
    const ver = V("--vermilion");
    const muted = V("--muted");
    // 主页签：「复盘」不再单列
    const rvTab = document.querySelector('.tabs [data-tab="review"]');
    if (rvTab) rvTab.style.display = "none";
    const tray = $("traytabs");
    if (tray) tray.querySelector('[data-open="review"]').style.display = "none";
    const pg = $("p-game");
    const sub = pg.querySelector(".sub2");
    if (page === "log") sub.querySelector('[data-sub="old"]').click();
    document.querySelectorAll(".tabs [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === "game"));
    // 对局里的一行：对话 · 复盘 · 棋录（同「这一局 · 以前的」那一行的样子）
    const row = (on) => {
      const r = sub.cloneNode(true);
      r.querySelectorAll("[data-sub]").forEach((b) => b.remove());
      r.querySelector("#left")?.removeAttribute("id");
      for (const [k, t] of [["talk", "对话"], ["review", "复盘"], ["log", "棋录"]]) {
        const b = document.createElement("button");
        b.textContent = t;
        if (k === on) b.className = "on";
        r.insertBefore(b, r.querySelector(".r"));
      }
      if (on !== "talk") r.querySelector(".r") && (r.querySelector(".r").style.display = "none");
      return r;
    };
    const top = row(page);
    if (page === "log") {
      // 棋录：只放以前的（一局下完才进来）
      sub.style.display = "none";
      sub.after(top);
      $("side-more").style.visibility = "hidden";
      const note = document.createElement("p");
      note.style.cssText = `margin:0.8rem 0.4rem 0;font:1.05rem/1.5 var(--font-song);color:${muted}`;
      note.textContent = "点一局，「复盘」就换成那一局。";
      $("olds").after(note);
      return;
    }
    sub.style.display = "none";
    sub.after(top);
    if (page === "talk") {
      const narrow = name === "pages-narrow";
      const box = document.createElement("div");
      if (narrow) {
        // 窄窗口不另占一行：放进「对话 · 复盘 · 棋录」那一行的右边（「今天还能说」挪到悬停），她最新那句不被挤走
        box.style.cssText = "display:flex;align-items:center;gap:0.4rem;margin:-0.7rem 0 -0.7rem auto";
        box.innerHTML = `<span style="position:relative;display:grid;place-items:center;width:2.6rem;height:2.6rem">
            <span style="position:absolute;inset:0.2rem;border-radius:50%;background:radial-gradient(circle, color-mix(in srgb, ${ink} 12%, transparent) 0 40%, transparent 70%);filter:url(#a2bleed)"></span>
            <span style="position:relative;font:2.2rem/1 'A2 Brush';color:${ink};opacity:0.75">疑</span></span>
          <span style="font:1.05rem/1.3 var(--font-song);color:${muted};letter-spacing:0.1em">她在算你右下那块</span>`;
      } else {
        box.style.cssText = "display:flex;flex-direction:column;align-items:center;margin:2.2rem 0.2rem 0";
        box.innerHTML = `<div style="position:relative;width:9rem;height:9rem;display:grid;place-items:center">
            <div style="position:absolute;inset:0.6rem;border-radius:50%;background:radial-gradient(circle, color-mix(in srgb, ${ink} 10%, transparent) 0 40%, transparent 70%);filter:url(#a2bleed)"></div>
            <span style="position:relative;font:7.2rem/1 'A2 Brush';color:${ink};opacity:0.72">疑</span>
          </div>
          <span style="margin-top:0.2rem;font:1.1rem/1 var(--font-song);color:${muted};letter-spacing:0.12em">她在算你右下那块</span>`;
      }
      if (narrow) {
        top.querySelector(".r") && (top.querySelector(".r").style.display = "none");
        top.append(box);
      } else top.after(box);
      return;
    }
    // 复盘（下着时）：这一局的势 + 记事；下完了这一页接着就是一步步复盘
    const vals = [0, 0.05, -0.1, 0.02, 0.18, 0.12, 0.3, 0.22, -0.05, -0.28, -0.2, 0.08, 0.26];
    const W = 330;
    const H = 84;
    const x = (i) => 18 + (i / (vals.length - 1)) * (W - 40);
    const y = (v) => H / 2 - v * (H / 2 - 8) * 1.6;
    const up = [];
    const dn = [];
    vals.forEach((v, i) => {
      const w = 0.7 + 2.2 * (i / (vals.length - 1)) * (0.6 + 0.4 * Math.abs(Math.sin(i * 1.7)));
      up.push(`${x(i)},${y(v) - w}`);
      dn.unshift(`${x(i)},${y(v) + w}`);
    });
    const ev = [["第 1 手", "你下在中间", ""], ["第 4 手", "她说你挂得早了点", ""], ["第 7 手", "你斜着连成三", ""], ["第 9 手", "她压上来，你落了下风", "turn"], ["第 10 手", "你挡住了", ""], ["第 12 手", "你又稍好一点（现在）", "now"]];
    const cur = document.createElement("div");
    cur.style.cssText = `margin:0.4rem 0.2rem 0.6rem;padding:0.6rem 0.6rem 0.5rem;border:1px solid color-mix(in srgb, ${ink} 18%, transparent);border-radius:0.4rem;background:color-mix(in srgb, ${ink} 3%, transparent)`;
    cur.innerHTML = `<div style="display:flex;align-items:baseline;gap:0.6rem"><span style="font:1.25rem/1 var(--font-song);color:${ink}">这一局 · 五子棋 · 对弈 认真</span><span style="margin-left:auto;font:1rem/1 var(--font-song);color:${ver}">下着</span></div>
      <div style="display:flex;align-items:baseline;gap:0.5rem;margin-top:0.5rem"><span style="font:1.6rem/1 var(--font-brush);color:${ink}">势</span><span style="font:1rem/1 var(--font-song);color:${muted}">第 12 手 · 你稍好</span></div>
      <svg width="${W}" height="${H}" style="display:block;overflow:visible">
        <line x1="10" x2="${W - 14}" y1="${H / 2}" y2="${H / 2}" stroke="${muted}" stroke-width="0.8" opacity="0.5"/>
        <polygon points="${up.join(" ")} ${dn.join(" ")}" fill="${ink}" opacity="0.82" filter="url(#a2bleed)"/>
        <circle cx="${x(vals.length - 1)}" cy="${y(vals.at(-1))}" r="4" fill="${ver}"/>
        <circle cx="${x(9)}" cy="${y(vals[9])}" r="8" fill="none" stroke="${ver}" stroke-width="1" opacity="0.6"/>
      </svg>
      <ol style="list-style:none;margin:0.3rem 0 0;padding:0">${ev
        .map(([t, s, k]) => `<li style="font:1.08rem/1.6 var(--font-song);color:${k === "turn" ? ver : ink}"><span style="color:${muted};margin-right:0.6rem;font-size:0.95rem">${t}</span>${s}</li>`)
        .join("")}</ol>
      <div style="margin-top:0.4rem;font:0.95rem/1.4 var(--font-song);color:${muted}">下完了，这一页接着就是一步步复盘（线上点哪一手，棋盘跳到哪一手）；这一局存进「棋录」。</div>`;
    for (const id of ["feed", "askbox", "endcard", "intro", "gopanel", "wager", "album-offer"]) $(id) && ($(id).style.display = "none");
    top.after(cur);
  },
  // —— 第 29 条确认：乙（上沿、侧边栏朱色书法）+ 竖写大字「关主」——
  //   幕名 bossv1-* / bossv2-*（-light / -dark）；方向 t1 0.25 秒砸下 · t2 1.0 秒停住 · t3 1.6 秒化开
  boss2: async ({ name, variant, V, boardR, stR, add, big, seal }) => {
    const ink = V("--text");
    const ver = V("--vermilion");
    // 乙：上沿、侧边栏关主字样朱色书法，她那句书法大字
    const s = document.getElementById("status");
    s.innerHTML = `游历 · 第 6 层 · <span style="color:${ver};font:400 1.9rem/1 var(--font-brush);letter-spacing:0.06em">关主「捉弄」</span>`;
    const pg = document.querySelector("#p-primer");
    pg.querySelectorAll(".lbl").forEach((l) => l.textContent.includes("关主") && (l.style.color = ver));
    const ask = pg.querySelector(".pr-ask");
    if (ask) ask.innerHTML = ask.innerHTML.replace("关主「捉弄」", `<span style="color:${ver}">关主「捉弄」</span>`);
    const lat = [...pg.querySelectorAll(".pr-say")].at(-1);
    if (lat) lat.style.cssText = `font:2.3rem/1.35 "A2 Brush";color:${ink};letter-spacing:0.04em`;
    const head = pg.querySelector(".e");
    if (head) head.style.color = ver;
    // 竖写大字「关主」：0.25 秒从 1.3 倍砸下（淡）、1.0 秒停住、1.6 秒化开（淡、墨洇开、略放大）
    const b = boardR();
    const st = stR();
    const two = name.startsWith("bossv2");
    const sz = b.height * 0.27;
    const cx = b.left + b.width / 2 + (two ? sz * 0.18 : 0);
    const cy = b.top + b.height / 2;
    const k = { t1: { alpha: 0.55, scale: 1.3, dim: 0.1 }, t2: { alpha: 0.95, scale: 1, dim: 0.16 }, t3: { alpha: 0.3, scale: 1.05, dim: 0.05 } }[variant];
    const dim = document.createElement("div");
    dim.style.cssText = `position:absolute;inset:0;background:rgb(30 20 12 / ${k.dim});z-index:4;pointer-events:none`;
    add(dim);
    for (const [ch, dy] of [["关", -0.52], ["主", 0.52]]) {
      const cv = await big(ch, sz, ink, { x: cx, y: cy + dy * sz * k.scale, alpha: k.alpha, scale: k.scale, rot: -2 });
      if (variant === "t3") cv.style.filter = "url(#a2bleed) blur(1.2px)";
    }
    if (two && variant !== "t1") {
      // 关主的名字：一枚朱印「捉弄」，像落款，按在大字左下；化开以后落到盘左上角留着（这一关下完前一直在）
      const sl = seal("捉弄", { size: variant === "t2" ? 2.1 : 1.6, kind: "solid", rot: -4 });
      const left = variant === "t2" ? b.left - st.left + b.width / 2 - sz * 0.72 : b.left - st.left + b.width * 0.035;
      const top = variant === "t2" ? cy - st.top + sz * 0.25 : b.top - st.top + b.height * 0.04;
      sl.style.cssText += `;position:absolute;z-index:7;left:${left}px;top:${top}px`;
      add(sl);
    }
  },
  // —— 第 31 条：上沿整体怎么排（宽、中、窄三种宽度共用；对弈中、带一个提议按钮）——
  bar: ({ variant, $, V }) => {
    const narrow = document.querySelector(".card")?.dataset.layout === "narrow";
    const ink = V("--text");
    const ver = V("--vermilion");
    const muted = V("--muted");
    const edge = V("--edge") || "rgba(0,0,0,.2)";
    const paper = V("--bg-solid") || "#f6f0e3";
    const hide = (...ids) => ids.forEach((id) => $(id) && ($(id).style.display = "none"));
    const btn = (t, extra = "") =>
      `<button type="button" style="font:400 1.3rem/1 var(--font-song);letter-spacing:0.08em;color:${ink};padding:0.55rem 0.9rem;border:1px solid ${edge};border-radius:0.4rem;background:color-mix(in srgb, ${paper} 70%, transparent);white-space:nowrap;${extra}">${t}</button>`;
    const chip = (t) => btn(t, `color:${ver};border-color:${ver};`);
    // 上沿里留下的按钮也放大一点（可点的高度 ≥ 30）
    const roomy = (...ids) => ids.forEach((id) => $(id) && ($(id).style.cssText += ";padding:0.45rem 0.7rem;line-height:1.3"));
    if (variant === "a") {
      // 甲 分两层：上沿只留棋签、状态（窄窗口：棋枰、×）；这一局的操作挪到棋盘下沿那一行（原来写按键提示的地方）
      hide("modeline", "shift", "act1", "act2", "act3");
      const kr = $("keyrow");
      const b = $("board").getBoundingClientRect();
      const kb = kr ? kr.getBoundingClientRect() : null;
      const top = kb && kb.height ? kb.top - 6 : b.bottom + 4;
      if (kr) kr.style.visibility = "hidden";
      const row = document.createElement("div");
      row.dataset.a2act = "";
      row.style.cssText = `position:fixed;left:${b.left}px;width:${b.width}px;top:${top}px;display:flex;align-items:center;gap:0.5rem;z-index:20`;
      row.innerHTML =
        `<button type="button" style="font:1.2rem/1 var(--font-song);color:${muted};letter-spacing:0.06em;padding:0.55rem 0.2rem;background:none;border:none;border-bottom:1px dotted ${muted};white-space:nowrap">${narrow ? "对弈 ▾" : "对弈 · 认真 ▾"}</button>` +
        chip(narrow ? "换全力" : "换成全力以赴") +
        `<span style="flex:1"></span>` +
        btn("悔棋 3") +
        btn("认输") +
        btn("新局");
      document.body.append(row);
    }
    if (variant === "b") {
      // 乙 一枚「局」印：上沿只留最常用的「悔棋」，别的（认输、新局、她的提议、玩法难度）收进印里；有提议时印角一点朱
      hide("shift", "act2", "act3");
      if (narrow) hide("modeline");
      roomy("act1");
      const seal = document.createElement("button");
      seal.type = "button";
      seal.setAttribute("aria-label", "这一局");
      seal.style.cssText = `position:relative;flex:none;width:2.8rem;height:2.8rem;display:grid;place-items:center;border:1.6px solid ${ver};border-radius:0.3rem;color:${ver};font:400 1.7rem/1 "A2 Brush";background:color-mix(in srgb, ${ver} 10%, transparent);rotate:-4deg;padding:0`;
      seal.innerHTML = `局<span style="position:absolute;right:-4px;top:-4px;width:8px;height:8px;border-radius:50%;background:${ver};box-shadow:0 0 0 2px ${paper}"></span>`;
      $("act1").after(seal);
      // 截的是点开以后的样子
      const r = seal.getBoundingClientRect();
      const menu = document.createElement("div");
      menu.style.cssText = `position:fixed;top:${r.bottom + 8}px;left:${Math.max(8, Math.min(r.right - 236, innerWidth - 244))}px;width:236px;padding:0.5rem 0;background:${paper};border:1px solid ${edge};border-radius:0.5rem;box-shadow:0 0.6rem 1.6rem rgb(0 0 0 / 0.14);z-index:30;font:1.3rem/1 var(--font-song);letter-spacing:0.06em`;
      const item = (t, c = ink, sub = "") =>
        `<button type="button" data-a2act style="display:flex;justify-content:space-between;align-items:center;width:100%;padding:0.75rem 1.2rem;color:${c};background:none;border:none;text-align:left;font:inherit">${t}<span style="font-size:1.05rem;color:${muted}">${sub}</span></button>`;
      const sep = `<div style="height:1px;margin:0.3rem 1rem;background:${edge}"></div>`;
      menu.innerHTML = item("她提议：换成全力以赴", ver) + sep + item("认输") + item("新局") + item("玩法 · 难度", ink, "对弈 · 认真");
      document.body.append(menu);
    }
    if (variant === "c" || variant === "cx") {
      // 丙 按场景换：对弈时这一行只放下着的时候用的——悔棋、认输；「新局」和「玩法 · 难度」并成一个（本来都是打开新局笺）；
      // 她的提议不占上沿，进侧边栏她那句话下面（她说的事，在她说话的地方答）
      hide("shift", "act3", "modeline");
      roomy("act1", "act2");
      const nb = document.createElement("button");
      nb.type = "button";
      nb.textContent = narrow || $("bar").getBoundingClientRect().width < 600 ? "新局 ▾" : "新局 · 认真 ▾";
      nb.style.cssText = `flex:none;font:1.2rem/1.3 var(--font-song);color:${muted};letter-spacing:0.06em;padding:0.45rem 0.4rem;border-bottom:1px dotted ${muted}`;
      $("act2").after(nb);
      const lat = document.querySelector("#p-game .e.her.latest");
      if (lat) {
        const o = document.createElement("div");
        o.style.cssText = `display:flex;align-items:center;flex-wrap:wrap;gap:0.6rem;margin:0.3rem 0 0.4rem;font:1.2rem/1.4 var(--font-song);color:${ver}`;
        o.innerHTML = `<span>她提议：下一局换「全力以赴」</span>` + btn("换", `color:${ver};border-color:${ver};padding:0.3rem 0.8rem`) + btn("不换", "padding:0.3rem 0.8rem");
        lat.after(o);
      }
      if (variant === "cx") {
        // 别的场景这一行放什么（示意，盖在棋盘上）
        const b = $("board").getBoundingClientRect();
        const box = document.createElement("div");
        box.style.cssText = `position:fixed;left:${b.left + 20}px;top:${b.top + 50}px;width:${b.width - 40}px;box-sizing:border-box;padding:1.2rem 1.4rem;background:${paper};border:1px solid ${edge};border-radius:0.6rem;box-shadow:0 0.8rem 2rem rgb(0 0 0 / 0.16);z-index:30;font:1.25rem/1.5 var(--font-song);color:${ink}`;
        const strip = (scene, parts) =>
          `<div style="margin:0.9rem 0 0.2rem;font-size:1.1rem;color:${muted}">${scene}</div><div style="display:flex;align-items:center;gap:0.7rem;padding:0.5rem 0.7rem;border:1px dashed ${edge};border-radius:0.4rem;white-space:nowrap">` +
          parts
            .map((x) =>
              x === "|"
                ? `<span style="flex:1"></span>`
                : x.startsWith("!")
                  ? `<span style="color:${ver}">${x.slice(1)}</span>`
                  : x.startsWith("~")
                    ? `<span style="color:${muted}">${x.slice(1)}</span>`
                    : `<span style="padding:0.1rem 0.5rem;border:1px solid ${edge};border-radius:0.3rem">${x}</span>`,
            )
            .join("") +
          `</div>`;
        box.innerHTML =
          `<b style="font:400 1.5rem/1 var(--font-song)">丙：每个场景，这一行只放那个场景用的</b>` +
          strip("对弈 · 指点", ["五", "围", "象", "~第 12 手 · 轮到你", "|", "悔棋", "认输", "~新局 ▾"]) +
          strip("复盘", ["五", "围", "象", "~第 31 / 58 手", "|", "◀", "▶", "回到这一局"]) +
          strip("启蒙 · 残局", ["五", "围", "象", "~第 1 课 · 盘", "|", "重来", "~换玩法 ▾"]) +
          strip("游历", ["五", "围", "象", "~第 6 层 · ", "!关主「捉弄」", "|", "~剩 28 手", "放弃"]) +
          `<p style="margin:0.9rem 0 0;font-size:1.1rem;color:${muted}">她的提议（换一档、让子、出师）都进侧边栏她那句话下面。</p>`;
        document.body.append(box);
      }
    }
  },
};
