// 单独运行的桌面版（docs/standalone.md §19）：存档进文件夹（standalone/persist.ts 的 tauriStore）和 Saver 配合；
// 拖窗、关窗（standalone/window.ts 的 desktopWindow）。壳那边（standalone/tauri/src/saves.rs）的读写、路径检查是 cargo test 测的；
// 这里用一个假的 invoke 顶替 Tauri（照 saves.rs 的规矩：相对路径、text / bytes / 都没有是删掉）。
import { readFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MemFs } from "../standalone/memfs.js";
import { isTauri, Saver, tauriSaveAs, tauriStore, TAURI_ROOT, type Invoke } from "../standalone/persist.js";
import { exportFull, exportWhere, folderName, NOT_SAVED, showFull } from "../web/bond-view.js";

/** 假的壳：一个「文件夹」（相对路径 → 内容），saves_load / saves_write 照 saves.rs 做。 */
function fakeShell(init: Record<string, string> = {}) {
  const folder = new Map<string, string | number[]>(Object.entries(init));
  const calls: { cmd: string; args?: Record<string, unknown> }[] = [];
  const shell = { folder, calls, fail: null as string | null };
  const invoke: Invoke = async (cmd, args) => {
    calls.push({ cmd, args });
    if (shell.fail) throw shell.fail; // Tauri 的命令出错时 reject 的是那个字符串
    if (cmd === "saves_load")
      return { dir: "/home/me/.local/share/com.redcarpg.qiping/board-games", files: [...folder].map(([path, d]) => (typeof d === "string" ? { path, text: d } : { path, bytes: d })) };
    if (cmd === "saves_write") {
      for (const c of (args as { changes: { path: string; text?: string; bytes?: number[] }[] }).changes) {
        if (c.path.startsWith("/") || c.path.split("/").includes("..")) throw `存档路径不对：${c.path}`;
        if (c.text !== undefined) folder.set(c.path, c.text);
        else if (c.bytes) folder.set(c.path, c.bytes);
        else folder.delete(c.path);
      }
      return null;
    }
    throw `没有这个命令：${cmd}`;
  };
  return { shell, invoke };
}

