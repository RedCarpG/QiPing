// @ts-check
// 「环境」环境声（docs/board-games/gufeng-refs.md §3）：屋外什么天、什么时辰，就有什么声音。整页一个，main.js 建。
// 声音本身怎么合成在 web/sound-synth.js（BEDS 一直响的底、VOICES 里稀疏的那几声）；AudioContext 和总出口借声音层的（web/sound.js 的 graph()）。
// 规矩：
//   - 和光同一个来源：o.sky() 回 { phase, weather, kind }（main.js 接 lighting.liveSky()），所以调试页指定的光和天气声音也跟着；
//     不看光影那一项设置（光影关了外面照样下雨）。没有天气权限、没设城市时 weather 是晴：只按钟分昼夜，不下雨。
//   - 声音总开关关着、设置「环境」关着、没手势过、窗口藏起来、宿主暂停：什么都不响，定时器也都撤掉（声音层 onChange 时再看）。
//   - 曲（背景音乐）关着时只留雨（雨幕、滴水、雷）：鸟、炭火、虫、更鼓、风、雪单独响显得突兀，跟曲一起开、一起关；雨是连着的一片，
//     单独听也成立。看的是曲那一项设置，两首之间空的那几秒不算关，环境照响。
//   - 换了天、换了昼夜：旧的底 FADE 秒淡出、新的同时淡入（比光的 2 秒长一点）。
//   - 往窗那一边偏：窗光从左上来（feel-lighting 的 dir），屋外的声音声像偏左；远的（更鼓、远雷）偏得少一点；炭火在屋里画面左边
//     （和光照层夜里的火光同一处，web/feel-flame.js），也偏左，比窗外近一点、偏得少一点。
//   - 炭火噼啪响一声时叫 o.onCrackle（光照层的火光跟着亮一下）。
//   - 稀疏的声音（滴水、鸟、夜鸟、炭火噼啪、不跟闪电的雷、整点的更鼓）用定时器排（o.timer，测试给假的）。白天的鸟是一阵一阵的：
//     一阵（sound-synth.js 的 birdBout：十几二十秒里两到五声，一两种鸟）叫完，静 1–4 分钟再来一阵。雷雨时光照层在闪电就跟它：
//     闪电亮起（thunder()）后 THUNDER_LAG 秒雷声到；光照层不闪（没显卡、动效关、光影关）就自己按 AMBIENT_GAPS.thunder 排。
//   - 整体响度在一级 AMBIENT_LEVEL 上（sound-synth.js），接在声音层的「底」上：打开菜单时和曲一起压低。落子时不压它（响度本来就低很多）。
//   - 屋外的声音都隔着窗和墙（wallOf：高处吃掉大半）；炭火、噼啪在屋里，不隔。

import { AMBIENT_GAPS, AMBIENT_LEVEL, BEDS, NIGHT_BIRDS, THUNDER_LAG, VOICES, birdBout, wallOf } from "./sound-synth.js";
import { untilChange } from "./feel-lighting.js";
import { seasonOf } from "./feel-flame.js";

export { seasonOf };

/** 换天、换昼夜时交叉淡变多久（秒）。 */
export const FADE = 4;
/** 藏起来、暂停、关掉时多快收住（秒）。 */
export const CUT = 0.06;
/** 声像（−1 左 … 1 右）：屋外的偏窗那一边（左），远的偏得少，屋里的炭火在左边那一处火光那里。 */
export const PAN = Object.freeze({ out: -0.4, far: -0.2, room: -0.3 });
/** phase 过了这个数算夜里（虫、炭火、更鼓）；没过算白天（鸟）。 */
export const NIGHT_FROM = 0.5;

/** @typedef {{ phase: number, weather: string, kind?: string | null, wind?: number }} Sky */
/** @typedef {{ lat: number, lon: number } | null} Place */

/** 风多大（米/秒）起有风声、鸟不出来。 */
export const GALE_SOUND = 8;

/** 曲关着时还留着的：雨和跟着雨来的。 */
const isRain = (name) => name.startsWith("rain:") || name === "drip" || name === "thunder";

