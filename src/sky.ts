// 光影（docs/board-games-lighting.md §2.2）：把 Cirra 那边的城市经纬度、天气种类报给棋盘页面（{ type: "sky" }），
// 页面的光照层（web/feel-lighting.js）按它算太阳高度、挑窗光。
//   - 城市：cirra.place()（接口 1.1，不用权限）；没设是 null，页面按电脑的钟。
//   - 天气：cirra.weather（接口 1.31，permissions.reads 的 "weather"）；没给权限（调了会出错）、没设城市、还没查到都是 null，
//     页面当晴天。只在小窗开着时听 onChange（有人听主线才每 30 分钟查一次），关了就不听。
//   - place 没有自己的 onChange：城市换了主线会叫 weather.onChange，那时一起重读。
import type { CirraHost, PluginPlace, PluginWeatherKind, PluginWeatherNow } from "cirra-plugins-kit/api";

export type SkyMsg = { type: "sky"; place: { lat: number; lon: number } | null; weather: PluginWeatherKind | null };

/** 城市 → 页面要的经纬度（不合法的当没设）。 */
export function placeOf(p: PluginPlace | null | undefined): SkyMsg["place"] {
  if (!p || !Number.isFinite(p.latitude) || !Number.isFinite(p.longitude)) return null;
  if (Math.abs(p.latitude) > 90 || Math.abs(p.longitude) > 180) return null;
  return { lat: p.latitude, lon: p.longitude };
}

/** 读一次（出错的那一样当没有）。 */
export function readSky(cirra: Pick<CirraHost, "place" | "weather">, w?: PluginWeatherNow | null): SkyMsg {
  let place: SkyMsg["place"] = null;
  try {
    place = placeOf(cirra.place());
  } catch {
    place = null;
  }
  let weather: PluginWeatherKind | null = null;
  try {
    weather = (w === undefined ? cirra.weather.now() : w)?.kind ?? null;
  } catch {
    // 没给天气权限
    weather = null;
  }
  return { type: "sky", place, weather };
}

/**
 * 小窗开着时：马上报一次，天气（或城市）变了再报。回停的（小窗关了叫）。
 * 拿不到 onChange（没给权限）就只报这一次。
 */
export function watchSky(cirra: Pick<CirraHost, "place" | "weather">, post: (m: SkyMsg) => void): () => void {
  post(readSky(cirra));
  let off: (() => void) | null = null;
  try {
    off = cirra.weather.onChange((w) => post(readSky(cirra, w)));
  } catch {
    off = null;
  }
  return () => {
    off?.();
    off = null;
  };
}
