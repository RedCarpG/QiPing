// 给模型的 style 里两种记号（src/voice.ts 的 withVoice 认得、发出去之前去掉）：
// 附加的事（定品、赌注的结果、起名、关键一手）一次只带一件；要说长些的不套对弈的短反应。
// 没有别的 import：pin、aftermath、bond-play 拼字时直接用，不绕回 voice.ts。

/** 附加的事按这个先后挑（数小的先）。 */
export const EXTRA = { pin: 0, wager: 1, name: 2, key: 3 } as const;
export const EXTRA_OPEN = "\uE000";
export const EXTRA_CLOSE = "\uE001";
/** 带这个记号的请求要说得长些（定品、起名、题字、水平突变）：对弈里不套短反应，开局、关键时刻也不压字数。 */
export const LONG = "\uE002";

/** 把一件附加的事包起来再拼进 style。 */
export function extra(kind: keyof typeof EXTRA, text: string): string {
  return `${EXTRA_OPEN}${EXTRA[kind]}${text}${EXTRA_CLOSE}`;
}
