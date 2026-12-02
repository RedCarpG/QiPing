// @ts-check
// 她偶尔引一句古诗（docs/board-games/gufeng-refs.md §9.3）：挑好的一小份诗句、挑哪一句、一阵子不重复、游历每层的地名。
// 纯函数，不碰 DOM、不读钟（时辰、季节、随机数都由叫的那边给），插件那一半（src/index.ts、src/journey*.ts）也用。
// 放在 web/ 是为了字体子集扫得到（fonts/subset.py：页面的字和她的台词两份都切）。
//
// ── 来源和许可 ─────────────────────────────
// 诗文本身是古人的（公有领域）。文字照 chinese-poetry 数据集核对（https://github.com/chinese-poetry/chinese-poetry，
//的 master：全唐诗/poet.tang.*、poet.song.*，宋词/ci.song.*，诗经/shijing.json），繁体换成简体；
// 和通行本不一样的地方照数据集（比如「春草萋萋鹦鹉洲」「啼不尽」「衮衮来」「杨柳春」「连天夜入湖」「忽然一夜」「十里黄云」「渔父对愁眠」）。
// 诗题照数据集，「其几」写在括号里；数据集里的「诗一首」（志南）写通行的「绝句」。
// chinese-poetry 的许可（MIT）：
//   MIT License
//   Copyright (c) 2016 JackeyGao
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
//   files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
//   modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software
//   is furnished to do so, subject to the following conditions:
//   The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
//   OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
//   LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR
//   IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

import { rng, salt } from "./journey/cards.js";
import { journeySkies, layerOfRun, skyOfRun } from "./journey/weather.js";

/**
 * 一句诗。text 不带句末的标点；sky：挂在哪几种天（Cirra 的叫法 clear · cloudy · fog · drizzle · rain · storm · snow，没写=不挑天）；
 * time：day 白天 · dusk 黄昏 · night 夜里（没写=都行）；motif：游历哪一趟（山路 · 雪 · 冷雨）；season：有明显季节的才写，
 * 平时对弈按实际的季节滤掉对不上的（游历不管季节）；place：游历每层的地名从这里摘（§9.3 方案 A）。
 * @typedef {{ id: string, text: string, poet: string, title: string, sky?: string[], time?: string[], motif?: string[], season?: string, place?: string }} Poem
 */

