// @ts-check
// 游历的规则卡（docs/board-games/journey-design.md §4.4，R2 五子棋）：每张卡是规则模块里的一个开关，规则（web/journey/rules.js）、她的搜索
// （web/journey/her.js）、判一关（web/journey/level.js）读同一份；页面、插件、模拟（bench/journey-sim.mjs）都用这一份。不碰 DOM。
//
// 五子棋 13 张（§4.4 的表写「12 张」，表里其实列了 13 行：两张诅咒「盲点」「你受禁手」都在；「小盘」按模拟改成了诅咒）+ 通用 4 张。
// kind：yours 你的规则 · both 双方规则 · see 看得见 · count 次数 · curse 诅咒 · general 通用。
// also：卡面上第二行，这张卡在另一种关里的效果（主要效果在题里的写一盘里的，反过来一样）。
// applies：这张卡在哪种关里起作用（puzzle 题 · game 局、守、奇遇、关主这些下一盘的）；别的关里带着不起作用，三选一照样能拿。
// 游历的规矩：正好五个才算赢（长连不算，标准五子棋）；「长连也算」把它改回自由规则。
// game：这张卡是哪种棋的（gomoku · xiangqi）；没写的两种棋都有（悔一手、通用 4 张）。卡池按棋分（src/journey.ts 每种棋一份）。
//
// 象棋（R3）12 张：§4.4 那张表。「你的规则」四张改的是走法（web/xiangqi-rules.js 的 Position.xr，只放开你那一方，她的搜索用同一套）；
// R5：奇遇格（揭棋小局）有了，「揭她」（界面上叫「翻她」）放出来，加「士象自由」「暗着吃」（§4.9）；这三张只在奇遇的揭棋里起作用
// （applies: ["odd"]），地图上前面没有奇遇格时三选一、棋摊里不出（run.js 的 poolAhead）。
// variant：这张卡开的是象棋花样表（web/games/xiangqi/variants.js）里的哪一条；规则模块（xq-rules.js）照它出开关。
//
// 围棋（R4）12 张：§4.4 那张表（规则在 web/journey/go-rules.js）。改了的：「小盘」——§4.4 写「局从 13 路变 9 路」，可游历的局本来就是
// 9 路（§4.2），所以改成 9 路变 7 路；「试错」和「悔一手」在死活题里都是「错一次不算」，所以「试错」改成多一次错的机会（三次才输）。
// 「旧账」（通用）：有关主「记仇」了，可只有围棋有（插件从「旧事」里找得到一盘围棋的「仇」才出现）。

// 底子（docs/board-games/journey-cards-redesign.md §2，一趟 v2 起）：
//   fine：这张卡「精」的那一级怎么说（有它的卡才能在茶歇磨；磨过以后规则模块读「精」的参数——模拟以前削掉的强版本）；
//   helper：一次性的小帮手（悔一手、预判、预知、透视），挪出了卡池——三选一、棋摊里不再出现；卡还留在表里，是给正在走的旧一趟（v1）用的；
//   「再来一次」也一样（干粮替掉了它）。
//   transcend：第三级「化」怎么说（不同的卡能升不同的级）。有它的卡能磨两次（初 → 精 → 化），只有 fine 的最多到精；
//   run.fine 里同一张记两次就是磨了两次（run.js 的 gradeOf）。现在只有「解局」有。
//   use：消耗卡（解局）：一关里你自己点着用，用了就从手上拿掉（run.js 的 useCard）。

// 路数（journey-cards-redesign.md §3、§11，先做五子棋）：
//   way：这张卡是哪一路的（五子棋：stone 石阵 · lead 先声 · ban 禁手）；没写的不归路数（盲点、通用卡，象棋、围棋的还没分）。
//   手上同一路凑齐 WAY_NEED 张（诅咒也算一张；关主带的、赌注背的不算）就成路，多一条那一路独有的规则（WAYS[..].made），
//   规则模块（rules.js 的 rulesOf，传 hand）读它，她的引擎读同一份。只有新规矩的一趟（run.v = 2）才算。
//   grows：会长的卡（蓄势）。

/** 最多带几张。 */
export const HAND_MAX = 5;