describe("存档进文件夹（tauriStore）", () => {
  it("开窗读一遍：文件夹里的 x.json 就是内存文件系统的 /board-games/x.json（和 Cirra 的 plugin-data\\qiping\\ 里一样）；字节的照字节", async () => {
    const { invoke } = fakeShell({ "prefs.json": '{"v":1}', "records/2026-11/a.json": "[]" });
    const store = tauriStore(invoke);
    expect(store.dir).toBeNull();
    const files = await store.loadAll();
    expect(files).toEqual([
      ["/board-games/prefs.json", '{"v":1}'],
      ["/board-games/records/2026-11/a.json", "[]"],
    ]);
    expect(store.dir).toContain("board-games");

    const bin = fakeShell();
    bin.shell.folder.set("pic.bin", [1, 2]);
    const [[, data]] = await tauriStore(bin.invoke).loadAll();
    expect(data).toEqual(Uint8Array.from([1, 2]));
  });

  it("和 Saver 一起：写临时文件再换过去那一套，攒一下一次写进文件夹；删掉的删掉；/board-games/ 以外的不写", async () => {
    vi.useFakeTimers();
    try {
      const { shell, invoke } = fakeShell({ "old.json": "x" });
      const store = tauriStore(invoke);
      const fs = new MemFs();
      fs.load(await store.loadAll());
      const saver = new Saver(fs, store, { delay: 300 });
      fs.mkdirSync("/board-games/records/2026-11", { recursive: true });
      fs.writeFileSync("/board-games/stats.json.1.tmp", '{"games":1}');
      fs.renameSync("/board-games/stats.json.1.tmp", "/board-games/stats.json");
      fs.writeFileSync("/board-games/records/2026-11/a.json", "[1]");
      fs.rmSync("/board-games/old.json");
      fs.mkdirSync("/tmp", { recursive: true });
      fs.writeFileSync("/tmp/scratch", "不该进文件夹");
      fs.writeFileSync("/board-games/pic.bin", Uint8Array.from([9]));
      expect(shell.calls.filter((c) => c.cmd === "saves_write")).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(300);
      const writes = shell.calls.filter((c) => c.cmd === "saves_write");
      expect(writes).toHaveLength(1);
      expect(writes[0].args).toEqual({
        changes: [
          { path: "stats.json.1.tmp" }, // 临时文件：写了又换走了，传一条「删掉」（壳那边没有不算错）
          { path: "stats.json", text: '{"games":1}' },
          { path: "records/2026-11/a.json", text: "[1]" },
          { path: "old.json" },
          { path: "pic.bin", bytes: [9] },
        ],
      });
      expect(Object.fromEntries(shell.folder)).toEqual({ "stats.json": '{"games":1}', "records/2026-11/a.json": "[1]", "pic.bin": [9] });
      // 只有 /board-games/ 以外的改动：不叫壳
      fs.writeFileSync("/tmp/scratch", "2");
      await saver.flush();
      expect(shell.calls.filter((c) => c.cmd === "saves_write")).toHaveLength(1);
      // 重开：读回来的和关之前的一样
      const again = new MemFs();
      again.load(await tauriStore(invoke).loadAll());
      expect(again.readFileSync("/board-games/stats.json", "utf8")).toBe('{"games":1}');
      expect(again.existsSync("/board-games/old.json")).toBe(false);
      saver.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("写不进去（壳报错）：Saver 报一声、改动留着，5 秒后再试，好了说好了", async () => {
    vi.useFakeTimers();
    try {
      const { shell, invoke } = fakeShell();
      const fs = new MemFs();
      fs.mkdirSync("/board-games", { recursive: true });
      const errors: unknown[] = [];
      let oks = 0;
      const saver = new Saver(fs, tauriStore(invoke), { onError: (e) => errors.push(e), onOk: () => oks++ });
      shell.fail = "prefs.json：Access is denied. (os error 5)";
      fs.writeFileSync("/board-games/prefs.json", "1");
      await saver.flush();
      expect(errors).toEqual(["prefs.json：Access is denied. (os error 5)"]);
      expect(saver.unsaved()).toEqual([{ path: "/board-games/prefs.json", data: "1" }]);
      shell.fail = null;
      await vi.advanceTimersByTimeAsync(5000);
      expect(shell.folder.get("prefs.json")).toBe("1");
      expect(oks).toBe(1);
      saver.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("在不在桌面版：看 window.__TAURI__.core.invoke（withGlobalTauri）；默认的 invoke 就用它", async () => {
    expect(isTauri({})).toBe(false);
    expect(isTauri({ __TAURI__: {} })).toBe(false);
    expect(isTauri({ __TAURI__: { core: { invoke: () => 0 } } })).toBe(true);
    expect(TAURI_ROOT).toBe("/board-games/");
    await expect(tauriStore().loadAll()).rejects.toThrow("不在桌面版里");
    const { invoke } = fakeShell({ "a.json": "1" });
    (globalThis as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke } };
    try {
      expect(await tauriStore().loadAll()).toEqual([["/board-games/a.json", "1"]]);
    } finally {
      delete (globalThis as { __TAURI__?: unknown }).__TAURI__;
    }
  });
});

describe("导出弹另存为（tauriSaveAs）", () => {
  it("文件交给壳的 export_save（{ name, text }）；存好了给文件夹和实际的文件名，取消了 null，写不进去 reject", async () => {
    const calls: unknown[] = [];
    let reply: unknown = { dir: "C:\\Users\\me\\Documents", names: ["棋枰存档-2026-11-27.json"] };
    const invoke: Invoke = async (cmd, args) => {
      calls.push({ cmd, args });
      if (reply instanceof Error) throw String(reply.message);
      return reply;
    };
    const saveAs = tauriSaveAs(invoke);
    expect(await saveAs([["棋枰存档-2026-11-27.json", "{}"]])).toEqual({ dir: "C:\\Users\\me\\Documents", names: ["棋枰存档-2026-11-27.json"] });
    expect(calls).toEqual([{ cmd: "export_save", args: { files: [{ name: "棋枰存档-2026-11-27.json", text: "{}" }] } }]);
    reply = null;
    expect(await saveAs([["a.sgf", "(;)"]])).toBeNull();
    reply = new Error("a.sgf：拒绝访问。");
    await expect(saveAs([["a.sgf", "(;)"]])).rejects.toBe("a.sgf：拒绝访问。");
  });

  it("页面那一行写在哪（web/bond-view.js 的 exportWhere）：浏览器下载的、你选的文件夹里的（只写文件夹名）、数据文件夹 exports 里的；取消了写没存", () => {
    expect(exportWhere("download")).toBe("浏览器下载的");
    expect(exportWhere("saved", "D:\\下棋\\棋谱")).toBe("棋谱 里的");
    expect(exportWhere("saved", "/home/me/Documents/")).toBe("Documents 里的");
    expect(exportWhere("folder")).toBe("插件数据文件夹 exports 里的");
    expect(exportWhere()).toBe("插件数据文件夹 exports 里的");
    expect(exportWhere("unsaved")).toBeNull();
    expect(NOT_SAVED).toBe("未保存：已取消另存为。");
    // 没有最后一节的（盘符、根目录）照原样
    expect(folderName("D:\\")).toBe("D:\\");
    expect(folderName("/")).toBe("/");
  });

  it("完整位置（exportFull）：另存为的才有，一个文件一条、照那个系统的分隔符；showFull 挂成悬停（title）和读屏的字，没有就拿掉", () => {
    expect(exportFull("saved", "C:\\Users\\me\\Documents", ["棋枰存档-2026-11-27.json"])).toBe("C:\\Users\\me\\Documents\\棋枰存档-2026-11-27.json");
    expect(exportFull("saved", "/home/me/棋谱/", ["a.pgn", "a.txt"])).toBe("/home/me/棋谱/a.pgn、/home/me/棋谱/a.txt");
    expect(exportFull("download", "/x", ["a.sgf"])).toBeNull();
    expect(exportFull("folder")).toBeNull();
    expect(exportFull("saved", "/x", [])).toBeNull();

    // 假的节点：title、子节点（span.sr-only）
    type Node = { title?: string; children: Fake[]; append(c: Fake): void; removeAttribute(n: string): void };
    type Fake = { className: string; textContent: string; classList: { contains(c: string): boolean }; remove(): void };
    const node: Node = {
      children: [],
      append(c) {
        node.children.push(c);
      },
      removeAttribute(n) {
        if (n === "title") delete node.title;
      },
    };
    const doc = {
      createElement: () => {
        const c: Fake = {
          className: "",
          textContent: "",
          classList: { contains: (x: string) => c.className.split(" ").includes(x) },
          remove: () => void node.children.splice(node.children.indexOf(c), 1),
        };
        return c;
      },
    };
    (globalThis as { document?: unknown }).document = doc;
    try {
      showFull(node, "D:\\棋谱\\a.sgf");
      expect(node.title).toBe("D:\\棋谱\\a.sgf");
      expect(node.children.map((c) => [c.className, c.textContent])).toEqual([["sr-only", " D:\\棋谱\\a.sgf"]]);
      // 再挂一次不重复
      showFull(node, "D:\\棋谱\\b.sgf");
      expect(node.children.map((c) => c.textContent)).toEqual([" D:\\棋谱\\b.sgf"]);
      // 不是另存为的：拿掉
      showFull(node, null);
      expect(node.title).toBeUndefined();
      expect(node.children).toEqual([]);
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  });
});

describe("拖窗、关窗（desktopWindow）", () => {
  let desktopWindow: typeof import("../standalone/window.js").desktopWindow;
  beforeAll(async () => {
    // window.ts 是页面上的普通脚本，载进来就跑：先放一个已经接好的 bridge，让它直接收手
    (globalThis as { window?: unknown }).window = { __qipingStandalone: {} };
    ({ desktopWindow } = await import("../standalone/window.js"));
  });
  afterEach(() => vi.useRealTimers());

  function fakeWin() {
    const w = {
      drags: 0,
      closes: 0,
      onClose: null as null | ((e: { preventDefault(): void }) => Promise<void> | void),
      async startDragging() {
        w.drags++;
      },
      async close() {
        w.closes++;
        // 像 Tauri：先叫 onCloseRequested，走完了（没 preventDefault）才真关
        await w.onClose?.({ preventDefault() {} });
      },
      async onCloseRequested(fn: (e: { preventDefault(): void }) => Promise<void> | void) {
        w.onClose = fn;
        return () => {};
      },
    };
    return w;
  }

  /** 假的元素：只有 addEventListener（mousedown），按下时给 target.closest。 */
  function fakeEl() {
    let fn: ((e: unknown) => void) | null = null;
    return {
      addEventListener: (type: string, f: (e: unknown) => void) => type === "mousedown" && (fn = f),
      press: (o: { button?: number; on?: string | null; prevented?: boolean } = {}) =>
        fn?.({ button: o.button ?? 0, defaultPrevented: !!o.prevented, target: { closest: (sel: string) => (o.on && sel.includes(o.on) ? {} : null) } }),
    };
  }

  it("空处按左键拖；按钮、输入框、链接、data-no-drag（棋盘）上面、右键、页面自己拦了的不拖", () => {
    const win = fakeWin();
    const d = desktopWindow(win, {});
    const el = fakeEl();
    d.drag(el);
    el.press();
    expect(win.drags).toBe(1);
    for (const on of ["button", "input", "a[href]", "[data-no-drag]", "textarea", "select"]) el.press({ on });
    el.press({ button: 2 });
    el.press({ prevented: true });
    expect(win.drags).toBe(1);
    d.drag(null); // 页面上没有那个元素：不报错
  });

  it("关窗：先等后台封盘、存完（beforeClose）再关；存卡住了最多等 3 秒", async () => {
    const win = fakeWin();
    const order: string[] = [];
    const bridge = {
      beforeClose: async () => {
        order.push("save");
      },
    };
    const d = desktopWindow(win, bridge);
    d.close();
    await vi.waitFor(() => expect(order).toEqual(["save"]));
    expect(win.closes).toBe(1);

    vi.useFakeTimers();
    const stuck = fakeWin();
    let done = false;
    desktopWindow(stuck, { beforeClose: () => new Promise<void>(() => {}) });
    const closing = stuck.close().then(() => (done = true));
    await vi.advanceTimersByTimeAsync(2999);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(done).toBe(true);
  });

  it("后台还没接上（没有 beforeClose）也关得掉", async () => {
    const win = fakeWin();
    const d = desktopWindow(win, {});
    d.close();
    await vi.waitFor(() => expect(win.closes).toBe(1));
  });
});

describe("桌面版的窗口（tauri.conf.json）", () => {
  it("最小 1100×690（固定画面整体缩放，再小字就太小），和 plugin.json 的小窗一样", () => {
    const conf = JSON.parse(readFileSync(new URL("../standalone/tauri/tauri.conf.json", import.meta.url), "utf8"));
    const w = conf.app.windows[0];
    expect([w.minWidth, w.minHeight]).toEqual([1100, 690]);
    const board = JSON.parse(readFileSync(new URL("../plugin.json", import.meta.url), "utf8")).contributes.windows[0];
    expect([board.minWidth, board.minHeight]).toEqual([w.minWidth, w.minHeight]);
    expect(w.width).toBeGreaterThanOrEqual(w.minWidth);
    expect(w.height).toBeGreaterThanOrEqual(w.minHeight);
  });
});