/**
 * 现在该有哪些声音（纯函数）。回：
 *   beds：一直响的底，名字是「种类」或「rain:档」——rain:light 小雨 / rain:rain 雨 / rain:storm 雷雨、wind、snow、insects、fire；
 *   sparse：稀疏的几声里现在排哪几种（drip、thunder、bird 白天一阵一阵的鸟、nightbird 夜里的鸟、crackle）；
 *   曲关着（music 是 false）时只剩雨那几样；
 *   level：雨的哪一档（没下雨 null）；night：夜里吗（整点敲更鼓）。
 * @param {{ sky: Sky | null, date: Date, place?: Place, music?: boolean }} o
 */
export function ambientOf({ sky, date, place = null, music = true }) {
  /** @type {string[]} */
  const beds = [];
  /** @type {string[]} */
  const sparse = [];
  if (!sky) return { beds, sparse, level: null, night: false };
  const night = sky.phase >= NIGHT_FROM;
  const w = sky.weather;
  /** @type {"light" | "rain" | "storm" | null} */
  const level = w === "storm" ? "storm" : w === "rain" ? (sky.kind === "drizzle" ? "light" : "rain") : null;
  if (level) {
    beds.push(`rain:${level}`);
    sparse.push("drip");
    if (level === "storm") sparse.push("thunder");
  } else if (w === "cloudy") beds.push("wind");
  else if (w === "snow") beds.push("snow");
  // 刮大风（sky.wind，米/秒；调试窗口、游历的「大风」）：叠在哪种天上都有风声，鸟不出来
  const gale = (sky.wind ?? 0) >= GALE_SOUND;
  if (gale && !beds.includes("wind")) beds.push("wind");
  if (night) {
    if (seasonOf(date, place) === "cold") {
      beds.push("fire");
      sparse.push("crackle");
    } else if (w === "clear" || w === "cloudy") beds.push("insects");
    // 夜里的鸟：不下雨不下雪的夜
    if ((w === "clear" || w === "cloudy") && !gale) sparse.push("nightbird");
  } else if (w === "clear" && !gale) sparse.push("bird");
  if (!music) return { beds: beds.filter(isRain), sparse: sparse.filter(isRain), level, night };
  return { beds, sparse, level, night };
}

/** 离下一个整点还有多少毫秒。 */
export const untilHour = (date) => 3600_000 - (date.getTime() % 3600_000);

/**
 * @param {{
 *   sound: { graph: () => { ctx: any, input: any, bed?: any } | null, onChange: (f: () => void) => unknown },
 *   sky: () => Sky | null, place?: () => Place, flashing?: () => boolean, journey?: () => boolean, music?: () => boolean,
 *   now?: () => Date, timer?: (f: () => void, ms: number) => any, clearTimer?: (id: any) => void, random?: () => number,
 *   onCrackle?: () => void,
 * }} o
 */