/** @type {readonly Poem[]} */
export const POEMS = Object.freeze([
  // ── 晴
  { id: "huangli", text: "两个黄鹂鸣翠柳，一行白鹭上青天", poet: "杜甫", title: "绝句四首（其三）", sky: ["clear"], time: ["day"], season: "spring", place: "翠柳" },
  { id: "qingchuan", text: "晴川历历汉阳树，春草萋萋鹦鹉洲", poet: "崔颢", title: "黄鹤楼", sky: ["clear"], time: ["day"], place: "晴川" },
  { id: "shuiguang", text: "水光潋滟晴方好，山色空蒙雨亦奇", poet: "苏轼", title: "饮湖上初晴后雨二首（其二）", sky: ["clear", "drizzle"], time: ["day"] },
  { id: "qingkong", text: "晴空一鹤排云上，便引诗情到碧霄", poet: "刘禹锡", title: "秋词二首（其一）", sky: ["clear"], time: ["day"], season: "autumn" },
  { id: "changfeng", text: "长风破浪会有时，直挂云帆济沧海", poet: "李白", title: "行路难三首（其一）", sky: ["clear"] },
  { id: "qingzhou", text: "两岸猿声啼不尽，轻舟已过万重山", poet: "李白", title: "早发白帝城", sky: ["clear"], time: ["day"], motif: ["山路"], place: "万重山" },
  // ── 阴
  { id: "shanyu", text: "溪云初起日沉阁，山雨欲来风满楼", poet: "许浑", title: "咸阳城东楼", sky: ["cloudy", "storm"], time: ["dusk"], motif: ["冷雨"], place: "风满楼" },
  { id: "luomu", text: "无边落木萧萧下，不尽长江衮衮来", poet: "杜甫", title: "登高", sky: ["cloudy"], time: ["day"], season: "autumn" },
  { id: "qinghai", text: "青海长云暗雪山，孤城遥望玉门关", poet: "王昌龄", title: "从军行七首（其四）", sky: ["cloudy"], motif: ["冷雨"], place: "玉门关" },
  { id: "heiyun", text: "黑云压城城欲摧，甲光向日金鳞开", poet: "李贺", title: "雁门太守行", sky: ["cloudy", "storm"], motif: ["冷雨"], place: "孤城" },
  { id: "fuyun", text: "浮云游子意，落日故人情", poet: "李白", title: "送友人", sky: ["cloudy"], time: ["dusk"] },
  // ── 雾
  { id: "wushi", text: "雾失楼台，月迷津渡", poet: "秦观", title: "踏莎行·郴州旅舍", sky: ["fog"], time: ["night"], motif: ["山路"], place: "津渡" },
  { id: "yunshen", text: "只在此山中，云深不知处", poet: "贾岛", title: "寻隐者不遇", sky: ["fog"], time: ["day"], motif: ["山路"], place: "云深处" },
  { id: "lushan", text: "不识庐山真面目，只缘身在此山中", poet: "苏轼", title: "题西林壁", sky: ["fog"], motif: ["山路"], place: "西林" },
  { id: "yanlong", text: "烟笼寒水月笼沙，夜泊秦淮近酒家", poet: "杜牧", title: "泊秦淮", sky: ["fog"], time: ["night"] },
  { id: "nanchao", text: "南朝四百八十寺，多少楼台烟雨中", poet: "杜牧", title: "江南春绝句", sky: ["fog", "drizzle"], place: "烟雨楼" },
  { id: "shuiqiong", text: "行到水穷处，坐看云起时", poet: "王维", title: "终南别业", sky: ["fog", "cloudy"], motif: ["山路"], place: "水穷处" },
  // ── 小雨
  { id: "tianjie", text: "天街小雨润如酥，草色遥看近却无", poet: "韩愈", title: "早春呈水部张十八员外二首（其一）", sky: ["drizzle"], time: ["day"], season: "spring", place: "天街" },
  { id: "zhanyi", text: "沾衣欲湿杏花雨，吹面不寒杨柳风", poet: "志南", title: "绝句", sky: ["drizzle"], time: ["day"], season: "spring" },
  { id: "weicheng", text: "渭城朝雨浥轻尘，客舍青青杨柳春", poet: "王维", title: "渭城曲", sky: ["drizzle"], time: ["day"], place: "渭城" },
  { id: "suoyi", text: "青箬笠，绿蓑衣，斜风细雨不须归", poet: "张志和", title: "渔父", sky: ["drizzle"] },
  { id: "yansuo", text: "竹杖芒鞋轻胜马，谁怕？一蓑烟雨任平生", poet: "苏轼", title: "定风波", sky: ["drizzle", "rain"], motif: ["山路"] },
  { id: "runwu", text: "随风潜入夜，润物细无声", poet: "杜甫", title: "春夜喜雨", sky: ["drizzle"], time: ["night"], season: "spring" },
  { id: "xiyu", text: "细雨鱼儿出，微风燕子斜", poet: "杜甫", title: "水槛遣心二首（其一）", sky: ["drizzle"], time: ["day"] },
  // ── 雨
  { id: "huangmei", text: "黄梅时节家家雨，青草池塘处处蛙", poet: "赵师秀", title: "约客", sky: ["rain"], season: "summer" },
  { id: "qiaoqi", text: "有约不来过夜半，闲敲棋子落灯花", poet: "赵师秀", title: "约客", sky: ["rain"], time: ["night"] },
  { id: "bashan", text: "君问归期未有期，巴山夜雨涨秋池", poet: "李商隐", title: "夜雨寄北", sky: ["rain"], time: ["night"], motif: ["冷雨", "山路"], place: "巴山" },
  { id: "xichuang", text: "何当共剪西窗烛，却话巴山夜雨时", poet: "李商隐", title: "夜雨寄北", sky: ["rain"], time: ["night"], place: "西窗" },
  { id: "yedu", text: "春潮带雨晚来急，野渡无人舟自横", poet: "韦应物", title: "滁州西涧", sky: ["rain"], time: ["dusk"], season: "spring", place: "野渡" },
  { id: "hanyu", text: "寒雨连天夜入湖，平明送客楚山孤", poet: "王昌龄", title: "芙蓉楼送辛渐二首（其一）", sky: ["rain"], time: ["night"], motif: ["冷雨"], place: "楚山" },
  { id: "fengyu", text: "风雨如晦，鸡鸣不已", poet: "诗经", title: "郑风·风雨", sky: ["rain", "storm"], motif: ["冷雨"] },
  { id: "kongshan", text: "空山新雨后，天气晚来秋", poet: "王维", title: "山居秋暝", sky: ["drizzle", "rain"], time: ["dusk"], motif: ["山路"], season: "autumn", place: "空山" },
  // 山路的雨夜（补几句雨夜的山路诗）
  { id: "yejing", text: "野径云俱黑，江船火独明", poet: "杜甫", title: "春夜喜雨", sky: ["drizzle", "rain"], time: ["night"], motif: ["山路"], season: "spring", place: "野径" },
  { id: "baizhong", text: "山中一夜雨，树杪百重泉", poet: "王维", title: "送梓州李使君", sky: ["rain"], time: ["night", "day"], motif: ["山路"], place: "百重泉" },
  { id: "shanguo", text: "雨中山果落，灯下草虫鸣", poet: "王维", title: "秋夜独坐", sky: ["drizzle", "rain"], time: ["night"], motif: ["山路"], season: "autumn" },
  { id: "kongcui", text: "山路元无雨，空翠湿人衣", poet: "王维", title: "阙题二首（其一）", sky: ["fog", "drizzle"], time: ["day"], motif: ["山路"], place: "空翠" },
  { id: "maodian", text: "鸡声茅店月，人迹板桥霜", poet: "温庭筠", title: "商山早行", sky: ["clear"], time: ["night"], motif: ["山路"], place: "茅店" },
  // ── 雷雨
  { id: "tiaozhu", text: "黑云翻墨未遮山，白雨跳珠乱入船", poet: "苏轼", title: "六月二十七日望湖楼醉书五绝（其一）", sky: ["storm"], time: ["day"], season: "summer", place: "望湖楼" },
  { id: "yisheng", text: "游人脚底一声雷，满座顽云拨不开", poet: "苏轼", title: "有美堂暴雨", sky: ["storm"], motif: ["山路"], place: "有美堂" },
  { id: "haili", text: "天外黑风吹海立，浙东飞雨过江来", poet: "苏轼", title: "有美堂暴雨", sky: ["storm"], motif: ["冷雨"] },
  { id: "tiema", text: "夜阑卧听风吹雨，铁马冰河入梦来", poet: "陆游", title: "十一月四日风雨大作二首（其二）", sky: ["rain", "storm"], time: ["night"], motif: ["冷雨"], place: "冰河" },
  { id: "pili", text: "马作的卢飞快，弓如霹雳弦惊", poet: "辛弃疾", title: "破阵子·为陈同甫赋壮词以寄之", sky: ["storm"], motif: ["冷雨"] },
  // ── 雪
  { id: "qianshan", text: "千山鸟飞绝，万径人踪灭", poet: "柳宗元", title: "江雪", sky: ["snow"], time: ["day"], motif: ["雪"], place: "千山" },
  { id: "hanjiang", text: "孤舟蓑笠翁，独钓寒江雪", poet: "柳宗元", title: "江雪", sky: ["snow"], motif: ["雪"], place: "寒江" },
  { id: "lihua", text: "忽然一夜春风来，千树万树梨花开", poet: "岑参", title: "白雪歌送武判官归京", sky: ["snow"], time: ["day"], motif: ["雪"], place: "梨花" },
  { id: "yibei", text: "晚来天欲雪，能饮一杯无", poet: "白居易", title: "问刘十九", sky: ["cloudy", "snow"], time: ["dusk"], motif: ["雪"], season: "winter" },
  { id: "yegui", text: "柴门闻犬吠，风雪夜归人", poet: "刘长卿", title: "逢雪宿芙蓉山主人", sky: ["snow"], time: ["night"], motif: ["雪"], place: "柴门" },
  { id: "cangshan", text: "日暮苍山远，天寒白屋贫", poet: "刘长卿", title: "逢雪宿芙蓉山主人", sky: ["snow", "cloudy"], time: ["dusk"], motif: ["雪"], season: "winter", place: "苍山" },
  { id: "gongdao", text: "欲将轻骑逐，大雪满弓刀", poet: "卢纶", title: "和张仆射塞下曲（其三）", sky: ["snow"], time: ["night"], motif: ["雪"] },
  { id: "zhezhu", text: "夜深知雪重，时闻折竹声", poet: "白居易", title: "夜雪", sky: ["snow"], time: ["night"], motif: ["雪"], place: "折竹" },
  { id: "huangyun", text: "十里黄云白日曛，北风吹雁雪纷纷", poet: "高适", title: "别董大二首（其一）", sky: ["snow"], time: ["dusk"], motif: ["雪"] },
  // 「莫愁前路无知己」拿掉了：雪是上一句的，这一句自己没有景
  { id: "languan", text: "云横秦岭家何在，雪拥蓝关马不前", poet: "韩愈", title: "左迁至蓝关示侄孙湘", sky: ["snow"], motif: ["雪"], place: "蓝关" },
  { id: "feihua", text: "白雪却嫌春色晚，故穿庭树作飞花", poet: "韩愈", title: "春雪", sky: ["snow"], time: ["day"], season: "spring" },
  // ── 白天（不挑天；突兀，那句拿掉了）
  { id: "cenglou", text: "欲穷千里目，更上一层楼", poet: "王之涣", title: "登鹳雀楼", sky: ["clear", "cloudy"], time: ["day", "dusk"], motif: ["山路"], place: "鹳雀楼" },
  { id: "yicun", text: "山重水复疑无路，柳暗花明又一村", poet: "陆游", title: "游山西村", time: ["day"], motif: ["山路"], place: "山西村" },
  { id: "jueding", text: "会当凌绝顶，一览众山小", poet: "杜甫", title: "望岳", sky: ["clear"], time: ["day"], motif: ["山路"], place: "绝顶" },
  // ── 黄昏
  { id: "luori", text: "大漠孤烟直，长河落日圆", poet: "王维", title: "使至塞上", sky: ["clear"], time: ["dusk"], motif: ["冷雨"], place: "长河" },
  { id: "canyang", text: "一道残阳铺水中，半江瑟瑟半江红", poet: "白居易", title: "暮江吟", sky: ["clear"], time: ["dusk"] },
  { id: "shijing", text: "远上寒山石径斜，白云生处有人家", poet: "杜牧", title: "山行", sky: ["clear", "cloudy"], time: ["dusk"], motif: ["山路"], season: "autumn", place: "石径" },
  { id: "fenglin", text: "停车坐爱枫林晚，霜叶红于二月花", poet: "杜牧", title: "山行", sky: ["clear"], time: ["dusk"], motif: ["山路"], season: "autumn", place: "枫林" },
  { id: "fanjing", text: "返景入深林，复照青苔上", poet: "王维", title: "鹿柴", sky: ["clear"], time: ["dusk"], motif: ["山路"], place: "深林" },
  { id: "xiyang", text: "夕阳无限好，只是近黄昏", poet: "李商隐", title: "乐游原", sky: ["clear"], time: ["dusk"], place: "乐游原" },
  // ── 夜里
  { id: "songjian", text: "明月松间照，清泉石上流", poet: "王维", title: "山居秋暝", sky: ["clear"], time: ["night"], motif: ["山路"], place: "松间" },
  { id: "xingchui", text: "星垂平野阔，月涌大江流", poet: "杜甫", title: "旅夜书怀", sky: ["clear"], time: ["night"], place: "平野" },
  { id: "yekuang", text: "野旷天低树，江清月近人", poet: "孟浩然", title: "宿建德江", sky: ["clear"], time: ["night"] },
  { id: "chongsheng", text: "今夜偏知春气暖，虫声新透绿窗纱", poet: "刘方平", title: "夜月", sky: ["clear"], time: ["night"], season: "spring" },
  { id: "mingchan", text: "明月别枝惊鹊，清风半夜鸣蝉", poet: "辛弃疾", title: "西江月·夜行黄沙道中", sky: ["clear"], time: ["night"], motif: ["山路"], season: "summer", place: "黄沙道" },
  { id: "lianying", text: "醉里挑灯看剑，梦回吹角连营", poet: "辛弃疾", title: "破阵子·为陈同甫赋壮词以寄之", time: ["night"], motif: ["冷雨"], place: "连营" },
  { id: "qinyue", text: "秦时明月汉时关，万里长征人未还", poet: "王昌龄", title: "出塞二首（其一）", sky: ["clear"], time: ["night"], motif: ["冷雨"], place: "汉关" },
  { id: "fengqiao", text: "月落乌啼霜满天，江枫渔父对愁眠", poet: "张继", title: "枫桥夜泊", sky: ["clear"], time: ["night"], season: "autumn", place: "枫桥" },
  { id: "loulan", text: "黄沙百战穿金甲，不破楼兰终不还", poet: "王昌龄", title: "从军行七首（其四）", motif: ["冷雨"], place: "楼兰" },
]);

