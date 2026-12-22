/** 小笺（web/slip.js）的类型：给测试用。 */
export interface SlipSpec {
  seal: string;
  marks?: string[];
  left?: string;
  text: string;
  label?: string;
  tip?: string;
  cls?: string;
}
/** 她那一句：平常只有 text、tone；换成小笺时带 slip（过关、没过是 SlipSpec；做错了记的是还能错几次）。 */
export interface SlipSay {
  text: string;
  tone?: string;
  slip?: (Partial<SlipSpec> & { failed?: boolean; why?: string; used?: number; total?: number; forgiven?: boolean }) | null;
}
export function slipNode(o: SlipSpec): HTMLDivElement;
export function helpSlip(level: number, text: string): SlipSpec;
export function okSlip(seal: string, left: string, text: string): SlipSpec & { cls: "ok" };
export function rightSlip(errors: number, text: string): SlipSpec & { cls: "ok" };
export function heardOver(say: SlipSay | null | undefined, heard: string): SlipSay;
