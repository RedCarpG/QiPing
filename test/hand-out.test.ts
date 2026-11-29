// 导出的文件交出去（src/hand-out.ts，docs/standalone.md §16、§18、§19）：Cirra 里只写 exports/（folder）、网页版浏览器下载（download）、
// 桌面版另存为（saved / unsaved），写不进去当没存成。
import { describe, expect, it } from "vitest";
import { handOut, type HandedOut } from "../src/hand-out.js";

const FILES: [string, string][] = [
  ["a.pgn", "1"],
  ["a.txt", "2"],
];
const run = (o: Parameters<typeof handOut>[1]) =>
  new Promise<{ r: HandedOut | null; err?: string; sync: boolean }>((resolve) => {
    let sync = true;
    handOut(FILES, o, (r, err) => resolve({ r, err, sync }));
    sync = false;
  });

describe("handOut", () => {
  it("什么都没给（Cirra 里）：folder，马上回", async () => {
    expect(await run({})).toEqual({ r: { files: ["a.pgn", "a.txt"], how: "folder" }, err: undefined, sync: true });
  });

  it("saveFile（网页版）：每个文件交给它一次，download，马上回", async () => {
    const got: string[] = [];
    const out = await run({ saveFile: (n, t) => got.push(`${n}=${t}`) });
    expect(got).toEqual(["a.pgn=1", "a.txt=2"]);
    expect(out).toMatchObject({ r: { how: "download" }, sync: true });
  });

  it("saveAs（桌面版）：等对话框；存好了 saved + 选的文件夹 + 实际的文件名，用了 saveAs 就不再 saveFile", async () => {
    const got: string[] = [];
    const out = await run({ saveFile: (n) => got.push(n), saveAs: async (f) => ({ dir: "D:\\棋谱", names: f.map(([n]) => `改-${n}`) }) });
    expect(out).toEqual({ r: { files: ["改-a.pgn", "改-a.txt"], how: "saved", where: "D:\\棋谱" }, err: undefined, sync: false });
    expect(got).toEqual([]);
    // 壳没给名字：照原来的
    expect((await run({ saveAs: async () => ({ dir: "/x", names: [] }) })).r).toMatchObject({ files: ["a.pgn", "a.txt"] });
  });

  it("saveAs 取消了：unsaved（文件名照原来的）；写不进去（reject，Tauri 给的是字符串）：null 和为什么", async () => {
    expect((await run({ saveAs: async () => null })).r).toEqual({ files: ["a.pgn", "a.txt"], how: "unsaved" });
    expect(await run({ saveAs: () => Promise.reject("D:\\a.pgn：拒绝访问。") })).toMatchObject({ r: null, err: "D:\\a.pgn：拒绝访问。" });
    expect(await run({ saveAs: () => Promise.reject(new Error("坏了")) })).toMatchObject({ r: null, err: "坏了" });
  });
});