const BY_ID = new Map(POEMS.map((p) => [p.id, p]));
/** 按 id 找一句（找不到 undefined）。 */
export const poemById = (id) => BY_ID.get(id);

/** 三种棋的游历各是哪个母题（web/journey/weather.js 的 MOTIFS：山路、雪、冷雨的战场）。 */
export const POEM_MOTIF = Object.freeze({ gomoku: "山路", go: "雪", xiangqi: "冷雨" });

/** 平时对弈开局她引一句的机会（偶尔）：眼前有景（见 sceneOf）、有贴得上的句子时，每一局开局按这个比例给一句候选。 */
export const POEM_CHANCE = 0.3;
/** 一天最多给几回（按本机日期，只记在内存里）。 */
export const POEM_DAY_MAX = 2;
/** 同一句多久不重复：最近引过的这么多句不再挑（照 src/lines.ts 的台词去重，只记在内存里，Cirra 重开从头记）。 */
export const POEM_RECENT = 24;
/** 算「有景」的天：下雨、下雪、起雾（晴、阴不算，要靠黄昏、夜里）。 */
export const SCENE_SKIES = Object.freeze(["fog", "drizzle", "rain", "storm", "snow"]);

/** 钟点（0–23）→ 时辰：5–16 点白天、17–18 点黄昏、别的夜里。粗算，光照层按太阳算的更准，这里只挑诗用。 */
export function timeOfHour(hour) {
  const h = ((Math.floor(Number(hour) || 0) % 24) + 24) % 24;
  return h >= 5 && h < 17 ? "day" : h >= 17 && h < 19 ? "dusk" : "night";
}