export const CARDS = [
  { id: "undo", name: "悔一手", kind: "count", text: "每关一次悔棋（游历里平时不许悔）。题里是错的那一次不算。", how: "退回你和她各一手。", applies: ["puzzle", "game"], helper: true },
  { id: "double", game: "gomoku", name: "双子", kind: "count", rare: true, text: "每关一次：一手下两颗（两颗不在同一条线上隔 4 格以内）。", how: "两颗都落完才判连五；她不知道你还剩这一次。", applies: ["puzzle", "game"], also: "残局里：多错一次。", fine: "两颗下在哪都行。", way: "lead" },
  { id: "foresee", game: "gomoku", name: "预判", kind: "see", text: "每关一次：标出她下一手最可能的两个点。", how: "标的就是她心里最想下的两点。", applies: ["puzzle", "game"], helper: true },
  { id: "overline", game: "gomoku", name: "长连也算", kind: "both", text: "六连、七连也算赢。", how: "五个以上连着就算赢；题也照这条出。", applies: ["puzzle", "game"], fine: "一盘里只有你的长连算赢，她的不算（题里不变）。", way: "ban" },
  { id: "herRenju", game: "gomoku", name: "她受禁手", kind: "both", rare: true, text: "她执黑时三三、四四、长连不能下（连珠规则）。", how: "她下不了禁点。", applies: ["puzzle", "game"], fine: "一盘里她执白也受禁手（题里不变）。", way: "ban" },
  { id: "rocks", game: "gomoku", name: "落石", kind: "both", text: "每下 10 手，你在一个空格放一块石头，谁都不能下。", how: "每到第 10、20… 手，你先指一个空格，再接着下。", applies: ["puzzle", "game"], also: "残局里：多 1 手。", fine: "每 8 手一块。", way: "stone" },
  { id: "borrow", game: "gomoku", name: "借石", kind: "yours", text: "石头在你的连线里算你的子：一条线借一块。", how: "她也知道你能借；小盘外圈的石头也能借；这一手刚投的石头这一手还不能借。", applies: ["puzzle", "game"], also: "残局里：多 1 手。", fine: "一条线借几块都行。", way: "stone" },
  { id: "toss", game: "gomoku", name: "投石", kind: "count", text: "每关一次：落子之前先放一块石头（哪个空格都行），再照常下这一手。", how: "放下就是石头，谁都不能下；她不知道你还剩这一次。", applies: ["puzzle", "game"], also: "残局里：标一次她最想应的点。", fine: "每关两次。", way: "stone" },
  { id: "mirror", game: "gomoku", name: "镜像开局", kind: "yours", rare: true, text: "她前 2 手必须下在你前 2 手关于天元对称的点（那点下不了时随她）。", how: "只管开局那两手，往后她照常下。", applies: ["puzzle", "game"], also: "残局里：多 1 手。", fine: "管她前 3 手。", way: "ban" },
  { id: "roomy", game: "gomoku", name: "宽裕", kind: "count", text: "限手的题多 2 手。", how: "题的手数 +2。", applies: ["puzzle", "game"], also: "一盘里：限手也多这么多。", fine: "多 3 手。", way: "ban" },
  { id: "first", game: "gomoku", name: "先手", kind: "yours", text: "开局盘上先多一颗你的子（离天元 5 格）。", how: "那一点开局就定了，旁边没有子。", applies: ["puzzle", "game"], also: "残局里：头一手下错不算。", fine: "那颗子就在天元（天元有子时照旧）。", way: "lead" },
  { id: "charge", game: "gomoku", name: "蓄势", kind: "yours", grows: true, text: "每过一道题攒一颗子（最多 2 颗）；下一盘开局摆上，摆在哪个星位你挑。", how: "那一盘过了清零，输了重来还在；星位是四个角上的星和天元里空着的。", applies: ["game"], fine: "守关过了也攒一颗。", way: "lead" },
  { id: "small", game: "gomoku", name: "小盘", kind: "curse", text: "盘变成 13 路（地方小了，她更好挡）。", how: "外面一圈当石头：谁都不能下、算挡住；题也照小盘出。「局」难了一大截。", applies: ["puzzle", "game"], way: "stone" },
  { id: "shallow", game: "gomoku", name: "浅算", kind: "both", rare: true, text: "她这一关只看一步（自己的连续冲四还看得到）。", how: "她这一关只往前看一步；自己连着冲四还看得到。", applies: ["puzzle", "game"], also: "残局里：多错一次。", fine: "她自己的连续冲四也只看 2 步。", way: "ban" },
  { id: "blind", game: "gomoku", name: "盲点", kind: "curse", text: "你下过的子 10 手后在盘上淡掉（记谱里有）。", how: "只是你看不见；规则不变，她本来就看得到。", applies: ["puzzle", "game"] },
  // 解局：消耗卡，题里你自己点；用完就从手上拿掉。三级：初下一步、精下两步、化整条正解（REVEAL_STEPS）
  { id: "jieju", game: "gomoku", name: "解局", kind: "see", use: true, text: "残局里用一次：盘上标出正解的下一步。用完这张就没了。", how: "照现在的题面往下标正解（你下哪、她最顽强地怎么应）；不用就一直留着。", applies: ["puzzle", "game"], also: "一盘里用：标出这一手该下的点。", fine: "标出接下来两步。", transcend: "标出整条正解。" },
  { id: "yourRenju", game: "gomoku", name: "你受禁手", kind: "curse", text: "你执黑时三三、四四、长连不能下，她不受。", how: "禁手判定只管你这一方。", applies: ["puzzle", "game"], way: "ban" },
  // 棋袋的棋子（bag.js 的 STONES）：三选一里挑了就换进袋里（袋里两颗素子换成它），不占手上的位置
  { id: "sTwin", game: "gomoku", name: "对子", kind: "stone", stone: "twin", instant: true, text: "换两颗进袋：下完再跟一颗素子。", how: "跟的那一颗不能和头一颗在同一条线上隔 4 格以内。", applies: ["game"] },
  { id: "sRock", game: "gomoku", name: "磐石", kind: "stone", stone: "rock", instant: true, text: "换两颗进袋：落下的是石头，谁都不能用。", how: "算你下了一手。", applies: ["game"] },
  { id: "sBreak", game: "gomoku", name: "破子", kind: "stone", stone: "break", instant: true, text: "换两颗进袋：落下后拿掉旁边一颗她的子。", how: "旁边是紧挨着的八格。", applies: ["game"] },
  { id: "sTurn", game: "gomoku", name: "化子", kind: "stone", stone: "turn", instant: true, rare: true, text: "换两颗进袋：落下后把旁边一颗她的子变成石头。", how: "旁边是紧挨着的八格。", applies: ["game"] },
  { id: "sGrow", game: "gomoku", name: "养子", kind: "stone", stone: "grow", instant: true, text: "换两颗进袋：这一手连成三个以上，袋里添两颗素子。", how: "添的素子压在袋底。", applies: ["game"] },
  // 象棋（R3）
  { id: "xHorse", game: "xiangqi", variant: "no-hobble", name: "马不蹩腿", kind: "yours", rare: true, text: "你的马不受蹩腿。", how: "她也知道你的马不蹩腿。", applies: ["puzzle", "game"] },
  { id: "xBishop", game: "xiangqi", variant: "bishop-cross", name: "飞象", kind: "yours", text: "你的相能过河（象眼照样不能塞）。", how: "只管你的相，她的象照旧。", applies: ["puzzle", "game"] },
  { id: "xAdvisor", game: "xiangqi", variant: "advisor-out", name: "出宫士", kind: "yours", rare: true, text: "你的仕能出九宫（还是斜走一格，在你这半盘）。", how: "你的仕斜走一格，能出九宫。", applies: ["puzzle", "game"] },
  { id: "xPawn", game: "xiangqi", variant: "pawn-sideways", name: "过河兵", kind: "yours", text: "你的兵一开始就能横走。", how: "只管你的兵，她的卒照旧。", applies: ["puzzle", "game"] },
  { id: "xFace", game: "xiangqi", name: "照面不算", kind: "both", text: "将帅照面也能走（双方）。", how: "将帅照面也不算犯规；题也照这条出（靠照面的杀就不成了）。", applies: ["puzzle", "game"] },
  { id: "xWarn", game: "xiangqi", name: "预知", kind: "see", text: "每关一次：标出她下一步能吃的、能将军的。", how: "照现在的规则把她能吃、能将的着都列出来。", applies: ["game"], helper: true },
  { id: "xReveal", game: "xiangqi", name: "翻她", kind: "both", text: "奇遇的揭棋里只她那一方扣着，你的子都明着。", how: "揭棋只扣她那一方，她自己也不知道扣着的是什么。", applies: ["odd"] },
  { id: "xFree", game: "xiangqi", variant: "free-guard", name: "士象自由", kind: "yours", text: "奇遇的揭棋里，你翻开的士能出九宫、象能过河。", how: "你翻开的士斜走一格哪里都去、翻开的相不管河（扣着的还按位置走）；她算的时候也知道。", applies: ["odd"] },
  { id: "xDark", game: "xiangqi", variant: "dark-capture", name: "暗着吃", kind: "curse", text: "奇遇的揭棋里被吃的暗子不翻开；比子力时你吃掉的暗子不算。", how: "被吃的暗子谁都不知道是什么（这一关完了才翻）；比子力只算你吃的明子。", applies: ["odd"] },
  { id: "xSentry", game: "xiangqi", name: "藏车", kind: "yours", rare: true, text: "你的一个兵其实是车：第一次吃子时翻出来。", how: "哪个兵开局就定了，盘上看不出来；她不偷看，只当它是兵。", applies: ["game"] },
  { id: "xTwo", game: "xiangqi", name: "先走两步", kind: "curse", text: "她开局连走两步（这两步不能吃子、不能将军）。", how: "开局她先走两步，你再走。", applies: ["game"] },
  { id: "xRook", game: "xiangqi", name: "让她一车", kind: "curse", text: "她多一个车（换掉她一个卒；她没有卒时这一关没有这张卡）。", how: "换掉她哪个卒，开局就定了。", applies: ["game"] },
  { id: "xThink", game: "xiangqi", name: "催子", kind: "count", text: "这一关她每步只想 0.5 秒。", how: "她每一步最多想 0.5 秒（本来就想得更快的不变）。", applies: ["game"] },
  // 围棋（R4）
  { id: "gTwice", game: "go", name: "连下", kind: "count", rare: true, text: "每关一次：连着下两手（你下过 10 手以后）。", how: "下完一手先不让她，接着再下一手；她不知道你还剩这一次（和「双子」一样）。开局就连下太强，所以要过了开局。", applies: ["game"] },
  { id: "gKomi", game: "go", name: "贴目", kind: "yours", text: "数子时你多算 3 目。", how: "算进贴目里：终局数子、她算的时候都照这个数。", applies: ["game"], fine: "多算 5 目。" },
  { id: "gCorner", game: "go", name: "占角", kind: "yours", text: "开局你在一个角的二二路上先有一颗子（还是你先下）。", how: "哪个角开局就定了（放在星位太强，挪到二二路）；从摆好的局面接着下的（关主「记仇」）不起作用。", applies: ["game"], fine: "那颗子在星位。" },
  { id: "gZone", game: "go", name: "禁区", kind: "both", text: "前 6 手她不能下在一块 3×3 里（盘上标着）。", how: "那一块开局就定了；她不下在那几点。", applies: ["game"], fine: "管前 10 手。" },
  { id: "gEdge", game: "go", name: "封边", kind: "both", rare: true, text: "前 20 手她不能下在一线（最外一圈）。", how: "她不下一线；你照常能下。", applies: ["game"], fine: "这一盘她一直不能下一线。" },
  { id: "gCaps", game: "go", name: "提子翻倍", kind: "both", text: "数子时，下着当中提掉的子再算一遍。", how: "终局数子再加上各自提过几子；她不知道这条（照平常数）。", applies: ["game"] },
  { id: "gPeek", game: "go", name: "透视", kind: "see", text: "死活题每关一次：先试一手，看她怎么应（不算下了）。", how: "她最难缠的那一应标在盘上；你这一手不成，就标她破的那一手。", applies: ["puzzle"], helper: true },
  { id: "gTries", game: "go", name: "试错", kind: "count", text: "死活题多一次错的机会（错三次才输）。", how: "错一次退回题面；和「悔一手」能叠。", applies: ["puzzle"] },
  { id: "gSmall", game: "go", name: "小盘", kind: "both", text: "「局」从 9 路变 7 路。", how: "地方小，几手就分输赢；要赢的目数照比例减。从摆好的局面接着下的不起作用。", applies: ["game"] },
  { id: "gStone", game: "go", name: "再让一子", kind: "yours", rare: true, text: "「局」从分先变成让先：你执黑先下，她不贴目。", how: "围棋的让一子就是让先（不贴目）；算进贴目里，她算的时候也照这个数。从摆好的局面接着下的不起作用。", applies: ["game"] },
  { id: "gFast", game: "go", name: "快手", kind: "curse", text: "你每手一炷 15 秒的香：局里香尽算你停一手，死活题里香尽算错一次。", how: "香在盘右边烧；暂停（全屏、关小窗）时香也停。", applies: ["puzzle", "game"] },
  // 通用
  { id: "retry", name: "再来一次", kind: "general", text: "这一趟多一次「再来一次」。", how: "拿了就加上，不占位置。", applies: [], instant: true },
  // 退役：「她话少」和过关一点关系没有；「复盘券」是教学，不合「卡只帮过关」。不再进卡池、三选一、棋摊；
  // 留在表里是给正在走的一趟、手上已经有这张的（照旧起作用）
  { id: "hush", name: "她话少", kind: "general", text: "这一趟她只在关主那关用模型说话。", how: "别的关只说台词，省每天的句数。", applies: [], retired: true },
  { id: "review", name: "复盘券", kind: "general", text: "过关后能请她讲这一关的转折点。", how: "只在小窗里说，不占她自己开口的句数。", applies: [], retired: true },
  { id: "grudge", game: "go", name: "旧账", kind: "general", rare: true, text: "顶上的关主换成「记仇」：她拿你翻过她的那一盘找回来。", how: "要「旧事」里有一盘围棋的「仇」（9 路）；现在只有围棋有。", applies: [] },
];

