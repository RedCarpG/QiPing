// @ts-check
// 开局的墨雾。
// 过渡要平滑：雾和棋盘的分割线不能太明显。
// 整个小窗先盖着一层会卷的墨雾（浓淡不匀），从中间先透、整层一起变薄，雾里浓的地方最后散；没有硬边、不成圈。
// 雾透开时窗中间浮出一个墨色书法「请」，最浓以后化开。每开一局（对弈、指点）都播；「再来一局」收了子、象棋归位的不播（收子、摆子、归位就是开场），启蒙、残局、游历不播。
// 做法同 web/feel-smoke.js：一张离屏 WebGL 画布（窗口的一半大，雾本来就软），片元着色器算域扭曲的分形噪声；
// 时间、进度是 uniform，同一个 t 画出来一样（假时钟录、真时钟播一样）。
// 动效「少」：没有雾，一层纸色淡出、「请」淡入淡出（短）；「关」：不播。没有 WebGL、软件渲染：同「少」。
// 播的时候点一下、按个键就收（跳到最后）。
// 层上的标记用 data-rite（不用 data-mode：main.js 把带 data-mode 的都当玩法按钮，会去改它的 hidden、aria-checked）。

const VS = `attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}`;
// uT 秒（雾流动），uP 进度 0–1，uAsp 宽高比，uPaper 底色，uInk 墨色，uDark 深色主题（墨淡一点）。
// q、r 两层域扭曲让雾顺着流场卷；d 是离中间多远（被噪声撕开），soft 是很宽的一段渐变（没有边）；thin 让整层一起变薄。
const FS = `precision highp float;
varying vec2 v;
uniform float uT;
uniform float uP;
uniform float uAsp;
uniform vec3 uPaper;
uniform vec3 uInk;
uniform float uDark;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}
const mat2 M=mat2(1.6,1.2,-1.2,1.6);
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*noise(p);p=M*p;a*=.5;}return s;}
void main(){
  vec2 p=vec2(v.x*uAsp,v.y);
  float t=uT;
  vec2 q=vec2(fbm(p*1.3+vec2(0.,t*.12)),fbm(p*1.3+vec2(5.2,1.3)-vec2(t*.1,0.)));
  vec2 r=vec2(fbm(p*1.3+3.2*q+vec2(1.7,9.2)+t*.15),fbm(p*1.3+3.2*q+vec2(8.3,2.8)-t*.12));
  float f=fbm(p*1.1+2.2*r);
  float d=length(p)+(r.x-.5)*.6+(f-.5)*.35;
  float R=uP*2.3-.35;
  float dens=smoothstep(.2,.95,f*1.25+.15*length(q));
  float soft=smoothstep(R-.35,R+.65,d);
  float thin=1.-smoothstep(.35,1.,uP);
  float cover=soft*mix(.55,1.,dens)*mix(1.,thin,smoothstep(.2,.7,uP));
  float wet=soft*(1.-soft)*4.*dens*.35*(1.-uP);
  vec3 col=mix(uPaper,uInk,clamp(dens*(uDark>.5?.42:.58)+wet,0.,1.));
  float a=clamp(cover+wet*.3,0.,1.);
  a=max(a,(1.-smoothstep(.06,.12,uP))*(.96+.04*dens));
  gl_FragColor=vec4(col*a,a);
}`;

/** 雾多长（毫秒）；「请」从第几成起浓、第几成最浓（之后化开到雾散完）。 */
export const OPEN_MS = 1500;
export const OPEN_LESS_MS = 600;
export const QING_IN = 0.2;
export const QING_PEAK = 0.48;

/** 进度 p（0–1）时「请」的不透明度（0–1）和放大、化开（px 模糊，按字高的比例）。纯函数，测试用。 */
export function qingAt(p) {
  const k = p < QING_IN ? 0 : p < QING_PEAK ? (p - QING_IN) / (QING_PEAK - QING_IN) : Math.max(0, 1 - (p - QING_PEAK) / (1 - QING_PEAK));
  return { alpha: 0.78 * k, scale: 0.96 + 0.08 * p, blur: p > 0.6 ? (p - 0.6) * 0.05 : 0 };
}

/** 「少」的那一版：纸色从实到无、「请」淡入淡出。 */
export function lessAt(p) {
  return { veil: Math.max(0, 1 - p / 0.7), qing: 0.6 * Math.max(0, p < 0.35 ? p / 0.35 : 1 - (p - 0.35) / 0.65) };
}