/** 光照层、游历的 phase（0 白天 … 1 夜里）→ 时辰。 */
export const timeOfPhase = (phase) => (phase <= 0 ? "day" : phase >= 1 ? "night" : "dusk");

/** 月份（1–12）→ 季节（spring · summer · autumn · winter）；南半球（lat < 0）倒过来。 */
export function seasonOfMonth(month, lat = 35) {
  const m0 = ((Math.floor(Number(month) || 1) - 1) % 12 + 12) % 12;
  const m = Number(lat) < 0 ? (m0 + 6) % 12 : m0;
  return m >= 2 && m <= 4 ? "spring" : m >= 5 && m <= 7 ? "summer" : m >= 8 && m <= 10 ? "autumn" : "winter";
}

/**
 * 眼前有没有景下雨、下雪、起雾，或者黄昏、夜里，才算有景；
 * 晴天、阴天、不知道天的白天回 null（不引）。回 { sky, time }：sky 只在它算景时留着。
 */
export function sceneOf(sky, time) {
  const s = sky && SCENE_SKIES.includes(sky) ? sky : null;
  if (!s && time !== "dusk" && time !== "night") return null;
  return { sky: s, time };
}

/** 这一句贴不贴得上眼前（天、时辰、季节都不能对不上；景靠天的，句子得写着这个天；景靠时辰的，句子得写着这个时辰）。 */
export function fitsScene(p, sky, time, season = null) {
  if (season && p.season && p.season !== season) return false;
  if (p.time && time && !p.time.includes(time)) return false;
  if (p.sky && sky && !p.sky.includes(sky)) return false;
  const scene = sceneOf(sky, time);
  if (!scene) return false;
  // 有景的天：句子要写着这个天
  if (scene.sky) return !!p.sky?.includes(scene.sky);
  // 景是黄昏、夜里：句子要写着这个时辰；不知道天时不挑写了天的（「明月松间照」可能正下着雨）
  if (!p.time?.includes(time)) return false;
  return sky ? true : !p.sky;
}

