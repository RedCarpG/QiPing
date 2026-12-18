/** 象棋的一条规则花样（docs/shared-layer-plan.md §5）。 */
export interface Variant {
  id: string;
  name: string;
  layer: "xr" | "jieqi";
  flag?: string;
  key?: string;
  perSide?: boolean;
  for: string[];
  sheet?: { pref: string; id: string; on: string; off: string };
  engines: string[];
}
export const VARIANTS: Variant[];
export function variantById(id: string): Variant | null;
export function sheetVariants(mode: string): (Variant & { sheet: NonNullable<Variant["sheet"]> })[];
export function xrFlags(ids: readonly string[]): Record<string, boolean>;
export function jieqiRulesOf(ids: readonly string[], who?: readonly boolean[] | null): Record<string, boolean | boolean[]>;
export function variantsOfJieqi(rules: Record<string, unknown> | null | undefined): string[];
export function variantsOfPrefs(prefs: Record<string, unknown> | null | undefined, mode: string): string[];
export function jieqiOfRecord(meta: { jieqi?: unknown; variants?: unknown } | null | undefined): { free: boolean; dark: boolean; legless: boolean; pawn: boolean } | null;
export const JIEQI_KEYS: string[];
export const JIEQI_XR_FLAGS: string[];