const BY_ID = new Map(CARDS.map((c) => [c.id, c]));
export const cardById = (id) => BY_ID.get(id) ?? null;
/** 这种棋的卡（通用的、没写 game 的也算）。 */
export const cardsOf = (game) => CARDS.filter((c) => !c.game || c.game === game);
/** 这张卡能不能磨（有「精」的那一级）。 */
export const canHone = (id) => !!BY_ID.get(id)?.fine;
/** 这张卡最多磨到第几级：0 初（磨不了）· 1 精 · 2 化。 */
export const maxGrade = (id) => (BY_ID.get(id)?.transcend ? 2 : BY_ID.get(id)?.fine ? 1 : 0);
/** 卡的三级叫什么。 */
export const GRADE_NAME = { base: "初", fine: "精", transcend: "化" };
/** 第几级的名字（0 初 · 1 精 · 2 化）。 */
export const GRADES = [GRADE_NAME.base, GRADE_NAME.fine, GRADE_NAME.transcend];
/** 第 g 级那一句（初是卡面的 text）。 */
export function gradeText(id, g) {
  const c = BY_ID.get(id);
  if (!c) return "";
  return g >= 2 && c.transcend ? c.transcend : g >= 1 && c.fine ? c.fine : c.text;
}
/** 解局每一级标几步（你的几手；化是整条，写成一个够大的数，存得进 JSON）。 */
export const REVEAL_STEPS = [1, 2, 99];
/** 不在卡池里的（一趟 v2 起）：一次性的小帮手、「再来一次」、退役的（她话少、复盘券）。 */
export const offPool = (id) => !!BY_ID.get(id)?.helper || !!BY_ID.get(id)?.retired || !!BY_ID.get(id)?.stone || id === "retry";
export const KIND_NAME = { yours: "你的规则", both: "双方规则", see: "看得见", count: "次数", curse: "诅咒", general: "通用", stone: "棋子" };
/** 棋袋的棋子卡（三选一里挑了换进袋里）。 */
export const STONE_CARDS = CARDS.filter((c) => c.stone).map((c) => c.id);