/**
 * 这会儿对得上的几句（纯函数）。when：{ sky?, time?, season?, motif? }——
 *   平时（没给 motif）：只回贴得上眼前的（fitsScene）；没有景回 []。
 *   motif：游历的母题（给了只挑这个母题的句子，天对得上的在前，再是时辰对得上的，都没有回这个母题的全部）。
 * @returns {Poem[]}
 */
export function poemsFor(when = {}) {
  const { sky = null, time = null, season = null, motif = null } = when;
  if (motif) {
    const mine = POEMS.filter((p) => p.motif?.includes(motif));
    const bySky = mine.filter((p) => sky && p.sky?.includes(sky) && (!p.time || !time || p.time.includes(time)));
    if (bySky.length) return bySky;
    const half = mine.filter((p) => (sky && p.sky?.includes(sky)) || (!p.sky && p.time && time && p.time.includes(time)));
    return half.length ? half : mine;
  }
  return POEMS.filter((p) => fitsScene(p, sky, time, season));
}

/** 从 list 里挑一句没在 recent（最近引过的 id）里的；都引过了回 null（这阵子不再引，不硬凑）。 */
export function pickPoem(list, recent = [], r = Math.random) {
  const fresh = list.filter((p) => !recent.includes(p.id));
  if (!fresh.length) return null;
  return fresh[Math.min(fresh.length - 1, Math.floor(r() * fresh.length))];
}

