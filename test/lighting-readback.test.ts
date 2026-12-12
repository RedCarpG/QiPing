// 光照层的读回（web/feel-lighting.js 的 createGl().readAsync）：有 WebGL2 时读进像素缓冲、插栅栏，
// 隔几毫秒看一眼，显卡做完、动静也停了才取；没有 WebGL2 当场读。用假的 gl 和假的定时器，不开浏览器。
import { describe, expect, it } from "vitest";
import { ASYNC_POLL, createGl } from "../web/feel-lighting.js";

const C = {
  PIXEL_PACK_BUFFER: 0x88eb,
  STREAM_READ: 0x88e1,
  SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
  TIMEOUT_EXPIRED: 0x911b,
  CONDITION_SATISFIED: 0x911c,
  ALREADY_SIGNALED: 0x911a,
  RGBA: 0x1908,
  UNSIGNED_BYTE: 0x1401,
};

/** 假的 gl：没写到的方法都是空的，记下读回、取数的次数。gl2 = false 时没有栅栏、像素缓冲。 */
function fakeGl({ gl2 = true, doneAfter = 0 } = {}) {
  const log = { readPixels: 0, readInto: 0, fetched: 0, waits: 0 };
  const base: Record<string, unknown> = {
    ...C,
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getParameter: () => "fake",
    getExtension: () => null,
    getSupportedExtensions: () => [],
    isContextLost: () => false,
    createBuffer: () => ({}),
    createShader: () => ({}),
    createProgram: () => ({}),
    createTexture: () => ({}),
    createFramebuffer: () => ({}),
    getUniformLocation: () => ({}),
    getAttribLocation: () => 0,
    readPixels: (_x: number, _y: number, _w: number, _h: number, _f: number, _t: number, dst: unknown) => {
      if (typeof dst === "number") log.readInto++;
      else {
        log.readPixels++;
        (dst as Uint8Array).fill(7);
      }
    },
  };
  if (gl2) {
    Object.assign(base, {
      fenceSync: () => ({}),
      deleteSync: () => {},
      clientWaitSync: () => (log.waits++ >= doneAfter ? C.CONDITION_SATISFIED : C.TIMEOUT_EXPIRED),
      getBufferSubData: (_t: number, _o: number, dst: Uint8Array) => {
        log.fetched++;
        dst.fill(9);
      },
    });
  }
  const only2 = new Set(["fenceSync", "deleteSync", "clientWaitSync", "getBufferSubData", "PIXEL_PACK_BUFFER"]);
  if (!gl2) delete base.PIXEL_PACK_BUFFER;
  const gl = new Proxy(base, {
    get: (o, k) => (k in o ? o[k as string] : typeof k !== "string" || only2.has(k) ? undefined : /^[A-Z_0-9]+$/.test(k) ? 1 : () => {}),
  });
  return { gl, log };
}

/** 假的定时器：排着的一个个手动放。 */
function fakeTimer() {
  const q: (() => void)[] = [];
  return { timer: (f: () => void) => void q.push(f), run: (n = Infinity) => { while (q.length && n-- > 0) q.shift()!(); }, get size() { return q.length; } };
}

const canvasFor = (gl: unknown, only?: string) => ({ getContext: (type: string) => (!only || type === only ? gl : null) });

describe("readAsync", () => {
  it("没有 WebGL2：当场读、当场交", () => {
    const { gl, log } = fakeGl({ gl2: false });
    const T = fakeTimer();
    const G = createGl(canvasFor(gl, "webgl"), { allowSoftware: true, timer: T.timer });
    expect(G.async).toBe(false);
    let got: Uint8Array | null = null;
    G.readAsync(0, 0, 2, 2, (px: Uint8Array | null) => (got = px));
    expect(log.readPixels).toBe(1);
    expect(got).not.toBeNull();
    expect(got!.length).toBe(16);
    expect(got![0]).toBe(7);
    expect(T.size).toBe(0);
  });

  it("WebGL2：显卡没做完时不取，做完了才取", () => {
    const { gl, log } = fakeGl({ doneAfter: 2 });
    const T = fakeTimer();
    const G = createGl(canvasFor(gl), { allowSoftware: true, timer: T.timer });
    expect(G.async).toBe(true);
    let got: Uint8Array | null = null;
    G.readAsync(0, 0, 2, 2, (px: Uint8Array | null) => (got = px));
    // 读进像素缓冲，不当场读
    expect(log.readInto).toBe(1);
    expect(log.readPixels).toBe(0);
    T.run(2);
    expect(got).toBeNull();
    expect(log.fetched).toBe(0);
    T.run(1);
    expect(log.fetched).toBe(1);
    expect(got![0]).toBe(9);
  });

  it("显卡做完了、动静还没停：等停了再取；一直不停，看够次数也取", () => {
    const { gl, log } = fakeGl();
    const T = fakeTimer();
    let busy = true;
    const G = createGl(canvasFor(gl), { allowSoftware: true, timer: T.timer, ready: () => !busy });
    let got: Uint8Array | null = null;
    G.readAsync(0, 0, 1, 1, (px: Uint8Array | null) => (got = px));
    T.run(5);
    expect(got).toBeNull();
    busy = false;
    T.run(1);
    expect(got).not.toBeNull();
    expect(log.fetched).toBe(1);

    got = null;
    busy = true;
    G.readAsync(0, 0, 1, 1, (px: Uint8Array | null) => (got = px));
    T.run();
    expect(got).not.toBeNull();
    expect(log.fetched).toBe(2);
  });

  it("显卡一直没做完：看 ASYNC_POLL.max 次以后直接取", () => {
    const { gl, log } = fakeGl({ doneAfter: Infinity });
    const T = fakeTimer();
    const G = createGl(canvasFor(gl), { allowSoftware: true, timer: T.timer });
    let got: Uint8Array | null = null;
    G.readAsync(0, 0, 1, 1, (px: Uint8Array | null) => (got = px));
    T.run(ASYNC_POLL.max - 1);
    expect(got).toBeNull();
    T.run();
    expect(got).not.toBeNull();
    expect(log.waits).toBe(ASYNC_POLL.max);
  });

  it("offscreenMany 给了 done：有 WebGL2 不当场读，读回来按块切好交给 done", () => {
    const { gl, log } = fakeGl();
    const T = fakeTimer();
    const G = createGl(canvasFor(gl), { allowSoftware: true, timer: T.timer });
    let out: Uint8Array[] | null = null;
    const jobs = [
      { w: 2, h: 2, draw() {} },
      { w: 3, h: 1, draw() {} },
    ];
    expect(G.offscreenMany(jobs, (pxs: Uint8Array[]) => (out = pxs))).toBeNull();
    expect(log.readPixels).toBe(0);
    T.run();
    expect(out!.map((p) => p.length)).toEqual([16, 12]);
  });
});
