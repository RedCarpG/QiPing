// 单独运行版的 PWA（docs/standalone.md §17、standalone/pwa.mjs）：manifest、离线缓存的文件单、index.html 加的那几行，
// 和 sw.js 本身「先上网、拿不到用缓存」那一套（在 Node 里给它一个假的 self / caches / fetch 跑）。不要浏览器。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpDir } from "./tmp-dir.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error 普通的 .mjs，没有类型
import { addPwa, cachePrefix, channelOf, manifest, PAPER, serviceWorker } from "../standalone/pwa.mjs";
import { IDB_NAME, idbNameFor, JOURNAL_KEY } from "../standalone/persist.js";

/** 一个小小的「打好的」目录。 */
function fakeOut() {
  const out = tmpDir("qiping-pwa-");
  mkdirSync(join(out, "_"));
  mkdirSync(join(out, "fonts"));
  writeFileSync(join(out, "index.html"), '<!doctype html><html><head><title>棋枰</title><script src="/_/window.js"></script></head><body></body></html>');
  writeFileSync(join(out, "main.js"), "console.log(1)");
  writeFileSync(join(out, "icon.svg"), "<svg/>");
  writeFileSync(join(out, "fonts", "a.woff2"), "x");
  writeFileSync(join(out, "_", "backend.js"), "export {}");
  writeFileSync(join(out, "_", "backend.js.map"), "{}");
  writeFileSync(join(out, "_", "README.txt"), "说明");
  return out;
}

