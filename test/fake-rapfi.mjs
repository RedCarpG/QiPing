#!/usr/bin/env node
// 假的 Rapfi（docs/board-games/rapfi.md 的验收）：照 Gomocup 协议加 Rapfi 的 Yixin 扩展回固定的输出，单测里代替 Rapfi（云端没有它，也不下载它）。
// 输出的格式照 Rapfi 源码（Rapfi/command/gomocup.cpp、Rapfi/search/searchoutput.cpp）：START → OK；ABOUT → name="…", version="…"；
// INFO SHOW_DETAIL 2 时每个候选一块 INFO PV k / NUMPV / DEPTH / SELDEPTH / … / EVAL / WINRATE / BESTLINE x,y x,y / INFO PV DONE；想完了一行「x,y」。
// 候选：离天元最近的空格按顺序取前 n 个，分固定（EVAL 120、30、-80…，WINRATE 0.62、0.53、0.4…），深度 12（先出一层浅的 4 层，插件应该用深的）。
//
// 两种用法和 fake-uci.mjs 一样：node test/fake-rapfi.mjs [模式] 当程序跑；import { fakeRapfiChild } 拿进程里的假 child。
// 模式：ok、hang（YXNBEST 以后不回，YXSTOP 才回）、crash（YXNBEST 以后退出）、error（YXNBEST 以后写 ERROR）、
//      noconfig（START 写 ERROR、不回 OK：config.toml 读不出）、garbage（START 不回 OK）、mate（第一个候选 +M3）、taken（只推荐一个占着的格子）。

import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

export const FAKE_RAPFI = { name: "Rapfi", version: "2025.06 (fake)" };
export const FAKE_EVALS = [120, 30, -80, -150, -300];
export const FAKE_WR = [0.62, 0.53, 0.4, 0.31, 0.2];
const N = 15;

/** 一个假引擎：喂一行，回要输出的几行；exit 为 true 时之后进程退出。 */
export function fakeRapfi(mode = "ok") {
  const log = [];
  let reading = false;
  let stones = [];
  let started = false;
  return {
    log,
    feed(line) {
      log.push(line);
      const t = line.trim().split(/\s+/);
      const cmd = (t[0] ?? "").toUpperCase();
      if (reading) {
        if (cmd === "DONE") reading = false;
        else {
          const [x, y] = t[0].split(",").map(Number);
          stones.push(y * N + x);
        }
        return { out: [] };
      }
      if (cmd === "START") {
        if (mode === "garbage") return { out: ["hello there"] };
        if (mode === "noconfig") return { out: ["ERROR Failed to load config file: config.toml"] };
        started = true;
        return { out: ["OK"] };
      }
      if (cmd === "ABOUT") return { out: [`name="${FAKE_RAPFI.name}", version="${FAKE_RAPFI.version}", author="the fake", country="nowhere"`] };
      if (cmd === "INFO") return { out: [] };
      if (cmd === "YXBOARD") {
        reading = true;
        stones = [];
        return { out: [] };
      }
      if (cmd === "YXNBEST") {
        if (!started) return { out: ["ERROR No game has been started."] };
        if (mode === "hang") return { out: ["MESSAGE thinking"] };
        if (mode === "crash") return { out: [], exit: true };
        if (mode === "error") return { out: ["ERROR Coord is not valid or empty."] };
        const n = Number(t[1]) || 1;
        const taken = new Set(stones);
        const empty = [];
        for (let i = 0; i < N * N; i++) if (!taken.has(i)) empty.push(i);
        const dist = (i) => Math.abs((i % N) - 7) + Math.abs(Math.floor(i / N) - 7);
        empty.sort((a, b) => dist(a) - dist(b) || a - b);
        const cands = mode === "taken" ? [stones[0] ?? 112] : empty.slice(0, Math.min(n, FAKE_EVALS.length));
        const xy = (i) => `${i % N},${Math.floor(i / N)}`;
        const block = (k, depth, ev, wr, line) => [
          `INFO PV ${k}`,
          `INFO NUMPV ${cands.length}`,
          `INFO DEPTH ${depth}`,
          `INFO SELDEPTH ${depth + 6}`,
          "INFO NODES 12345",
          "INFO TOTALNODES 99999",
          "INFO TOTALTIME 120",
          "INFO SPEED 800000",
          `INFO EVAL ${ev}`,
          `INFO WINRATE ${wr}`,
          `INFO BESTLINE ${line.map(xy).join(" ")}`,
          "INFO PV DONE",
        ];
        const out = ["MESSAGE OptiTime 1.0s | MaxTime 1.0s"];
        // 浅的一层（插件应该用深的那层）
        out.push(...block(0, 4, 999, 0.99, [cands[0]]));
        cands.forEach((c, k) => {
          const next = empty.find((i) => i !== c && !cands.includes(i));
          const ev = mode === "mate" && k === 0 ? "+M3" : String(FAKE_EVALS[k]);
          out.push(...block(k, 12, ev, mode === "mate" && k === 0 ? 1 : FAKE_WR[k], next === undefined ? [c] : [c, next]));
        });
        out.push(xy(cands[0]));
        return { out };
      }
      if (cmd === "YXSTOP" || cmd === "STOP") return { out: mode === "hang" ? ["7,7"] : [] };
      if (cmd === "END") return { out: [], exit: true };
      return { out: [`UNKNOWN ${cmd}`] };
    },
  };
}

/** 进程里的假 child（和 child_process.spawn 回的那几样一样），输出同步发。 */
export function fakeRapfiChild(mode = "ok") {
  const eng = fakeRapfi(mode);
  const ev = new EventEmitter();
  const stdout = new EventEmitter();
  let alive = true;
  const child = {
    killed: false,
    log: eng.log,
    stdout,
    stderr: new EventEmitter(),
    stdin: {
      write(s) {
        if (!alive) throw new Error("EPIPE");
        for (const line of String(s).split("\n").filter(Boolean)) {
          const r = eng.feed(line);
          if (r.out.length) stdout.emit("data", Buffer.from(r.out.map((l) => `${l}\n`).join("")));
          if (r.exit) {
            alive = false;
            ev.emit("exit", 0);
            return true;
          }
        }
        return true;
      },
    },
    on(e, fn) {
      ev.on(e, fn);
      return child;
    },
    kill() {
      if (!alive) return false;
      alive = false;
      child.killed = true;
      ev.emit("exit", null);
      return true;
    },
    get alive() {
      return alive;
    },
  };
  return child;
}

// 当程序跑
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const eng = fakeRapfi(process.argv[2] ?? "ok");
  let buf = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (c) => {
    buf += c;
    let k;
    while ((k = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, k).replace(/\r$/, "");
      buf = buf.slice(k + 1);
      if (!line.trim()) continue;
      const r = eng.feed(line);
      for (const l of r.out) process.stdout.write(`${l}\n`);
      if (r.exit) process.exit(0);
    }
  });
  process.stdin.on("end", () => process.exit(0));
}