/** 引过了：记进最近的（新的在后面，最多 max 句）。回新的一份，不改原来的。 */
export function rememberPoem(recent, id, max = POEM_RECENT) {
  return [...recent.filter((x) => x !== id), id].slice(-max);
}

/** 她说的话里引了这句没有（模型可能改了标点、只引半句）：有一半（逗号前后任一段）原样出现就算。 */
export function quoted(text, poem) {
  if (!text || !poem) return false;
  const flat = (s) => s.replace(/[，。？！、；：「」『』“”\s,.?!…—]/g, "");
  const t = flat(text);
  return poem.text.split(/[，？！]/).some((part) => flat(part).length >= 4 && t.includes(flat(part)));
}

const SKY_SAY = { clear: "天晴着", cloudy: "天阴着", fog: "起了雾", drizzle: "下着小雨", rain: "下着雨", storm: "下着雷雨", snow: "下着雪" };
const TIME_SAY = { day: "白天", dusk: "黄昏", night: "夜里" };

/** 这会儿怎么样（给模型的那半句）：「这会儿下着雨，夜里」；都不知道回「这会儿」。 */
export function nowWords(sky, time) {
  const bits = [sky && SKY_SAY[sky], time && TIME_SAY[time]].filter(Boolean);
  return bits.length ? `这会儿${bits.join("，")}` : "这会儿";
}

/** 给模型的事实里那一句：「这会儿下着雨，夜里，可以引一句：……（赵师秀《约客》）」。 */
export const poemFact = (poem, lead = "这会儿") => `${lead}，可以引一句诗：「${poem.text}」（${poem.poet}《${poem.title}》）`;