const parseRgb = (s, fb) => {
  const m = String(s).match(/(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)/);
  return m ? [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255] : fb;
};

/**
 * 建开局的墨雾层：host 是盖满窗口的那一层（#open-rite），里面一张画布、一个「请」。
 * @param {{ host: HTMLElement, motion: () => string, dark: () => boolean, paper: () => string, glOk?: (gl: WebGLRenderingContext) => boolean }} o
 */
export function createOpening({ host, motion, dark, paper, glOk = () => true }) {
  // 这一层里写死了一张画布和「请」（index.html）
  const cv = /** @type {HTMLCanvasElement} */ (host.querySelector("canvas"));
  const qing = /** @type {HTMLElement} */ (host.querySelector(".rite-qing"));
  let gl = null;
  let prog = null;
  let tried = false;
  let raf = 0;
  let t0 = 0;
  let mode = null;
  let done = null;
  const u = {};

  function setupGl() {
    if (tried) return !!prog;
    tried = true;
    try {
      gl = cv.getContext("webgl", { premultipliedAlpha: true, alpha: true, antialias: false });
      if (!gl || !glOk(gl)) return false;
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
        return s;
      };
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("link");
      gl.useProgram(p);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(p, "a");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      for (const n of ["uT", "uP", "uAsp", "uPaper", "uInk", "uDark"]) u[n] = gl.getUniformLocation(p, n);
      prog = p;
      return true;
    } catch {
      prog = null;
      return false;
    }
  }

  function drawGl(p) {
    const W = host.clientWidth || innerWidth;
    const H = host.clientHeight || innerHeight;
    const w = Math.max(2, Math.round(W / 2));
    const h = Math.max(2, Math.round(H / 2));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const dk = dark();
    gl.viewport(0, 0, w, h);
    gl.uniform1f(u.uT, 3 + p * (OPEN_MS / 1000) * 4);
    gl.uniform1f(u.uP, p);
    gl.uniform1f(u.uAsp, W / H);
    gl.uniform3fv(u.uPaper, parseRgb(paper(), dk ? [0.15, 0.115, 0.085] : [0.955, 0.92, 0.85]));
    gl.uniform3fv(u.uInk, dk ? [0.62, 0.58, 0.52] : [0.13, 0.11, 0.1]);
    gl.uniform1f(u.uDark, dk ? 1 : 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function paint(p) {
    const H = host.clientHeight || innerHeight;
    if (mode === "mist") {
      drawGl(p);
      const q = qingAt(p);
      qing.style.opacity = String(q.alpha);
      qing.style.transform = `translate(-50%, -50%) scale(${q.scale.toFixed(4)})`;
      qing.style.filter = q.blur ? `blur(${(q.blur * H).toFixed(1)}px)` : "";
    } else {
      const l = lessAt(p);
      host.style.setProperty("--rite-veil", l.veil.toFixed(3));
      qing.style.opacity = String(l.qing);
      qing.style.transform = "translate(-50%, -50%)";
      qing.style.filter = "";
    }
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    host.hidden = true;
    host.dataset.rite = "";
    const d = done;
    done = null;
    mode = null;
    d?.();
  }

  function frame() {
    const ms = mode === "mist" ? OPEN_MS : OPEN_LESS_MS;
    const p = Math.min(1, (performance.now() - t0) / ms);
    paint(p);
    if (p >= 1) return stop();
    raf = requestAnimationFrame(frame);
  }

  return {
    /** 播一遍；onDone 播完（或被跳过）时叫。动效「关」不播，马上叫 onDone。回这一遍是哪种（"mist" / "less" / null）。 */
    play(onDone) {
      if (mode) stop();
      const m = motion();
      if (m === "off") {
        onDone?.();
        return null;
      }
      mode = m === "normal" && setupGl() ? "mist" : "less";
      done = onDone ?? null;
      host.dataset.rite = mode;
      host.hidden = false;
      t0 = performance.now();
      paint(0);
      raf = requestAnimationFrame(frame);
      return mode;
    },
    /** 跳到最后（点一下、按个键、开了别的） */
    finish() {
      if (mode) stop();
    },
    live: () => !!mode,
    mode: () => mode,
  };
}