// ── 路数 ─────────────────────────────

/** 同一路凑齐几张成路。 */
export const WAY_NEED = 3;
/** 蓄势最多攒几颗。 */
export const CHARGE_MAX = 2;
/** 手上有某一路的卡时，三选一里放一张同路的概率。 */
export const WAY_LEAN = 0.1;
/**
 * 路数表。seal：卡面上那一个字的印；made：成路多出的那条规则（name 它的名字，text 写给人看的）。
 * 石墙：每盘开局你先摆一块石头（第 4 步从两块减到一块：借石进来以后石墙的石头就是你的子）；先机：每盘你的头一手连下两颗；宽限：局多 8 手、守少守 3 手（数在 rules.js）。
 */
export const WAYS = {
  stone: { id: "stone", game: "gomoku", name: "石阵", seal: "石", made: { name: "石墙", text: "每盘开局你先摆一块石头（哪个空格都行）。" } },
  lead: { id: "lead", game: "gomoku", name: "先声", seal: "先", made: { name: "先机", text: "每盘你的头一手连下两颗（两颗不在同一条线上隔 4 格以内）。" } },
  ban: { id: "ban", game: "gomoku", name: "禁手", seal: "禁", made: { name: "宽限", text: "局的限手多 8 手，守少守 3 手。" } },
};
/** 这种棋的路数（按表里的顺序）。 */
export const waysOf = (game) => Object.values(WAYS).filter((w) => w.game === game);
/** 这张卡是哪一路的（不归路数回 null）。 */
export const wayOf = (id) => BY_ID.get(id)?.way ?? null;
/** 手上每一路有几张：{ stone: 2, lead: 1 }。 */
export function wayCount(held) {
  const out = {};
  for (const id of held) {
    const w = wayOf(id);
    if (w) out[w] = (out[w] ?? 0) + 1;
  }
  return out;
}
/** 手上成了的路（id 的列表）。 */
export const waysMade = (held) =>
  Object.entries(wayCount(held))
    .filter(([, n]) => n >= WAY_NEED)
    .map(([w]) => w);