/** 给模型的口气：引不引她自己定，引就原句、不讲解。 */
export const POEM_STYLE = "那句诗只在和眼前的天、时辰贴得上、说出来自然时才引（比如雨夜里说「闲敲棋子落灯花」），拿不准就不引，多数时候不引；引就照原句，别讲解、别念诗人和诗题、别说「有句诗说」。";

/**
 * 游历每层的地名（§9.3 方案 A：从诗句里摘的词）。纯函数：同一个种子、同一种棋、同一套天回的一样。
 * skies 是 weather.js 的 journeySkies 回的那一列；回每层一个 { place, poem }（poem 是 id），同一趟不重复。
 * 每层先挑这个母题里天和时辰都对得上的，再挑对得上一样的，都没有就挑这个母题里还没用的。
 */
const WET = ["fog", "drizzle", "rain", "storm"];

/** 只放在最上面两层的地名（山顶、高楼）。 */
export const HIGH_PLACES = ["绝顶", "鹳雀楼"];

export function placeNames(seed, game, skies) {
  const motif = POEM_MOTIF[game] ?? POEM_MOTIF.gomoku;
  const pool = POEMS.filter((p) => p.place && p.motif?.includes(motif));
  const r = rng(salt(seed >>> 0, `place:${game}`));
  const used = new Set();
  return skies.map((sky, k) => {
    const t = timeOfPhase(sky.phase);
    // 一听就是山顶、高处的地名只给最上面两层（以前「绝顶」会排到山脚开局那一层）
    const low = k < skies.length - 2;
    const left = pool.filter((p) => !used.has(p.id) && !(low && !!p.place && HIGH_PLACES.includes(p.place)));
    // 天比时辰要紧（不对）：对得上的天 4、同一路的湿天（雾、小雨、雨、雷雨）3、
    // 没写天 2、写了别的天 0；时辰对得上 1、没写 0.5、对不上 0
    const wet = (k) => WET.includes(k);
    const skyScore = (p) => (!p.sky ? 2 : p.sky.includes(sky.kind) ? 4 : wet(sky.kind) && p.sky.some(wet) ? 3 : 0);
    const score = (p) => skyScore(p) + (p.time ? (p.time.includes(t) ? 1 : 0) : 0.5);
    const best = Math.max(-1, ...left.map(score));
    const top = left.filter((p) => score(p) === best);
    const x = r();
    if (!top.length) return { place: "", poem: "" };
    const p = top[Math.min(top.length - 1, Math.floor(x * top.length))];
    used.add(p.id);
    return { place: p.place, poem: p.id };
  });
}

/** 这一趟每层的地名（placeNames 套上这一趟的天）；没有这一趟回 []。run 是 run.js 的那一份（或页面收到的）。 */
export function placesOfRun(run) {
  if (!run || !run.map) return [];
  const game = run.game ?? "gomoku";
  return placeNames(run.seed, game, journeySkies(run.seed, game, run.map.layers.length, run.serious ?? 0));
}

/** 给模型的事实里那一句：「这一层叫「寒江」，地名取自「孤舟蓑笠翁，独钓寒江雪」（柳宗元《江雪》），想引可以引」；没有地名回 ""。 */
export function placeFact(run) {
  const list = placesOfRun(run);
  const here = list[Math.min(layerOfRun(run), list.length - 1)];
  const poem = here?.poem ? poemById(here.poem) : null;
  if (!poem) return "";
  const sky = skyOfRun(run);
  const t = sky ? timeOfPhase(sky.phase) : null;
  // 那句和这一层的天、时辰对不上（比如晴天的地名碰上下雨）：只说地名，不递那句
  const fits = sky && (!poem.sky || poem.sky.includes(sky.kind)) && (!poem.time || poem.time.includes(/** @type {string} */ (t)));
  return fits
    ? `这一层叫「${here.place}」，地名取自「${poem.text}」（${poem.poet}《${poem.title}》）；贴得上眼前才引，这一趟最多引一次，别讲解`
    : `这一层叫「${here.place}」`;
}
