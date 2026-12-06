// @ts-check
// 终局大字身后的墨烟（「E4」：大字身后脚本生成、会动的水墨烟，不用贴图）。
// 做法：一张离屏 WebGL 画布（棋盘边长的一半，烟本来就软），片元着色器算「域扭曲」的分形噪声（fBm 套 fBm），
// 像墨滴进水里：一团连着的墨，边上撕出卷曲的丝，中间有浓有淡。形状由每种终局的包络定（JS 每帧按时间算几个数传进去）：
//   ring  胜：先是一圈墨往字里收（收拢），砸下去以后一圈往外炸开、横着更远，越往外越淡、往上飘；
//   rise  负：烟的前沿从棋盘底下往上涨，涨过字底，再整体淡掉；
//   band  和：从字往左右平平地铺开（左右对称：着色器里用 |x|）；
//   trail 认输：沿那一笔的一条细带子往上扬起来。
// 每帧画完 drawImage 到大字层（2d）上、字的下面。时间是 uniform：同一个 t 画出来一样（假时钟录、真时钟播一样）。
// 没有 WebGL（或者编着色器失败）就什么也不画——大字、泼墨照旧，烟只是锦上添花。
//「L4」象棋硝烟（web/feel-haze.js）加了两种包络，同一个着色器：
//   ground 贴地漫开：以一点为心、横着铺得更开的一团，心里先空一点（往外卷）；k = [半径, 横向拉长, 心往哪偏 x, y]（单位：半个画布高）；
//   streak 一溜尘：从 from 到 to 的一条带子，to 那头浓；
//   这两种按画布的宽高比算（不被拉扁），颜色分两层：浓的芯是 color，淡的边是 lit（受光：灯下暖、窗光里灰白）。

const VS = `attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}`;
// 片元着色器（注释写在这里，字符串里不放中文：页面上的字要切进字体子集）：uT 秒；uMode 0 ring 1 rise 2 band 3 trail；
// uK 包络的四个数（ring：内径、外径、竖向压扁、往上飘；rise：前沿 y、淡开厚度、往上漂；band：|x| 铺到哪、带子半高；trail：露到哪、半高、往上扬）；
// q、r 两层域扭曲让墨顺着流场卷，w 把包络的边撕开；最后一层淡的洇开 + 一层浓的芯。
// uMode 4 ground（uK：半径、横向拉长、心偏 x、y）、5 streak（uK：起点、终点；uK2.x 半宽）；uAsp 宽高比（只这两种用）；
// uLitK > 0 时淡的边换成 uLit 的颜色（受光的那一层）。
const FS = `precision highp float;
varying vec2 v;
uniform float uT;
uniform int uMode;     // 0 ring 1 rise 2 band 3 trail 4 ground 5 streak
uniform vec4 uK;
uniform vec4 uK2;
uniform vec3 uCol;
uniform vec3 uLit;
uniform float uLitK;
uniform float uAsp;
uniform float uAlpha;
uniform vec2 uC;
uniform float uSeed;

float hash(vec2 p){p=fract(p*vec2(123.34,456.21)+uSeed);p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}
const mat2 M=mat2(1.6,1.2,-1.2,1.6);
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*noise(p);p=M*p;a*=.5;}return s;}

void main(){
  vec2 p=v-uC;
  if(uMode>=4)p.x*=uAsp;
  float t=uT;

  vec2 q=vec2(fbm(p*2.2+vec2(0.,t*.35)),fbm(p*2.2+vec2(5.2,1.3)-vec2(t*.25,0.)));
  vec2 r=vec2(fbm(p*2.2+3.6*q+vec2(1.7,9.2)+t*.4),fbm(p*2.2+3.6*q+vec2(8.3,2.8)-t*.3));
  float f=fbm(p*2.6+3.2*r);
  vec2 w=(r-.5)*.55;
  float env=0.;
  if(uMode==0){

    vec2 e=(p+w)/vec2(1.,uK.z); e.y-=uK.w;
    float d=length(e);
    env=smoothstep(uK.x-.18,uK.x+.12,d)*(1.-smoothstep(uK.y-.25,uK.y+.05,d));
    env*=1.-.55*smoothstep(.2,1.4,d);
  } else if(uMode==1){

    float y=p.y+w.y*1.4-uK.z;
    env=1.-smoothstep(uK.x-uK.y,uK.x+.08,y);
    env*=.55+.45*smoothstep(-1.3,-.2,y);
  } else if(uMode==2){

    vec2 s=vec2(abs(p.x),p.y)+w*vec2(1.,.6);
    env=(1.-smoothstep(uK.x-.3,uK.x+.02,s.x))*exp(-pow(s.y/uK.y,2.));
    env*=smoothstep(.0,.25,s.x)*.6+.4;
  } else if(uMode==4){

    vec2 e=(p+w*.9-uK.zw)/vec2(uK.y,1.);
    float d=length(e);
    env=1.-smoothstep(uK.x*.45,uK.x,d);
    env*=.5+.5*smoothstep(0.,uK.x*.55,d);
  } else if(uMode==5){

    vec2 pa=p+w*.5-uK.xy,ba=uK.zw-uK.xy;
    float h=clamp(dot(pa,ba)/max(dot(ba,ba),1e-5),0.,1.);
    env=exp(-pow(length(pa-ba*h)/uK2.x,2.))*(.35+.65*h);
  } else {

    vec2 s=p+w*vec2(.6,.9);
    float yy=s.y-uK.z*(.6+.4*fbm(p*3.+t));
    env=(1.-smoothstep(uK.x-.25,uK.x,s.x))*exp(-pow(max(yy,-yy*2.)/uK.y,2.));
  }

  float d=env*(.35+.95*f);
  float wash=smoothstep(.18,.55,d);
  float core=smoothstep(.5,.85,d)*(.6+.4*r.x);
  float a=clamp(wash*.55+core*.6,0.,1.)*uAlpha;
  vec3 col=uLitK>0.?mix(uLit,uCol,clamp(core*1.3,0.,1.)):uCol;
  gl_FragColor=vec4(col*a,a);
}`;

