// web/ 的类型检查用（tsconfig.web.json 的 files 里列着）：页面挂在 window 上的东西。
// cirra 是宿主注进来的；__boardGames* 是给页面测试、截图脚本、调试面板看和拨的钩子，形状各处不一，这里只登记名字。
/* eslint-disable @typescript-eslint/no-explicit-any */
export {};

declare global {
  // 页面上查的都是 HTML 元素（没有拿选择器查 SVG 的）：按字符串查回 HTMLElement，省得每处都断言一次。
  // 只写标签名的（"canvas"、"use"）照旧回那种元素；这几行要写在字符串那一行前面，合并以后它们先比。
  interface ParentNode {
    querySelector<K extends keyof HTMLElementTagNameMap>(selectors: K): HTMLElementTagNameMap[K] | null;
    querySelector<K extends keyof SVGElementTagNameMap>(selectors: K): SVGElementTagNameMap[K] | null;
    querySelector<E extends Element = HTMLElement>(selectors: string): E | null;
    querySelectorAll<K extends keyof HTMLElementTagNameMap>(selectors: K): NodeListOf<HTMLElementTagNameMap[K]>;
    querySelectorAll<K extends keyof SVGElementTagNameMap>(selectors: K): NodeListOf<SVGElementTagNameMap[K]>;
    querySelectorAll<E extends Element = HTMLElement>(selectors: string): NodeListOf<E>;
  }
  interface Element {
    closest<E extends Element = HTMLElement>(selectors: string): E | null;
  }
  interface Window {
    cirra: any;
    __boardGames: any;
    __boardGamesAmbient: any;
    __boardGamesAt: any;
    __boardGamesConfirm: any;
    __boardGamesContest: any;
    __boardGamesLine: any;
    __boardGamesDebugPanel: any;
    __boardGamesEnd: any;
    __boardGamesFeel: any;
    __boardGamesLook: any;
    __boardGamesIdle: any;
    __boardGamesCine: any;
    __boardGamesGo: any;
    __boardGamesHand: any;
    __boardGamesHands: any;
    __boardGamesHaze: any;
    __boardGamesHer: any;
    __boardGamesHush: any;
    __boardGamesMood: any;
    __boardGamesLifted: any;
    __boardGamesLighting: any;
    __boardGamesStills: any;
    __boardGamesProps: () => any[];
    __boardGamesSteam: () => { cups: number; running: boolean; frames: number; strength: number; clock: number };
    __boardGamesMusic: any;
    __boardGamesPointOf: any;
    __boardGamesPrimer: any;
    __boardGamesRetry: any;
    __boardGamesRetryPick: any;
    __boardGamesRetrySkip: any;
    __boardGamesRng: any;
    __boardGamesScene: any;
    __boardGamesSceneAct: any;
    __boardGamesSetup: any;
    __boardGamesSound: any;
    __boardGamesTry: any;
    __boardGamesFreeMoves: any;
    __boardGamesWhy: any;
    __boardGamesXqGrain: any;
    __boardGamesXqTry: any;
  }
}