/** 拿了这一张（扔掉 drop）会不会新成一条路：回那一路的 id，不会回 null。 */
export function wouldMake(held, id, drop = null) {
  const w = wayOf(id);
  if (!w || held.includes(id)) return null;
  const before = held.filter((x) => x !== drop);
  return !waysMade(before).includes(w) && waysMade([...before, id]).includes(w) ? w : null;
}

/** 互斥（§4.4「冲突的两张不同时出现」）：连珠的两张只能有一张；连珠的黑长连是禁手，和「长连也算」冲突。 */
export const EXCLUSIVE = [
  ["herRenju", "yourRenju"],
  ["overline", "herRenju"],
  ["overline", "yourRenju"],
];
export const conflicts = (a, b) => EXCLUSIVE.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** 这一张和手上的冲突不冲突。 */
export const clashes = (id, held) => held.some((h) => conflicts(id, h));

/**
 * 一开始就有的。原来是「每种棋 6 张 + 通用两张」（§4.6）；底子（v2）把一次性的小帮手（悔一手、预判）和「再来一次」挪出去了。
 * 五子棋按路数给（一开始一条半，journey-cards-redesign.md §11）：先声整条（先手、蓄势、双子）+ 石阵半条（落石、小盘）
 * + 原来就有的宽裕、盲点；「解局」一开始就有。「她话少」退役。
 */