let gl = null;
let cv = null;
let prog = null;
let U = null;
let broken = false;
/** 正在后台编的（prepareSmoke）：KHR_parallel_shader_compile 的扩展；编完 done() 才取 uniform。 */
let ext = null;
let linked = false;

/** 建 context、交着色器去编、链接（不问结果：问了就要等它编完）。 */
function start() {
  cv = document.createElement("canvas");
  gl = cv.getContext("webgl", { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
  if (!gl) throw new Error("no webgl");
  ext = gl.getExtension("KHR_parallel_shader_compile");
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
}

/** 编完了：查结果（没编完会在这里等）、取 attribute / uniform。 */
function done() {
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link");
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(prog, "a");
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  U = Object.fromEntries(["uT", "uMode", "uK", "uK2", "uCol", "uLit", "uLitK", "uAsp", "uAlpha", "uC", "uSeed"].map((n) => [n, gl.getUniformLocation(prog, n)]));
  linked = true;
}

function fail() {
  broken = true;
  gl = null;
  linked = false;
}

function init() {
  if (linked) return true;
  if (broken || typeof document === "undefined") return false;
  try {
    if (!gl) start();
    done();
    return true;
  } catch {
    fail();
    return false;
  }
}

/**
 * 先把烟的着色器编好（docs/board-games-ui.md「落子不卡」）：第一次将军、第一次终局时当场编要几百毫秒，整页停住。
 * 闲着时叫：第一次交去编（有 KHR_parallel_shader_compile 时在后台编，不等）；以后每次问一下编完没有（不等），编完了收尾。
 * 回 true 表示好了（或者没有 WebGL、编不过——那就什么也不用做了）。
 */
export function prepareSmoke() {
  if (linked || broken || typeof document === "undefined") return true;
  try {
    if (!gl) {
      start();
      if (ext) return false;
    } else if (ext && !gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR)) return false;
    done();
    return true;
  } catch {
    fail();
    return true;
  }
}

/** 着色器编好了没有（测试看）。 */
export const smokeReady = () => linked;

const rgbCache = new Map();
/** CSS 颜色 → [r, g, b]（0–1）；已经是 [r, g, b] 的照用。 */
function rgbOf(color) {
  if (Array.isArray(color)) return color;
  const hit = rgbCache.get(color);
  if (hit) return hit;
  let out = [0.15, 0.13, 0.1];
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    // 拿不到 2d 上下文时下一行就抛，落进 catch 用默认色
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext("2d", { willReadFrequently: true }));
    g.fillStyle = color;
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    out = [d[0] / 255, d[1] / 255, d[2] / 255];
  } catch {
    /* 退回墨色 */
  }
  rgbCache.set(color, out);
  return out;
}

export const SMOKE_MODES = Object.freeze({ ring: 0, rise: 1, band: 2, trail: 3, ground: 4, streak: 5 });

/**
 * 画一帧墨烟到 g（大字层的 2d）上，盖住整个 W × H。
 * o：{ mode, t（毫秒）, k: [4 个数], color, alpha, cx, cy（中心，像素）, seed }；：lit（受光的那层颜色，CSS 或 [r, g, b]）、
 *   from、to（streak 的两头，像素）、width（streak 的半宽，像素）
 * 返回 false = 没有 WebGL，没画。
 */
export function drawSmoke(g, W, H, o) {
  if (!o.color || o.alpha <= 0.003 || !init()) return false;
  const res = Math.max(96, Math.round(Math.min(W, H) * 0.5));
  if (cv.width !== res || cv.height !== res) {
    cv.width = cv.height = res;
    gl.viewport(0, 0, res, res);
  }
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform1f(U.uT, o.t / 1000);
  gl.uniform1i(U.uMode, SMOKE_MODES[o.mode] ?? 0);
  const asp = W / H;
  // 像素 → 着色器里的坐标（以 cx、cy 为原点，x 乘过宽高比，单位是半个画布高）
  const rel = ([x, y]) => [((x - o.cx) / W) * 2 * asp, -((y - o.cy) / H) * 2];
  gl.uniform4f(U.uK, ...(o.mode === "streak" ? [...rel(o.from), ...rel(o.to)] : o.k));
  gl.uniform4f(U.uK2, o.mode === "streak" ? ((o.width ?? 10) / H) * 2 : 0, 0, 0, 0);
  gl.uniform1f(U.uAsp, asp);
  gl.uniform3f(U.uCol, ...rgbOf(o.color));
  gl.uniform3f(U.uLit, ...(o.lit ? rgbOf(o.lit) : [0, 0, 0]));
  gl.uniform1f(U.uLitK, o.lit ? 1 : 0);
  gl.uniform1f(U.uAlpha, Math.min(1, o.alpha));
  gl.uniform2f(U.uC, (o.cx / W) * 2 - 1, 1 - (o.cy / H) * 2);
  gl.uniform1f(U.uSeed, o.seed ?? 0.37);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  g.save();
  g.imageSmoothingEnabled = true;
  g.drawImage(cv, 0, 0, W, H);
  g.restore();
  return true;
}
