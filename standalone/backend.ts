// 单独运行（docs/standalone.md §5.1）：同一个浏览器页面里的插件后台，打包成 standalone-dist/_/backend.js（window.js 用 import() 载）。
//   1. 从 IndexedDB 把存档整个读进内存文件系统（shims/fs.ts 的 vfs；src/ 里的 node:fs 打包时换成它）
//   2. activate(本地的 CirraHost)，当作你手动开了一局
//   3. 之后写存档先改内存，Saver 攒一下存回 IndexedDB；切到后台、关页面时马上存。关页面那一刻 IndexedDB 来不及，
//      没存上的同步记进 localStorage（persist.ts 的 Journal），下次开页面先补上
// 同一个浏览器只有一个标签页载这个（window.ts 的 Web Locks）：第二页等前一页关了才载，从 IndexedDB 重新读（docs/standalone.md §17）。
// 桌面版（Tauri，§19）：同一套，只是存档不放 IndexedDB，放应用数据目录下的 board-games/ 文件夹（persist.ts 的 tauriStore）；
// 关窗由 window.ts 先叫 bridge.beforeClose（封盘、存完）再真关。

/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
declare const location: any;

import { activate } from "../src/index.js";
import manifest from "../plugin.json" with { type: "json" };
import { fakeTalk } from "./fake-talk.js";
import { createStandalone } from "./host.js";
import { idbStore, isTauri, keepStorage, localJournal, replayJournal, Saver, tauriSaveAs, tauriStore } from "./persist.js";
import { vfs } from "./shims/fs.js";
import { opponentFile } from "./wording.js";
import type { Bridge } from "./window.js";

const bridge: Bridge = window.__qipingStandalone;
const desktop = isTauri();
const store = desktop ? tauriStore() : idbStore();
const where = desktop ? "存档文件夹" : "浏览器里的存档";

let files: Awaited<ReturnType<typeof store.loadAll>> = [];
let loaded = true;
try {
  files = await store.loadAll();
} catch (e) {
  loaded = false;
  console.error("[棋枰] 存档读不出来", e);
  bridge.problem("storage", `${where}读不出来，这次下的棋关了${desktop ? "窗口" : "页面"}就没了`, e instanceof Error ? e.message : String(e));
}
vfs.load(files);

// 桌面版的文件夹读不出来时一个字都不往里写：里面可能是从 Cirra 拷来的整套存档，拿这次从头开的盖掉就真没了
const saveTo = desktop && !loaded ? { loadAll: async () => [], save: async () => {} } : store;
const saver = new Saver(vfs, saveTo, {
  onError: (e) => bridge.problem("save", desktop ? "存档存不进文件夹" : "存档存不进浏览器", e instanceof Error ? e.message : String(e)),
  onOk: () => bridge.problem("save", null),
  ...(desktop ? {} : { onSaved: keepStorage() }),
});
bridge.flush = () => saver.flush();
// 上次关页面时没来得及存进 IndexedDB 的：补上，存上了马上清掉日记（不然哪天没走 pagehide 就关了，下次会拿旧的盖新的）
const journal = localJournal();
if (replayJournal(vfs, journal)) void saver.flush().then(() => saver.ok && journal.clear());

const params = new URLSearchParams(location.search);
const sa = createStandalone({
  version: manifest.version,
  toPage: (m) => bridge.deliver(m),
  mkdir: (p) => void vfs.mkdirSync(p, { recursive: true }),
  onProblem: (key, text, hint) => bridge.problem(key, text, hint),
  // 地址带 ?demo：假模型（只为演示、测试；她的话开头带「〔拟〕」，docs/standalone.md §20）
  ...(params.has("demo") ? { talk: fakeTalk() } : {}),
});
// 浏览器里起不了别的程序：象棋不接 Pikafish，设置里不出那几项（docs/standalone.md §14）
// 导出（存档、棋谱、棋谱本，§16、§18）：浏览器里下载那个文件；桌面版弹「另存为」（§19）。exports/ 里照样写一份。
// 导入：存回去以后重开页面，起来时换上（docs/standalone.md §16）
// 调试模式只在地址带 ?debug 时有（§21）：公开的网页版、桌面版平常没有调试开关
activate(sa.host, {
  spawn: null,
  debug: params.has("debug"),
  version: manifest.version,
  // 导出的棋谱文本里也不出现「她」（§22；存档 JSON 不动）
  ...(desktop ? { saveAs: (() => { const save = tauriSaveAs(); return (files: [string, string][]) => save(files.map(([n, t]) => [n, opponentFile(n, t)])); })() } : {}),
  saveFile: desktop ? undefined : (name, text) => {
    const url = URL.createObjectURL(new Blob([opponentFile(name, text)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
  reload: () => {
    void saver.flush().then(() => location.reload());
  },
});
// 主线开了小窗、叫开一局（页面准备好时 index.ts 发 start）
sa.start();
bridge.attach((m) => sa.fromPage(m));
bridge.ready = true;

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") void saver.flush();
});
let closing: Promise<void> | null = null;
const close = () =>
  (closing ??= (() => {
    // 关小窗：正下着的那一局封起来（下次打开回到那盘），记录写完，存回去
    sa.closed();
    journal.write(saver.unsaved());
    return saver.flush();
  })());
window.addEventListener("pagehide", () => void close());
// 桌面版关窗：window.ts 等这个存完再关（存上了日记就不用了）
bridge.beforeClose = async () => {
  await close();
  if (saver.ok && !saver.dirty) journal.clear();
};
// 从前进后退缓存里回来：后台当作关过一次了，重开一遍最稳
window.addEventListener("pageshow", (e: { persisted?: boolean }) => {
  if (e.persisted) location.reload();
});