export const START_POOL = ["first", "charge", "double", "rocks", "small", "roomy", "blind", "jieju"];
/** 象棋：挪出悔一手、预知、再来一次，剩 4 张（两张诅咒在里面；通用的「她话少」退役）。 */
export const XQ_START_POOL = ["xThink", "xPawn", "xTwo", "xRook"];
/** 围棋：挪出悔一手、透视、再来一次，剩 4 张（诅咒只有「快手」一张；「她话少」退役）。 */
export const GO_START_POOL = ["gTries", "gKomi", "gCorner", "gFast"];
export const START_POOLS = { gomoku: START_POOL, xiangqi: XQ_START_POOL, go: GO_START_POOL };

/**
 * 别的「做到某件事」解锁（§4.6）。when 是插件判的条件（src/journey.ts 的 unlocksFor）。
 * 旧账要关主「记仇」（以后），现在不解锁。
 */
export const UNLOCKS = [
  // 五子棋按路数解锁：石阵另一半走完第一趟，禁手整条走完 2 趟（以前一张一张解锁过的都留着，存档里记的是卡）
  { card: "toss", when: "walked1", text: "走完第一趟（石阵的另一半）" },
  { card: "borrow", when: "walked1", text: "走完第一趟（石阵的另一半）" },
  { card: "herRenju", when: "walked2", text: "走完 2 趟（禁手这一路）" },
  { card: "overline", when: "walked2", text: "走完 2 趟（禁手这一路）" },
  { card: "shallow", when: "walked2", text: "走完 2 趟（禁手这一路）" },
  { card: "mirror", when: "walked2", text: "走完 2 趟（禁手这一路）" },
  { card: "yourRenju", when: "walked2", text: "走完 2 趟（禁手这一路）" },
];
/** 象棋的解锁（§4.6，条件和五子棋同一套；「解出 10 道」是 3 步杀以上的题）。 */
export const XQ_UNLOCKS = [
  { card: "xHorse", when: "walked1", text: "走完第一趟" },
  { card: "xBishop", when: "cleared1", text: "打通一趟" },
  { card: "xAdvisor", when: "beatTease", text: "在关主「捉弄」那里赢" },
  { card: "xSentry", when: "cleanClear", text: "一趟里不用「悔一手」打通" },
  { card: "xFace", when: "puzzles10", text: "解出 10 道 3 步杀以上的题" },
  // R5：奇遇格（揭棋）有了以后，三张揭棋的卡一起进卡池
  { card: "xReveal", when: "odd", text: "地图上有了奇遇格（走完 2 趟或者到了「棋友」）" },
  { card: "xFree", when: "odd", text: "地图上有了奇遇格（走完 2 趟或者到了「棋友」）" },
  { card: "xDark", when: "odd", text: "地图上有了奇遇格（走完 2 趟或者到了「棋友」）" },
];
/** 围棋的解锁（条件同一套；「解出 10 道」是 3 手以上的死活题）。旧账：到了「老对手」（还要有一盘「仇」才出现在三选一里）。 */
export const GO_UNLOCKS = [
  { card: "gZone", when: "walked1", text: "走完第一趟" },
  { card: "gEdge", when: "cleared1", text: "打通一趟" },
  { card: "gStone", when: "beatTease", text: "在关主「捉弄」那里赢" },
  { card: "gTwice", when: "cleanClear", text: "一趟里不用「悔一手」打通" },
  { card: "gCaps", when: "puzzles10", text: "解出 10 道 3 手以上的死活题" },
  { card: "gSmall", when: "walked3", text: "走完 3 趟" },
  { card: "grudge", when: "stage3", text: "到了「老对手」" },
];
export const UNLOCKS_BY = { gomoku: UNLOCKS, xiangqi: XQ_UNLOCKS, go: GO_UNLOCKS };

