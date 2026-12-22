// web/journey/cards.js 的类型。
export type CardKind = "yours" | "both" | "see" | "count" | "curse" | "general" | "stone";
export interface Card {
  id: string;
  name: string;
  kind: CardKind;
  text: string;
  how: string;
  applies: ("puzzle" | "game" | "odd")[];
  /** 卡面第二行：这张卡在另一种关里的效果。 */
  also?: string;
  rare?: boolean;
  instant?: boolean;
  /** 棋袋的棋子卡：挑了换进袋里的是哪种子（bag.js 的 STONES）。 */
  stone?: string;
  later?: boolean;
  /** 「精」的那一级怎么说（有它才能磨）。 */
  fine?: string;
  /** 第三级「化」怎么说（有它才能磨两次）。 */
  transcend?: string;
  /** 消耗卡：一关里自己点着用，用了就从手上拿掉（解局）。 */
  use?: boolean;
  /** 一次性的小帮手：不在卡池里了（v2）。 */
  helper?: boolean;
  /** 哪一路的（五子棋：stone 石阵 · lead 先声 · ban 禁手）。 */
  way?: string;
  /** 会长的卡（蓄势）。 */
  grows?: boolean;
  game?: JourneyGame;
}
export type JourneyGame = "gomoku" | "xiangqi" | "go";
export const HAND_MAX: number;
export const CARDS: Card[];
export function cardById(id: string): Card | null;
export const KIND_NAME: Record<CardKind, string>;
export const STONE_CARDS: string[];
export const EXCLUSIVE: [string, string][];
export function conflicts(a: string, b: string): boolean;
export function clashes(id: string, held: string[]): boolean;
export const START_POOL: string[];
export const XQ_START_POOL: string[];
export const GO_START_POOL: string[];
export const START_POOLS: Record<JourneyGame, string[]>;
export const UNLOCKS: { card: string; when: string; text: string }[];
export const XQ_UNLOCKS: { card: string; when: string; text: string }[];
export const GO_UNLOCKS: { card: string; when: string; text: string }[];
export const UNLOCKS_BY: Record<JourneyGame, { card: string; when: string; text: string }[]>;
export function cardsOf(game: JourneyGame): Card[];
export function rng(seed: number): () => number;
export function salt(seed: number, text: string): number;
export function shuffled<T>(list: T[], r: () => number): T[];
export function canHone(id: string): boolean;
export const GRADE_NAME: { base: string; fine: string; transcend: string };
export const GRADES: string[];
export function maxGrade(id: string): number;
export function gradeText(id: string, g: number): string;
export const REVEAL_STEPS: number[];
export function offPool(id: string): boolean;
export function wagerOffer(o: { seed: number; node: string; pool: string[]; held: string[]; fits?: (id: string) => boolean }): string | null;
export function pickOffer(o: { seed: number; node: string; pool: string[]; held: string[]; rare?: boolean; curse?: number; n?: number; ways?: boolean }): string[];
export interface Way {
  id: string;
  game: JourneyGame;
  name: string;
  seal: string;
  made: { name: string; text: string };
}
export const WAY_NEED: number;
export const CHARGE_MAX: number;
export const WAY_LEAN: number;
export const WAYS: Record<string, Way>;
export function waysOf(game: JourneyGame): Way[];
export function wayOf(id: string): string | null;
export function wayCount(held: string[]): Record<string, number>;
export function waysMade(held: string[]): string[];
export function wouldMake(held: string[], id: string, drop?: string | null): string | null;
export function stallOffer(o: { seed: number; node: string; pool: string[]; held: string[] }): { curse: string; choices: string[] } | null;
export interface Card {
  /** 象棋的卡开的花样（games/xiangqi/variants.js 的 id）。 */
  variant?: string;
}
