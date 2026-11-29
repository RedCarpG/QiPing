// 导出的文件交出去（docs/standalone.md §16、§18、§19）：存档、象棋 / 围棋棋谱、棋谱本导出时，插件先照旧写进数据文件夹的 exports/，
// 再看宿主给了什么：
//   · 都没给（Cirra 里）：就是 exports/ 那一份，how "folder"
//   · saveFile（单独运行的网页版）：交给浏览器下载，how "download"
//   · saveAs（单独运行的桌面版）：弹「另存为」，存好了 how "saved"（where 是你选的文件夹，files 是实际的文件名——一个文件时可能改了名），
//     取消了 how "unsaved"；写不进去当没存成（null）
// 回给页面的消息带着 how（和 where），页面照它写提示那一行。

/** 一个文件：[文件名, 内容]。 */
export type OutFile = [name: string, text: string];

/** 桌面版的「另存为」：存好了给文件夹和实际的文件名，取消了给 null，写不进去 reject。 */
export type SaveAs = (files: OutFile[]) => Promise<{ dir: string; names: string[] } | null>;

export type HandOutHow = "folder" | "download" | "saved" | "unsaved";
export type HandedOut = { files: string[]; how: HandOutHow; where?: string };

export interface HandOutOpts {
  saveFile?: (name: string, text: string) => void;
  saveAs?: SaveAs;
}

/**
 * 交出去，结果交给 done（null 是没存成）。没有 saveAs 时马上叫 done（和以前一样同步）；有 saveAs 时等对话框。
 * saveAs、saveFile 都给了时用 saveAs。
 */
export function handOut(files: OutFile[], o: HandOutOpts, done: (r: HandedOut | null, error?: string) => void): void {
  const names = files.map(([n]) => n);
  if (o.saveAs) {
    o.saveAs(files).then(
      (r) => done(r ? { files: r.names.length ? r.names : names, how: "saved", where: r.dir } : { files: names, how: "unsaved" }),
      (e: unknown) => done(null, e instanceof Error ? e.message : String(e)),
    );
    return;
  }
  for (const [n, t] of files) o.saveFile?.(n, t);
  done({ files: names, how: o.saveFile ? "download" : "folder" });
}