// ── 种子 ─────────────────────────────

/** mulberry32：同一个种子出同一串（地图、三选一、落石、挑题都用它）。 */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 一趟的种子 + 一个字符串（格子 id、用途）→ 新的种子。 */
export function salt(seed, text) {
  let h = (seed >>> 0) ^ 0x9e3779b9;
  for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 0x01000193) >>> 0;
  return h >>> 0;
}

/** 洗一份（种子定）。 */
export function shuffled(list, r) {
  const a = list.slice();
  for (let k = a.length - 1; k > 0; k--) {
    const j = Math.floor(r() * (k + 1));
    [a[k], a[j]] = [a[j], a[k]];
  }
  return a;
}

// ── 三选一、棋摊 ─────────────────────────────

/**
 * 过一关的三张（§4.4「拿卡」）：由种子 + 格子定（同一关重来也是这三张）。pool：解锁了的；held：手上的（不再给、冲突的不给）。
 * rare：精英关（三张里必有一张少见的；没有能给的少见的就算了）；curse：这次出一张诅咒的概率（层越高越大、「险途」4 档再加）。
 * ways：按手上的路数偏（见函数里）。三张之间也不冲突。回卡 id 的列表（可能少于 3：池子小的时候）。n：几张（下了赌注过关是 4 张；出发那一次也是这个函数，node 写 "start"）。
 */