export function createAmbient(o) {
  const now = o.now ?? (() => new Date());
  const timer = o.timer ?? ((f, ms) => setTimeout(f, ms));
  const clearTimer = o.clearTimer ?? ((id) => clearTimeout(id));
  const rnd = o.random ?? Math.random;
  const placeOf = o.place ?? (() => null);
  /** 曲开着吗（没接就当开着）。 */
  const musicOn = () => o.music?.() !== false;
  /** 上一次对的时候曲开着吗：刚关掉的那一次，跟曲一样马上收。 */
  let hadMusic = true;
  let enabled = true;
  /** 正在响的底：名字 → { fade（淡入淡出的那一条）, h（stop 的把手）} */
  /** @type {Map<string, { fade: any, h: { stop(at: number): void } }>} */
  const beds = new Map();
  /** 稀疏的几声各自的定时器。 */
  /** @type {Map<string, any>} */
  const sparse = new Map();
  let clockT = 0;
  let hourT = 0;
  let lagT = 0;
  /** 正在叫的那一阵鸟：还没响的那几声的定时器。 */
  /** @type {Set<any>} */
  const bout = new Set();
  let want = ambientOf({ sky: null, date: now() });
  /** 测试看：一共起过几条底、响过哪些稀疏的声（最近 40 个）。 */
  let started = 0;
  /** @type {string[]} */
  let played = [];

  /** 整个「环境」的那一级响度（接「底」）；AudioContext 换了就重建。 */
  let level = null;
  function levelFor(g) {
    if (level && level.ctx === g.ctx) return level.node;
    const node = g.ctx.createGain();
    node.gain.value = AMBIENT_LEVEL;
    // 接在声音层的「底」上（打开菜单时会被压低、压沉），老的 graph() 没有 bed 时接总出口
    node.connect(g.bed ?? g.input);
    level = { ctx: g.ctx, node };
    return node;
  }
  /** 一条声像偏好的出口（接到「环境」那一级响度）；没有 StereoPanner 的环境直接接。 */
  /** 屋外的（inside 不是 true）再隔一道窗和墙（sound-synth.js 的 wallOf）。 */
  function panned(g, pan, inside = false) {
    let to = levelFor(g);
    if (typeof g.ctx.createStereoPanner === "function") {
      const p = g.ctx.createStereoPanner();
      p.pan.setValueAtTime(pan, g.ctx.currentTime);
      p.connect(to);
      to = p;
    }
    return inside ? to : wallOf(g.ctx, to);
  }
  const off = (node) => {
    try {
      node.disconnect();
    } catch {
      /* 已经断开了 */
    }
  };

  function startBed(g, name) {
    const [kind, level] = name.split(":");
    const make = /** @type {any} */ (BEDS)[kind];
    if (!make) return;
    const t = g.ctx.currentTime;
    const fade = g.ctx.createGain();
    fade.gain.value = 0;
    fade.gain.setValueAtTime(0, t);
    fade.gain.linearRampToValueAtTime(1, t + FADE);
    fade.connect(panned(g, kind === "fire" ? PAN.room : PAN.out, kind === "fire"));
    let h;
    try {
      h = make(g.ctx, fade, t + 0.01, { rng: rnd, level });
    } catch {
      off(fade);
      return;
    }
    beds.set(name, { fade, h });
    started++;
  }
  /** 一条底收掉：secs 秒淡到 0，再停声源、断开。 */
  function endBed(name, ctx, secs) {
    const b = beds.get(name);
    if (!b) return;
    beds.delete(name);
    const t = ctx.currentTime;
    try {
      b.fade.gain.cancelScheduledValues(t);
      b.fade.gain.setValueAtTime(b.fade.gain.value, t);
      b.fade.gain.linearRampToValueAtTime(0, t + secs);
    } catch {
      /* 假的 ctx 可能没有这些 */
    }
    b.h.stop(t + secs + 0.05);
    timer(() => off(b.fade), secs * 1000 + 200);
  }

  /** 响一声稀疏的。 */
  function play(kind, opts = {}) {
    const g = enabled ? o.sound.graph() : null;
    const v = /** @type {any} */ (VOICES)[kind];
    if (!g || !v) return false;
    const bus = g.ctx.createGain();
    bus.gain.value = 1;
    bus.connect(panned(g, kind === "crackle" ? PAN.room : kind === "thunder" || kind === "watch" ? PAN.far : PAN.out, kind === "crackle"));
    const t = g.ctx.currentTime + 0.02;
    let end = t + 2;
    try {
      end = v(g.ctx, bus, t, { rng: rnd, ...opts }) ?? end;
    } catch {
      off(bus);
      return false;
    }
    live.add(bus);
    timer(
      () => {
        live.delete(bus);
        off(bus);
      },
      (end - t) * 1000 + 1500,
    );
    played.push(kind);
    if (kind === "crackle") {
      try {
        o.onCrackle?.();
      } catch {
        /* 光那一边出错不能连累声音 */
      }
    }
    if (played.length > 40) played = played.slice(-40);
    return true;
  }
  /** 正在响的稀疏的声（藏起来、暂停时马上断开）。 */
  /** @type {Set<any>} */
  const live = new Set();

  const gapOf = (kind) => {
    const g = kind === "drip" ? AMBIENT_GAPS.drip[want.level ?? "rain"] : /** @type {any} */ (AMBIENT_GAPS)[kind];
    return (g[0] + rnd() * (g[1] - g[0])) * 1000;
  };
  /** 白天的一阵鸟：照 birdBout 排的那几声各起一个定时器；回这一阵多长（毫秒）。 */
  function startBout() {
    const plan = birdBout(rnd);
    for (const b of plan) {
      const id = timer(() => {
        bout.delete(id);
        if (want.sparse.includes("bird")) play("bird", { kind: b.kind });
      }, b.at * 1000);
      bout.add(id);
    }
    return plan[plan.length - 1].at * 1000;
  }
  function fire(kind) {
    if (kind === "bird") return startBout();
    // 夜里的鸟（现在只有猫头鹰）
    if (kind === "nightbird") play("bird", { kind: NIGHT_BIRDS[Math.floor(rnd() * NIGHT_BIRDS.length) % NIGHT_BIRDS.length] });
    // 雷：光照层自己在闪电时跟它（thunder()），这里不响
    // 小雨的点也轻一点
    else if (!(kind === "thunder" && o.flashing?.())) play(kind, kind === "drip" && want.level === "light" ? { gain: 0.7 } : {});
    return 0;
  }
  /** first：刚开始排（刚开窗、天刚晴）时鸟不等那么久，四分之一的间隔就来第一阵。 */
  function arm(kind, extra = 0, first = false) {
    sparse.set(
      kind,
      timer(
        () => {
          sparse.delete(kind);
          if (!want.sparse.includes(kind)) return;
          arm(kind, fire(kind));
        },
        extra + gapOf(kind) * (first && kind === "bird" ? 0.25 : 1),
      ),
    );
  }
  function disarm(kind) {
    const id = sparse.get(kind);
    if (id) clearTimer(id);
    sparse.delete(kind);
  }

  /** 全收掉（关了、藏了、暂停了）：底很快淡掉，定时器都撤。 */
  function quiet(ctx) {
    for (const k of [...sparse.keys()]) disarm(k);
    for (const id of bout) clearTimer(id);
    bout.clear();
    for (const id of [clockT, hourT, lagT]) if (id) clearTimer(id);
    clockT = hourT = lagT = 0;
    if (ctx) for (const name of [...beds.keys()]) endBed(name, ctx, CUT);
    else beds.clear();
    for (const bus of live) off(bus);
    live.clear();
  }

  /** @type {any} */
  let lastCtx = null;
  /** 对一遍：现在该有什么、正在响什么，差的补上、多的收掉。 */
  function sync() {
    const g = enabled ? o.sound.graph() : null;
    if (!g) {
      quiet(lastCtx);
      return;
    }
    lastCtx = g.ctx;
    const date = now();
    const place = placeOf();
    const withMusic = musicOn();
    const secs = hadMusic && !withMusic ? CUT : FADE;
    hadMusic = withMusic;
    want = ambientOf({ sky: o.sky(), date, place, music: withMusic });
    for (const name of [...beds.keys()]) if (!want.beds.includes(name)) endBed(name, g.ctx, secs);
    for (const name of want.beds) if (!beds.has(name)) startBed(g, name);
    for (const k of [...sparse.keys()]) if (!want.sparse.includes(k)) disarm(k);
    for (const k of want.sparse) if (!sparse.has(k)) arm(k, 0, true);
    // 钟：昼夜下一次变时再对一遍（光影不是「跟着时间天气」时光照层自己不看钟）；整点敲更鼓
    if (clockT) clearTimer(clockT);
    clockT = timer(() => {
      clockT = 0;
      sync();
    }, untilChange(date, place));
    if (!hourT)
      hourT = timer(() => {
        hourT = 0;
        // 游历里的时辰是那一层的，不是真的钟：不敲（gufeng-refs §3）
        if (want.night && musicOn() && !o.journey?.()) play("watch");
        sync();
      }, untilHour(date) + 50);
  }

  o.sound.onChange(sync);

  return {
    sync,
    /** 设置「环境」开 / 关。 */
    setEnabled(v) {
      enabled = v !== false;
      sync();
    },
    /** 窗外的鸟落在树上（光照层的 onBird）：白天叫一两声麻雀。 */
    chirp() {
      if (want.night || !musicOn()) return;
      play("bird", { kind: "chirp" });
    },
    /** 光照层闪电亮起那一下叫：THUNDER_LAG 秒以后雷声到。 */
    thunder() {
      if (lagT || !want.sparse.includes("thunder")) return;
      lagT = timer(() => {
        lagT = 0;
        if (want.sparse.includes("thunder")) play("thunder");
      }, THUNDER_LAG * 1000);
    },
    /** 测试看：开没开、正在响哪几条底、排着哪几种稀疏的、一共起过几条底、响过哪些。 */
    state: () => ({ enabled, beds: [...beds.keys()], sparse: [...sparse.keys()], started, played: played.slice(), want: { ...want }, hour: !!hourT, clock: !!clockT }),
    dispose() {
      enabled = false;
      quiet(lastCtx);
    },
  };
}
