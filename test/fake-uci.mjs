#!/usr/bin/env node
// 假的 UCI 象棋引擎（docs/xiangqi.md §7 X4 的验收）：照 UCI 协议回固定的输出，单测、无头截图里代替 Pikafish（云端没有它，也不下载它）。
// 着法用插件自己的规则（web/xiangqi-rules.js）挑：能走的着法按顺序取前 3 个，分固定 35、12、-40（cp），深度 12，带 wdl。
//
// 两种用法：
// - 当程序跑：node test/fake-uci.mjs [模式]（标准输入输出，和 Pikafish 一样一行一行）；
// - 在进程里：import { fakeChild } 拿一个假的 child（stdin、stdout、on("exit")、kill），单测配假的钟用。
// 模式：ok（正常）、hang（go 以后不回 bestmove）、crash（go 以后退出）、critical（go 以后写 CRITICAL ERROR 退出）、
//      noready（isready 不回）、garbage（不像 UCI，uci 不回 uciok）、mate（报 mate 3）、banned（只推荐一步，插件那边当被禁的）。

import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import { Game, iccs } from "../web/xiangqi-rules.js";

export const FAKE_NAME = "Pikafish 2026-09-06 (fake)";
export const FAKE_SCORES = [35, 12, -40];

/** 一个假引擎：喂一行，回要输出的几行；exit 为 true 时之后进程退出。 */
export function fakeEngine(mode = "ok") {
  let pos = null;
  let multipv = 1;
  const log = [];
  return {
    log,
    /** @returns {{ out: string[], exit?: boolean }} */
    feed(line) {
      log.push(line);
      const t = line.trim().split(/\s+/);
      if (t[0] === "uci") {
        if (mode === "garbage") return { out: ["hello there"] };
        return { out: [`id name ${FAKE_NAME}`, "id author the fake", "option name MultiPV type spin default 1 min 1 max 128", "uciok"] };
      }
      if (t[0] === "setoption") {
        if (t[2] === "MultiPV") multipv = Number(t[4]) || 1;
        return { out: [] };
      }
      if (t[0] === "isready") return { out: mode === "noready" ? [] : ["readyok"] };
      if (t[0] === "position") {
        const fi = t.indexOf("fen");
        const mi = t.indexOf("moves");
        const fen = t.slice(fi + 1, mi > 0 ? mi : undefined).join(" ");
        const g = new Game({ fen });
        if (mi > 0) for (const s of t.slice(mi + 1)) g.play((s.charCodeAt(0) - 97 + Number(s[1]) * 9) | ((s.charCodeAt(2) - 97 + Number(s[3]) * 9) << 7));
        pos = g;
        return { out: [] };
      }
      if (t[0] === "go") {
        if (mode === "hang") return { out: ["info depth 1 score cp 0"] };
        if (mode === "crash") return { out: [], exit: true };
        if (mode === "critical") return { out: ["info string CRITICAL ERROR: invalid position"], exit: true };
        const moves = pos ? pos.legalMoves().slice(0, Math.min(3, multipv)) : [];
        if (!moves.length) return { out: ["info depth 0 score mate 0", "bestmove (none)"] };
        const out = [];
        if (mode === "banned") {
          out.push(`info depth 12 seldepth 18 multipv 1 score cp 50 wdl 500 400 100 nodes 1000 nps 1000000 time 1 pv a0a0`);
          out.push("bestmove a0a0");
          return { out };
        }
        // 浅的一层（插件应该用深的那层）
        out.push(`info depth 6 multipv 1 score cp 999 nodes 10 pv ${iccs(moves[0])}`);
        moves.forEach((m, k) => {
          const score = mode === "mate" && k === 0 ? "mate 3" : `cp ${FAKE_SCORES[k]}`;
          out.push(`info depth 12 seldepth 20 multipv ${k + 1} score ${score} wdl 420 450 130 nodes 123456 nps 1000000 time 120 pv ${iccs(m)}`);
        });
        out.push(`bestmove ${iccs(moves[0])}`);
        return { out };
      }
      if (t[0] === "stop") return { out: mode === "hang" ? ["bestmove a0a1"] : [] };
      if (t[0] === "quit") return { out: [], exit: true };
      return { out: [] };
    },
  };
}

/** 进程里的假 child（和 child_process.spawn 回的那几样一样），输出同步发。 */
export function fakeChild(mode = "ok") {
  const eng = fakeEngine(mode);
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
  const eng = fakeEngine(process.argv[2] ?? "ok");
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