export function pickOffer({ seed, node, pool, held, rare = false, curse = 0, n = 3, ways = false }) {
  const r = rng(salt(seed, `pick:${node}`));
  const ok = (id, chosen) => !held.includes(id) && !clashes(id, held) && !clashes(id, chosen) && !chosen.includes(id) && !cardById(id)?.later;
  const goods = shuffled(pool.filter((id) => !!cardById(id) && cardById(id)?.kind !== "curse"), r);
  const curses = shuffled(pool.filter((id) => cardById(id)?.kind === "curse"), r);
  const out = [];
  if (rare) {
    const c = goods.find((id) => cardById(id)?.rare && ok(id, out));
    if (c) out.push(c);
  }
  if (r() < curse) {
    const c = curses.find((id) => ok(id, out));
    if (c) out.push(c);
  }
  // 路数（ways，新规矩的一趟）：手上最多的那一路，按 WAY_LEAN 的概率（第 4 步从七成降到一成）放一张同路的；同一路最多出一张（出发那一次三张就尽量不同路），
  // 凑不满 n 张才放宽。偏不偏用另一串随机数，不带路数的卡池（象棋、围棋）出的和以前一样。
  if (ways) {
    const sameWay = (id) => !!wayOf(id) && out.some((x) => wayOf(x) === wayOf(id));
    const count = wayCount(held);
    const top = Object.keys(count).sort((p, q) => count[q] - count[p])[0];
    const r2 = rng(salt(seed, `way:${node}`));
    if (top && out.length < n && !out.some((x) => wayOf(x) === top) && r2() < WAY_LEAN) {
      const c = goods.find((id) => wayOf(id) === top && ok(id, out));
      if (c) out.push(c);
    }
    for (const id of goods) {
      if (out.length >= n) break;
      if (ok(id, out) && !sameWay(id)) out.push(id);
    }
  }
  for (const id of goods) {
    if (out.length >= n) break;
    if (ok(id, out)) out.push(id);
  }
  return shuffled(out, r);
}

/** 棋摊（§4.1）：一张诅咒（种子定）+ 两张你挑一张的（少见的优先）。拿了就是诅咒 + 你挑的那张。没有能给的诅咒回 null。 */
export function stallOffer({ seed, node, pool, held }) {
  const r = rng(salt(seed, `stall:${node}`));
  const curse = shuffled(pool.filter((id) => cardById(id)?.kind === "curse" && !held.includes(id) && !clashes(id, held)), r)[0];
  if (!curse) return null;
  const after = [...held, curse];
  const goods = shuffled(
    pool.filter((id) => !!cardById(id) && cardById(id)?.kind !== "curse" && !cardById(id)?.later && !after.includes(id) && !clashes(id, after)),
    r,
  ).sort((a, b) => Number(!!cardById(b)?.rare) - Number(!!cardById(a)?.rare));
  const choices = goods.slice(0, 2);
  return choices.length ? { curse, choices } : null;
}

/**
 * 赌注（底子，§2 第 4 条）：进这一关前能背的那一张诅咒（种子 + 格子定，亮给你看，只管这一关）。
 * 只从卡池里的诅咒挑；手上有的、和手上冲突的、在这种关里不起作用的不给（fits(id) 由 run.js 按这一关是什么来判）。没有回 null。
 */
/** @param {{ seed: number, node: string, pool: string[], held: string[], fits?: (id: string) => boolean }} o */
export function wagerOffer({ seed, node, pool, held, fits = () => true }) {
  const r = rng(salt(seed, `wager:${node}`));
  return shuffled(pool.filter((id) => cardById(id)?.kind === "curse" && !held.includes(id) && !clashes(id, held) && fits(id)), r)[0] ?? null;
}
