// 围棋死活题的形库（docs/board-games/journey-design.md §4.3「围棋（R4）」：手写的形，几十个）。生成题（bench/gen-go-puzzles.mjs）用。
//
// 一个形是「眼位」（# 要活的那块棋围住的空点；o 是眼位里已经有的守方的子，x 是眼位里已经有的攻方的子）+ 放在哪：
//   corner 角上（形的左上角贴着棋盘的角）、side 边上（只贴上边）、center 中间（不贴边）。
// 守方的墙、攻方的墙、外气由生成器照着摆（围着眼位一圈是守方，再外面挨着的一圈是攻方），再随机加外气、多一两颗子。
// 名字照书上的叫法（直三、弯三、丁四、刀把五、梅花五、板六……），没有通行叫法的写形状。

export const SHAPES = [
  // 两三个点
  { name: "直二", at: ["corner", "side"], rows: ["##"] },
  { name: "直三", at: ["corner", "side", "center"], rows: ["###"] },
  { name: "弯三", at: ["corner", "side", "center"], rows: ["##", "#."] },
  // 四个点
  { name: "直四", at: ["corner", "side"], rows: ["####"] },
  { name: "弯四", at: ["corner", "side", "center"], rows: ["###", "#.."] },
  { name: "曲四", at: ["corner", "side"], rows: ["###", "..#"] },
  { name: "丁四", at: ["corner", "side", "center"], rows: ["###", ".#."] },
  { name: "方四", at: ["corner", "side", "center"], rows: ["##", "##"] },
  { name: "Z 四", at: ["corner", "side"], rows: ["##.", ".##"] },
  // 五个点
  { name: "直五", at: ["corner", "side"], rows: ["#####"] },
  { name: "刀把五", at: ["corner", "side", "center"], rows: ["###", "##."] },
  { name: "刀把五", at: ["corner", "side"], rows: ["##", "##", "#."] },
  { name: "梅花五", at: ["side", "center"], rows: [".#.", "###", ".#."] },
  { name: "梅花五", at: ["corner", "side"], rows: ["###", ".#.", ".#."] },
  { name: "L 五", at: ["corner", "side"], rows: ["####", "#..."] },
  { name: "L 五", at: ["corner", "side"], rows: ["####", "...#"] },
  { name: "弯五", at: ["corner", "side"], rows: ["###", "#..", "#.."] },
  { name: "U 五", at: ["corner", "side"], rows: ["#.#", "###"] },
  { name: "S 五", at: ["corner", "side"], rows: ["###.", "..##"] },
  { name: "丁五", at: ["corner", "side"], rows: ["####", ".#.."] },
  // 六个点
  { name: "板六", at: ["corner", "side", "center"], rows: ["###", "###"] },
  { name: "葡萄六", at: ["corner", "side"], rows: ["###", "##.", ".#."] },
  { name: "葡萄六", at: ["corner", "side"], rows: [".##", "###", ".#."] },
  { name: "直六", at: ["corner", "side"], rows: ["######"] },
  { name: "L 六", at: ["corner", "side"], rows: ["#####", "#...."] },
  { name: "刀把六", at: ["corner", "side"], rows: ["####", "##.."] },
  { name: "曲六", at: ["corner", "side"], rows: ["####", "..##"] },
  { name: "梳子六", at: ["corner", "side"], rows: ["####", "#.#."] },
  // 七个点（大眼位，常要先点再扑）
  { name: "七子长", at: ["corner", "side"], rows: ["#####", "##..."] },
  { name: "七子方", at: ["corner", "side"], rows: ["###", "###", "#.."] },
  { name: "七子梳", at: ["corner", "side"], rows: ["#####", "#.#.."] },
  // 眼位里已经有子的（书上常见：里面有一颗自己的子、或者对方已经点进来一颗）
  { name: "直四带一子", at: ["corner", "side"], rows: ["#o##"] },
  { name: "刀把五带一子", at: ["corner", "side"], rows: ["#o#", "##."] },
  { name: "板六带一子", at: ["corner", "side"], rows: ["###", "#o#"] },
  { name: "板六被点", at: ["corner", "side"], rows: ["###", "#x#"] },
  { name: "梅花五被点", at: ["side", "center"], rows: [".#.", "#x#", ".#."] },
  { name: "L 六带一子", at: ["corner", "side"], rows: ["##o##", "#...."] },
  { name: "二·一路", at: ["side"], rows: ["######", ".####."] },
  { name: "角上大眼", at: ["corner"], rows: ["####", "###.", "#..."] },
  { name: "角上金柜", at: ["corner"], rows: ["####", "#...", "#...", "#..."] },
];

/** 形上的点：[{ x, y, k }]（k：# 空点，o 守方的子，x 攻方的子）。 */
export function cellsOfShape(rows) {
  const out = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => ch !== "." && out.push({ x, y, k: ch })));
  return out;
}
