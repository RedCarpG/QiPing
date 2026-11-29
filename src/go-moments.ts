// 围棋里她什么时候说一句台词（docs/go.md §3.1，G1 只做准的那几样：提子、开劫、进入官子、她停一手、死活有争议）。
// 她用模型说话、判局势的那些（大错、好棋、大龙、快输快赢）要分析，G2 做。纯函数，阈值都在这一张表里。

export interface GoMomentState {
  /** 上一句是第几手说的（真手数）。 */
  lastAt: number;
  koSaid: boolean;
  endgameSaid: boolean;
  passSaid: boolean;
}

export const GO_THRESHOLDS = {
  /** 一次提了几子算「一块棋被吃」（9 路 ≥ 3、13、19 路 ≥ 4）。 */
  capture: { 9: 3, 13: 4, 19: 4 } as Record<number, number>,
  /** 进入官子：手数过了这些（自带引擎，只按手数）。 */
  endgame: { 9: 40, 13: 110, 19: 200 } as Record<number, number>,
  /** 两句台词之间至少隔几手（真手数：9 路 4、13 路 8、19 路 12，就是「折算手数」隔 4 手）。 */
  gap: { 9: 4, 13: 8, 19: 12 } as Record<number, number>,
};

/** 折算手数（§3.1 节奏）：9 路 = 实际手数，13 路 ÷ 2，19 路 ÷ 3。报给主线的 turn 用它，围棋、五子棋共用一份 game.talk。 */
export const foldTurn = (turn: number, size: number) => (size >= 19 ? Math.ceil(turn / 3) : size >= 13 ? Math.ceil(turn / 2) : turn);

export const freshGoMoments = (): GoMomentState => ({ lastAt: -99, koSaid: false, endgameSaid: false, passSaid: false });

export interface GoMoveEvent {
  turn: number;
  /** −1 是停一手。 */
  cell: number;
  by: "you" | "her";
  captured: number;
  ko: boolean;
  size: number;
}

/** 这一手值不值得说一句台词：回台词的 id 和值，不值得回 null。改 state。 */
export function goMoment(state: GoMomentState, e: GoMoveEvent): { line: string; values: Record<string, string | number> } | null {
  const gap = GO_THRESHOLDS.gap[e.size] ?? 4;
  const free = e.turn - state.lastAt >= gap;
  const say = (line: string, values: Record<string, string | number> = {}) => {
    state.lastAt = e.turn;
    return { line, values };
  };
  // 她停一手：一局说一次（接着下以后再说）；这句不管间隔，你要知道她停了
  if (e.cell < 0) {
    if (e.by === "her" && !state.passSaid) {
      // 这句是告诉你她停了，不算「她自己开口」：不占间隔
      state.passSaid = true;
      return { line: "go-pass", values: {} };
    }
    return null;
  }
  // 提了一块（谁提谁的都算）：吃了你的、被你吃了
  if (e.captured >= (GO_THRESHOLDS.capture[e.size] ?? 4) && free) return say(e.by === "you" ? "go-capture-you" : "go-capture-her", { stones: e.captured });
  // 开劫：这局第一次有人提劫
  if (e.ko && !state.koSaid) {
    state.koSaid = true;
    if (free) return say("go-ko");
    return null;
  }
  if (!state.endgameSaid && e.turn > (GO_THRESHOLDS.endgame[e.size] ?? 40)) {
    state.endgameSaid = true;
    if (free) return say("go-endgame");
  }
  return null;
}