/** 在 Node 里跑 sw.js：假的 self、caches、fetch。 */
function runSw(src: string, net: { online: boolean; files: Record<string, string> }) {
  const handlers: Record<string, (e: any) => void> = {};
  const store = new Map<string, Map<string, string>>();
  const key = (r: any) => new URL(typeof r === "string" ? r : r.url, "http://h/").pathname;
  const caches = {
    async open(name: string) {
      if (!store.has(name)) store.set(name, new Map());
      const c = store.get(name)!;
      return {
        async addAll(reqs: any[]) {
          for (const r of reqs) c.set(key(r), net.files[key(r)] ?? "");
        },
        async put(r: any, res: any) {
          c.set(key(r), await res.text());
        },
      };
    },
    async keys() {
      return [...store.keys()];
    },
    async delete(name: string) {
      return store.delete(name);
    },
    async match(r: any) {
      for (const c of store.values()) if (c.has(key(r))) return new Response(c.get(key(r)));
      return undefined;
    },
  };
  const self = {
    location: { origin: "http://h" },
    addEventListener: (t: string, fn: (e: any) => void) => (handlers[t] = fn),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const fetch = async (r: any) => {
    if (!net.online) throw new TypeError("offline");
    const body = net.files[key(r)];
    if (body === undefined) return new Response("nf", { status: 404 });
    // 真的 Response 的 type 改不了；同源的回应是 "basic"
    const basic = (): any => ({ ok: true, type: "basic", clone: basic, text: async () => body });
    return basic();
  };
  class Req {
    constructor(
      public url: string,
      public o: unknown = {},
    ) {
      this.url = new URL(url, "http://h/").href;
    }
  }
  new Function("self", "caches", "fetch", "Request", "Response", src)(self, caches, fetch, Req, Response);
  const wait = async (t: string, e: any = {}) => {
    let p: Promise<unknown> = Promise.resolve();
    handlers[t]({ ...e, waitUntil: (x: Promise<unknown>) => (p = x) });
    await p;
  };
  const get = async (path: string, mode = "cors") => {
    let out: Promise<Response> | undefined;
    const pending: Promise<unknown>[] = [];
    handlers.fetch({ request: { method: "GET", url: `http://h${path}`, mode }, respondWith: (x: Promise<Response>) => (out = x), waitUntil: (x: Promise<unknown>) => pending.push(x) });
    const res = await out!;
    await Promise.all(pending);
    return res;
  };
  return { store, install: () => wait("install"), activate: () => wait("activate"), get };
}

describe("单独运行版的 PWA", () => {
  it("manifest：名字、整窗打开、横屏、图标（位图两张 + svg）、宣纸底色", () => {
    const m = manifest("0.9.0");
    expect(m).toMatchObject({ name: "棋枰", short_name: "棋枰", display: "standalone", orientation: "landscape", start_url: "./", scope: "./", background_color: PAPER, theme_color: PAPER, lang: "zh-CN" });
    expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(["192x192", "512x512", "any"]);
  });

  it("addPwa：写 manifest、sw.js、两张图标；index.html 多 manifest 那几行；缓存不收 .map、说明、sw.js 自己", () => {
    const out = fakeOut();
    const r = addPwa(out, "0.9.0");
    expect(existsSync(join(out, "manifest.webmanifest"))).toBe(true);
    expect(existsSync(join(out, "_", "icon-192.png"))).toBe(true);
    expect(existsSync(join(out, "_", "icon-512.png"))).toBe(true);
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(html).toContain('<link rel="manifest" href="manifest.webmanifest" />');
    expect(html).toContain(`<meta name="theme-color" content="${PAPER}" />`);
    // 手机上按屏幕宽排版（没有这一行，手机把页面当 980 宽的桌面页缩小显示）
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />');
    expect(html.indexOf("manifest")).toBeLessThan(html.indexOf("</head>"));
    // window.js 改成相对路径：放在子路径下（GitHub Pages 的 /QiPing/）也能开
    expect(html).toContain('<script src="_/window.js"></script>');
    expect(html).not.toContain('src="/_/window.js"');
    const sw = readFileSync(join(out, "sw.js"), "utf8");
    const files = JSON.parse(/const FILES = (.*);/.exec(sw)![1]);
    expect([...files].sort()).toEqual(["./", "_/backend.js", "_/icon-192.png", "_/icon-512.png", "fonts/a.woff2", "icon.svg", "main.js", "manifest.webmanifest"]);
    expect(r.files).toBe(files.length);
    expect(r.cache).toMatch(/^qiping-0\.9\.0-[0-9a-f]{12}$/);
  });

  it("缓存名跟着文件变：同样的文件同一个名，改了一个字就换", () => {
    const a = addPwa(fakeOut(), "0.9.0").cache;
    expect(addPwa(fakeOut(), "0.9.0").cache).toBe(a);
    const out = fakeOut();
    writeFileSync(join(out, "main.js"), "console.log(2)");
    expect(addPwa(out, "0.9.0").cache).not.toBe(a);
  });

  it("sw.js：装的时候缓存整套、删旧的；有网先上网（顺手更新缓存），没网用缓存，没缓存的页面回首页", async () => {
    const net = { online: true, files: { "/": "首页 1", "/main.js": "m1" } as Record<string, string> };
    const sw = runSw(serviceWorker("qiping-new", ["./", "main.js"]), net);
    sw.store.set("qiping-old", new Map([["/main.js", "旧"]]));
    sw.store.set("别人的", new Map());
    await sw.install();
    await sw.activate();
    expect([...sw.store.keys()]).toEqual(["别人的", "qiping-new"]);
    expect(Object.fromEntries(sw.store.get("qiping-new")!)).toEqual({ "/": "首页 1", "/main.js": "m1" });
    // 有网：拿新的，缓存跟着换
    net.files["/main.js"] = "m2";
    expect(await (await sw.get("/main.js")).text()).toBe("m2");
    expect(sw.store.get("qiping-new")!.get("/main.js")).toBe("m2");
    // 没网：用缓存；没缓存过的页面地址回首页；没缓存过的文件是错
    net.online = false;
    expect(await (await sw.get("/main.js")).text()).toBe("m2");
    expect(await (await sw.get("/?x=1", "navigate")).text()).toBe("首页 1");
    expect(await (await sw.get("/index.html", "navigate")).text()).toBe("首页 1");
    expect((await sw.get("/nope.js")).type).toBe("error");
  });

  it("预览版（channel dev）：标题和安装名写预览、左下角写 DEV 和提交号、缓存名另一套", () => {
    expect(channelOf("dev")).toBe("dev");
    expect(channelOf(undefined)).toBe("main");
    expect(channelOf("main")).toBe("main");
    expect(manifest("1.0.0", "dev").name).toBe("棋枰（预览）");
    expect(manifest("1.0.0").name).toBe("棋枰");
    expect(manifest("1.0.0", "dev").orientation).toBe("landscape");
    const out = fakeOut();
    const r = addPwa(out, "0.9.0", { channel: "dev", rev: "abc1234<x>" });
    expect(r.cache.startsWith(cachePrefix("dev"))).toBe(true);
    const html = readFileSync(join(out, "index.html"), "utf8");
    expect(html).toContain("<title>棋枰（预览）</title>");
    expect(html).toContain('id="preview-tag"');
    expect(html).toContain("DEV · abc1234");
    expect(html).not.toContain("<x>");
    const plain = fakeOut();
    const r2 = addPwa(plain, "0.9.0");
    expect(r2.cache.startsWith("qiping-0.9.0-")).toBe(true);
    expect(readFileSync(join(plain, "index.html"), "utf8")).not.toContain("preview-tag");
  });

  it("sw.js 同一个站上两版：正式版不删预览版的缓存、不管 dev/ 下的请求；预览版只删自己的旧缓存", async () => {
    const net = { online: true, files: { "/": "首页", "/main.js": "m", "/dev/main.js": "d" } as Record<string, string> };
    const main = runSw(serviceWorker("qiping-2", ["./", "main.js"]), net);
    main.store.set("qiping-1", new Map());
    main.store.set("qiping-dev-1", new Map());
    await main.install();
    await main.activate();
    expect([...main.store.keys()].sort()).toEqual(["qiping-2", "qiping-dev-1"]);
    // 自己的文件照常接；dev/ 下的请求不接（respondWith 不叫，交给预览版的 sw.js 或网络）
    expect(await (await main.get("/main.js")).text()).toBe("m");
    expect(await main.get("/dev/main.js")).toBeUndefined();
    expect(main.store.get("qiping-2")!.has("/dev/main.js")).toBe(false);

    const dev = runSw(serviceWorker("qiping-dev-2", ["./"], "dev"), net);
    dev.store.set("qiping-1", new Map());
    dev.store.set("qiping-dev-1", new Map());
    await dev.install();
    await dev.activate();
    expect([...dev.store.keys()].sort()).toEqual(["qiping-1", "qiping-dev-2"]);
  });

  it("存档的库名、关页面时的日记键：预览版另一套", () => {
    expect(idbNameFor("dev")).toBe("qiping-standalone-dev");
    expect(idbNameFor("main")).toBe("qiping-standalone");
    expect(idbNameFor(undefined)).toBe("qiping-standalone");
    // 没打包时（测试里）是正式版；关页面时的日记键跟着库名走
    expect(IDB_NAME).toBe("qiping-standalone");
    expect(JOURNAL_KEY).toBe("qiping-standalone-journal");
  });
});
