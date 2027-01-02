// 「让她一车」换哪一格还赢得了：把象棋的局、守题每个局面里她的卒、马、炮挨个换成车，让一个不出错的高手（梯子 X12）替你下，
// 两回都赢（守住）的格子记进题库那一条的 rook（格子号；一格都没有就不写）。游历拿着这张卡时先挑有 rook 的局面（web/journey/run.js），
// 开局只换这几格（web/journey/xq-level.js）。她用的那一级照那一档局面在游历里碰到时的（层越高越强）。
//   node bench/xq-rook-fair.mjs [--part 0/4]   只量，一行一条 JSON（可以分几份一起跑）
//   node bench/xq-rook-fair.mjs --write 文件,文件…   把量好的写回 web/puzzles/xiangqi-play.json、xiangqi-hold.json
// 钟是假的，同样的代码跑出同样的数。题库换了、象棋引擎换了要重跑。不进打包。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Position, BLACK, CANNON, KNIGHT, PAWN, RED, colorOf, typeOf } from "../web/xiangqi-rules.js";
import { salt } from "../web/journey/cards.js";
import { xqRungAt } from "../web/journey/xq-her.js";
import { startFen } from "../web/journey/xq-level.js";
import { xqRulesOf } from "../web/journey/xq-rules.js";
import { playXqGame } from "./xq-journey-sim.mjs";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "puzzles");
const file = (/** @type {string} */ kind) => join(dir, `xiangqi-${kind}.json`);
const arg = (/** @type {string} */ name) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : null);
const EXPERT = { name: "高手", rung: "X12", blunder: 0, see: 1, trap: 0, sec: 1 };

const write = arg("write");
if (write) {
  const rows = write.split(",").flatMap((f) => readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  for (const kind of ["play", "hold"]) {
    const got = new Map(rows.filter((r) => r.kind === kind).map((r) => [r.id, r.rook]));
    const bank = JSON.parse(readFileSync(file(kind), "utf8"));
    for (const p of bank) {
      if (!got.has(p.id)) throw new Error(`没量 ${p.id}`);
      delete p.rook;
      if (got.get(p.id).length) p.rook = got.get(p.id);
    }
    writeFileSync(file(kind), `[\n${bank.map((/** @type {any} */ p) => `  ${JSON.stringify(p)}`).join(",\n")}\n]\n`);
    console.log(`${kind}：${bank.length} 条里 ${bank.filter((/** @type {any} */ p) => p.rook).length} 条换得`);
  }
} else {
  const [part, parts] = (arg("part") ?? "0/1").split("/").map(Number);
  const rules = xqRulesOf(["xRook"], { you: RED });
  for (const kind of ["play", "hold"])
    JSON.parse(readFileSync(file(kind), "utf8")).forEach((/** @type {any} */ p, /** @type {number} */ i) => {
      if (i % parts !== part) return;
      const base =
        kind === "hold"
          ? { type: "game", defend: true, you: RED, fen: p.fen, survive: p.n, engine: { rung: xqRungAt(6 + p.level).id } }
          : { type: "game", you: RED, fen: p.fen, limit: 25, engine: { rung: xqRungAt(3 + p.level).id } };
      const cells = new Position(p.fen).cells;
      const rook = [...cells.keys()].filter((s) => {
        if (!cells[s] || colorOf(cells[s]) !== BLACK || ![PAWN, KNIGHT, CANNON].includes(typeOf(cells[s]))) return false;
        const spec = { ...base, rook: [s] };
        // 一换就将着你的不算
        if (startFen(spec, rules).split(" ")[0] === p.fen.split(" ")[0]) return false;
        return [0, 1].every((n) => playXqGame(spec, rules, EXPERT, salt(n, p.id)).win);
      });
      console.log(JSON.stringify({ kind, id: p.id, rook }));
    });
}
