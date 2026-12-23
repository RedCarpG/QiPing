// 她下棋时说的台词（docs/minigames.md §2）：平常的小反应、叫不了模型时说这些（模型那一路见 docs/minigames-ai.md）。
// 登记成插件自己的通知来源「棋枰」的台词（接口 1.24 的 pet.react line）：你能在「通知 ▸ 台词」里改、关；
// 这里的是默认几句，主线挑不出来（没登记上、值不够）时用 pickLine 挑的这一句当 say。
// 口气（docs/wording.md「她说话的口气」）：丙「侠气」——话短、有劲、稍夸张；常用的几种按棋缘分三档（tierLine）。

import type { PluginEmotion, PluginLineKind, PluginMoment } from "cirra-plugins-kit/api";

export interface BoardLine extends PluginLineKind {
  moment?: PluginMoment;
}

export const LINES: BoardLine[] = [
  { id: "open-easy", label: "开局（陪你玩）", vars: [], emotion: "happy", moment: "greet", defaults: ["慢慢下，不催你。", "请。今日手下留情。", "不急，慢慢来。"] },
  { id: "open-normal", label: "开局（认真下） · 初识", vars: [], emotion: "happy", moment: "greet", defaults: ["请。", "请吧。", "来。"] },
  { id: "open-normal-1", label: "开局（认真下） · 熟识、棋友", vars: [], emotion: "happy", moment: "greet", defaults: ["请吧。今日手感如何？", "来，过两招。", "这一盘，不让。", "摆好了。请。"] },
  { id: "open-normal-2", label: "开局（认真下） · 老对手、知己", vars: [], emotion: "happy", moment: "greet", defaults: ["又是你。……请。", "来了？坐。", "老规矩，请。", "今日分个高下。"] },
  { id: "open-hard", label: "开局（不留手） · 初识", vars: [], emotion: "neutral", moment: "greet", defaults: ["全力以赴。请。", "今日不留手。"] },
  { id: "open-hard-1", label: "开局（不留手） · 熟识、棋友", vars: [], emotion: "neutral", moment: "greet", defaults: ["想好了？那——请。", "今日不留手。", "全力一战，来。"] },
  { id: "open-hard-2", label: "开局（不留手） · 老对手、知己", vars: [], emotion: "neutral", moment: "greet", defaults: ["全力的我，你见过的。请。", "来，真刀真枪。", "今日不留手。别怪我。"] },
  { id: "open-guide", label: "开局（指点）", vars: [], emotion: "happy", moment: "greet", defaults: ["今日我教你。走坏了我拦。", "慢慢下，走错了我提醒。"] },
  { id: "open-chat", label: "开局（聊天里叫的）", vars: [], emotion: "happy", moment: "greet", defaults: ["你叫的？好，请。", "来一盘？摆好了。"] },
  { id: "good", label: "你下了一步好棋 · 初识", vars: [], emotion: "surprised", defaults: ["嗯。", "好棋。", "……有点意思。"] },
  { id: "good-1", label: "你下了一步好棋 · 熟识、棋友", vars: [], emotion: "surprised", defaults: ["好棋！", "咦？有点意思。", "这一手，漂亮。", "嗯……容我想想。"] },
  { id: "good-2", label: "你下了一步好棋 · 老对手、知己", vars: [], emotion: "surprised", defaults: ["呵，长进了。", "这一手，我服。", "好棋！……可惜碰上我。"] },
  { id: "losing", label: "她要输了 · 初识", vars: [], emotion: "worried", moment: "annoyed", defaults: ["……不妙。", "嗯……难了。"] },
  { id: "losing-1", label: "她要输了 · 熟识、棋友", vars: [], emotion: "worried", moment: "annoyed", defaults: ["啧，失算了。", "好凶的棋。", "不妙不妙……"] },
  { id: "losing-2", label: "她要输了 · 老对手、知己", vars: [], emotion: "worried", moment: "annoyed", defaults: ["啧……你练过了？", "好凶的棋。", "不服。还没完。"] },
  { id: "winning", label: "她要赢了 · 初识", vars: [], emotion: "happy", defaults: ["差不多了。", "胜负快分了。"] },
  { id: "winning-1", label: "她要赢了 · 熟识、棋友", vars: [], emotion: "happy", defaults: ["胜负已分。", "还挡得住吗？", "看出来了吗？"] },
  { id: "winning-2", label: "她要赢了 · 老对手、知己", vars: [], emotion: "happy", defaults: ["这盘是我的了。", "还挡得住吗？", "认了吧？"] },
  { id: "undo", label: "你悔棋", vars: ["left"], emotion: "neutral", defaults: ["落子无悔……罢了，还剩 {left} 次。", "退吧。还剩 {left} 次。", "又悔？还剩 {left} 次。"] },
  { id: "you-blunder", label: "你下了一步坏棋 · 初识", vars: [], emotion: "happy", defaults: ["嗯？", "可惜了。", "这一手……"] },
  { id: "you-blunder-1", label: "你下了一步坏棋 · 熟识、棋友", vars: [], emotion: "happy", defaults: ["破绽！", "可惜了。", "呵，那我不客气了。", "漏了吧？"] },
  { id: "you-blunder-2", label: "你下了一步坏棋 · 老对手、知己", vars: [], emotion: "happy", defaults: ["破绽！", "呵，送上门的。", "这一手，你会后悔。"] },
  { id: "followed", label: "指点：你照她的提示下了", vars: [], emotion: "happy", defaults: ["挡得对。", "嗯，就是这里。", "对。"] },
  { id: "guide-graduate", label: "指点：出师了", vars: [], emotion: "happy", moment: "applaud", defaults: ["……不用我看着了。", "出师了。下回来真的。"] },
  { id: "confirm", label: "指点里拦一下（确定吗？）", vars: [], emotion: "surprised", defaults: ["确定？", "确定下这里？", "再看看？"] },
  { id: "guide-off", label: "指点：你中途退出指点", vars: [], emotion: "neutral", defaults: ["行，不拦你了。这盘照常下。", "好，你自己来。", "不用我看着了？那就认真下。"] },
  { id: "hint-plain", label: "提示（说不了话时）", vars: ["why"], emotion: "neutral", defaults: ["看这里：{why}", "{why}"] },
  { id: "ask-plain", label: "你问的（说不了话时）", vars: ["why"], emotion: "neutral", defaults: ["说不了话……{why}", "嗯……{why}"] },
  { id: "ask-slow", label: "问得太快", vars: [], emotion: "neutral", defaults: ["慢些，我还在想上一句。"] },
  { id: "seal-back", label: "接着下封着的那一局", vars: ["game"], emotion: "happy", moment: "greet", defaults: ["{game}那盘，接着来。", "上回那盘，轮到谁了？", "这盘我记着。接着下。"] },
  { id: "try-open", label: "复盘里从这里接着下", vars: ["turn"], emotion: "happy", defaults: ["从第 {turn} 手接着下。我看着。", "接着下吧，我看着。"] },
  { id: "review-plain", label: "复盘讲解（说不了话时）", vars: ["why"], emotion: "neutral", defaults: ["{why}"] },
  { id: "contest-won", label: "争一手：她看浅了（说不了话时）", vars: ["turn"], emotion: "surprised", defaults: ["……是我看浅了。这手算你的。", "……我看浅了。第 {turn} 手不亏。", "多算几步——是我错了。服。"] },
  { id: "contest-held", label: "争一手：她没看错（说不了话时）", vars: ["why"], emotion: "neutral", defaults: ["再算一遍也一样。{why}", "不是我看错。{why}"] },
  { id: "contest-hand-open", label: "争一手：你要亲手下（开头一句）", vars: ["turn"], emotion: "happy", defaults: ["好，你下。我可不会让着你。", "来，照你的走法下，我全力。"] },
  { id: "contest-hand-won", label: "争一手：亲手下，算你有理（说不了话时）", vars: ["turn"], emotion: "surprised", defaults: ["……好，照你这么下也站得住。这一手算你的。", "下出来了。第 {turn} 手，我收回。"] },
  { id: "contest-hand-held", label: "争一手：亲手下，还是她占着（说不了话时）", vars: [], emotion: "neutral", defaults: ["下到这儿，还是我占着。", "下出来也一样。……不过敢亲手下，有胆色。"] },
  { id: "talk-tired", label: "今天说太多了", vars: [], emotion: "sad", defaults: ["今日话说多了。后面静静陪你下。"] },
  { id: "she-won", label: "她赢了 · 初识", vars: ["moves"], emotion: "happy", moment: "cheer", defaults: ["承让。", "承让了。"] },
  { id: "she-won-1", label: "她赢了 · 熟识、棋友", vars: ["moves"], emotion: "happy", moment: "cheer", defaults: ["承让。再来？", "{moves} 手，承让。", "这盘是我的。"] },
  { id: "she-won-2", label: "她赢了 · 老对手、知己", vars: ["moves"], emotion: "happy", moment: "cheer", defaults: ["承让。不服再来。", "{moves} 手。还来吗？", "又是我。"] },
  { id: "you-won", label: "你赢了 · 初识", vars: ["moves"], emotion: "sad", moment: "pout", defaults: ["输了。……服气。", "你赢了。"] },
  { id: "you-won-1", label: "你赢了 · 熟识、棋友", vars: ["moves"], emotion: "sad", moment: "pout", defaults: ["……服了。下回再战。", "{moves} 手，算你的。", "输了。下回讨回来。"] },
  { id: "you-won-2", label: "你赢了 · 老对手、知己", vars: ["moves"], emotion: "sad", moment: "pout", defaults: ["……这笔账，我记下了。", "好棋力。下回见真章。", "你赢了。……我很高兴。"] },
  { id: "you-won-hard", label: "你赢了不留手的她", vars: ["moves"], emotion: "surprised", moment: "stunned", defaults: ["全力以赴还是输了……佩服。", "{moves} 手赢了全力以赴的我……记住你了。"] },
  // 一局下完的时刻（src/finale.ts）：她险胜、被你翻盘（三种棋共用，没有变量）
  { id: "she-won-close", label: "她险胜", vars: [], emotion: "happy", moment: "relieved", defaults: ["呼……好险。", "赢是赢了……吓我一跳。", "险胜。"] },
  { id: "you-won-comeback", label: "你翻盘赢了", vars: [], emotion: "surprised", moment: "stunned", defaults: ["……明明是我占上风的。", "这都翻得过来？", "好一手翻盘。"] },
  { id: "resign", label: "你认输", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["这就收手了？", "不下了？……承让。", "认输？我还没过瘾。"] },
  { id: "draw", label: "和棋", vars: [], emotion: "neutral", defaults: ["平分秋色。", "下满了，平手。", "不分胜负。再来？"] },
  { id: "draw-agreed", label: "你求和她答应了 · 初识", vars: [], emotion: "neutral", defaults: ["好，和了。", "平手。"] },
  { id: "draw-agreed-1", label: "你求和她答应了 · 熟识、棋友", vars: [], emotion: "neutral", defaults: ["罢了，算你平手。", "好，今日不分高下。"] },
  { id: "draw-agreed-2", label: "你求和她答应了 · 老对手、知己", vars: [], emotion: "neutral", defaults: ["和就和。这笔账留着。", "好，下回再分高下。"] },
  { id: "draw-no", label: "你求和她不答应 · 初识", vars: [], emotion: "happy", defaults: ["不和。", "胜负未分，请。"] },
  { id: "draw-no-1", label: "你求和她不答应 · 熟识、棋友", vars: [], emotion: "happy", defaults: ["求和？休想。", "我占着上风，不和。"] },
  { id: "draw-no-2", label: "你求和她不答应 · 老对手、知己", vars: [], emotion: "happy", defaults: ["想跑？没那么容易。", "这盘我要赢。不和。"] },
  // 围棋（docs/go.md §3.1 的「不叫时（台词）」那一列）
  { id: "go-open-easy", label: "围棋开局（陪你玩）", vars: [], emotion: "happy", moment: "greet", defaults: ["慢慢下，不催你。", "不急，一步一步来。"] },
  { id: "go-open-normal", label: "围棋开局（认真下） · 初识", vars: [], emotion: "happy", moment: "greet", defaults: ["请。", "手谈一局。"] },
  { id: "go-open-normal-1", label: "围棋开局（认真下） · 熟识、棋友", vars: [], emotion: "happy", moment: "greet", defaults: ["来，手谈一局。", "请吧。这一盘不让。"] },
  { id: "go-open-normal-2", label: "围棋开局（认真下） · 老对手、知己", vars: [], emotion: "happy", moment: "greet", defaults: ["又是你。……请。", "来了？坐，手谈一局。"] },
  { id: "go-open-hard", label: "围棋开局（不留手） · 初识", vars: [], emotion: "neutral", moment: "greet", defaults: ["全力以赴。请。", "今日不留手。"] },
  { id: "go-open-hard-1", label: "围棋开局（不留手） · 熟识、棋友", vars: [], emotion: "neutral", moment: "greet", defaults: ["想好了？那——请。", "今日不留手。"] },
  { id: "go-open-hard-2", label: "围棋开局（不留手） · 老对手、知己", vars: [], emotion: "neutral", moment: "greet", defaults: ["来，真刀真枪。", "全力的我，你见过的。"] },
  { id: "go-open-chat", label: "围棋开局（聊天里叫的）", vars: [], emotion: "happy", moment: "greet", defaults: ["你叫的？好，手谈一局。", "摆好了。请。"] },
  { id: "go-open-hc-her", label: "围棋开局（她让你子）", vars: ["stones"], emotion: "happy", moment: "greet", defaults: ["让你 {stones} 子。请。", "{stones} 子摆好了，看你的。"] },
  { id: "go-open-hc-you", label: "围棋开局（你让她子）", vars: ["stones"], emotion: "happy", moment: "greet", defaults: ["你让我 {stones} 子？那不客气了。", "有 {stones} 子垫底，这盘我要了。"] },
  { id: "go-capture-you", label: "围棋：你吃了她一块", vars: ["stones"], emotion: "surprised", defaults: ["啧，{stones} 子……", "{stones} 子，就这么没了？", "我的棋！"] },
  { id: "go-capture-her", label: "围棋：她吃了你一块", vars: ["stones"], emotion: "happy", defaults: ["{stones} 子，收了。", "承让。", "这块，归我了。"] },
  { id: "go-ko", label: "围棋：开劫", vars: [], emotion: "surprised", defaults: ["打劫！找劫材吧。", "劫来了。看谁劫材多。"] },
  { id: "go-endgame", label: "围棋：进入官子", vars: [], emotion: "neutral", defaults: ["收官了。", "大局已定，收官吧。"] },
  { id: "go-pass", label: "围棋：她停一手", vars: [], emotion: "neutral", defaults: ["我停一手。你也停就数子。", "我这边下完了。停。"] },
  { id: "go-dispute", label: "围棋：死活有争议", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["这块还活着。不服接着下。", "我看不是。接着下清楚？"] },
  { id: "go-she-won", label: "围棋：她赢了 · 初识", vars: ["margin", "moves"], emotion: "happy", moment: "cheer", defaults: ["承让，{margin}。", "数完了，我多 {margin}。"] },
  { id: "go-she-won-1", label: "围棋：她赢了 · 熟识、棋友", vars: ["margin", "moves"], emotion: "happy", moment: "cheer", defaults: ["赢 {margin}，承让。再来？", "数完了，{margin}。承让。"] },
  { id: "go-she-won-2", label: "围棋：她赢了 · 老对手、知己", vars: ["margin", "moves"], emotion: "happy", moment: "cheer", defaults: ["{margin}。不服再来。", "又是我，{margin}。"] },
  { id: "go-you-won", label: "围棋：你赢了 · 初识", vars: ["margin", "moves"], emotion: "sad", moment: "pout", defaults: ["输了 {margin}。……服气。", "你赢了 {margin}。"] },
  { id: "go-you-won-1", label: "围棋：你赢了 · 熟识、棋友", vars: ["margin", "moves"], emotion: "sad", moment: "pout", defaults: ["输 {margin}……下回讨回来。", "{margin}，算你的。"] },
  { id: "go-you-won-hard", label: "围棋：你赢了不留手的她", vars: ["margin", "moves"], emotion: "surprised", moment: "stunned", defaults: ["全力以赴还是输了？……服。", "{margin}……记住你了。"] },
  { id: "go-you-won-2", label: "围棋：你赢了 · 老对手、知己", vars: ["margin", "moves"], emotion: "sad", moment: "pout", defaults: ["{margin}……这笔账我记下了。", "你赢了 {margin}。下回见真章。"] },
  { id: "go-her-resign", label: "围棋：她认输", vars: [], emotion: "sad", moment: "dizzy", defaults: ["我认输。……这盘你下得好。", "不下了。是你赢了。"] },
  // 象棋（docs/xiangqi.md §3.1、§7 X1：开局、长将警告、求和、走不了的那几种、终局；局势那些是 X2）
  { id: "xq-open-easy", label: "象棋开局（陪你玩）", vars: [], emotion: "happy", moment: "greet", defaults: ["慢慢想，不催你。", "马走日，象走田。慢慢来。"] },
  { id: "xq-open-normal", label: "象棋开局（认真下） · 初识", vars: [], emotion: "happy", moment: "greet", defaults: ["请。", "红先黑后，请。", "来。"] },
  { id: "xq-open-normal-1", label: "象棋开局（认真下） · 熟识、棋友", vars: [], emotion: "happy", moment: "greet", defaults: ["来，杀一盘！", "请吧。今日手感如何？", "这一盘，不让。"] },
  { id: "xq-open-normal-2", label: "象棋开局（认真下） · 老对手、知己", vars: [], emotion: "happy", moment: "greet", defaults: ["又是你。……请。", "来了？坐，杀一盘。", "今日分个高下。"] },
  { id: "xq-open-hard", label: "象棋开局（不留手） · 初识", vars: [], emotion: "neutral", moment: "greet", defaults: ["全力以赴。请。", "今日算得深。"] },
  { id: "xq-open-hard-1", label: "象棋开局（不留手） · 熟识、棋友", vars: [], emotion: "neutral", moment: "greet", defaults: ["想好了？那——请。", "今日不留手。"] },
  { id: "xq-open-hard-2", label: "象棋开局（不留手） · 老对手、知己", vars: [], emotion: "neutral", moment: "greet", defaults: ["来，真刀真枪。", "全力的我，你见过的。请。"] },
  { id: "xq-open-strong", label: "象棋开局（最强）", vars: [], emotion: "happy", moment: "greet", defaults: ["这一档是 Pikafish。让你一个车？", "最强的我，你赢不了……让你一个车？"] },
  { id: "xq-open-chat", label: "象棋开局（聊天里叫的）", vars: [], emotion: "happy", moment: "greet", defaults: ["你叫的？好，杀一盘！", "摆好了。请。"] },
  { id: "xq-open-hc-her", label: "象棋开局（她让你）", vars: ["what"], emotion: "happy", moment: "greet", defaults: ["让你{what}。请。", "{what}让你了，看你的。"] },
  { id: "xq-open-hc-you", label: "象棋开局（你让她）", vars: ["what"], emotion: "happy", moment: "greet", defaults: ["你让我{what}？那不客气了。", "有{what}在手，这盘我要了。"] },
  { id: "xq-try-open", label: "象棋复盘里从这里接着走", vars: ["turn"], emotion: "happy", defaults: ["从第 {turn} 步接着走。我看着。", "接着走吧，我看着。"] },
  { id: "xq-hc-less", label: "象棋：你连赢三局，她想少让", vars: ["what"], emotion: "surprised", moment: "stunned", defaults: ["再让{what}就没意思了。下盘少让些？", "让你{what}还连输三盘……下盘少让。"] },
  { id: "xq-hc-more", label: "象棋：你连输三局，她想多让", vars: ["what"], emotion: "happy", defaults: ["要不要让你{what}？", "连着三盘了。下盘让你{what}？"] },
  { id: "xq-hc-you-more", label: "象棋：你连赢三局（不让或你让她），她想要你让", vars: ["what"], emotion: "sad", moment: "pout", defaults: ["连赢我三盘了……你让我{what}？", "下盘你让我{what}，如何？"] },
  { id: "xq-hc-you-less", label: "象棋：你让她还连输三局，她想你少让", vars: ["what"], emotion: "happy", defaults: ["你让我{what}，我连赢三盘了。下盘少让些？", "让我太多了。下盘少让。"] },
  { id: "go-hc-less", label: "围棋：你连赢三局，她想少让一子", vars: ["stones"], emotion: "surprised", moment: "stunned", defaults: ["再让就没意思了。下盘让你 {stones} 子？", "连赢三盘了……下盘让你 {stones} 子。"] },
  { id: "go-hc-even", label: "围棋：她让两子你还连赢三局，她想分先", vars: [], emotion: "surprised", moment: "stunned", defaults: ["让两子还连赢三盘……下盘分先？", "下盘不让子了。分先。"] },
  { id: "go-hc-more", label: "围棋：你连输三局，她想多让", vars: ["stones"], emotion: "happy", defaults: ["要不要让你 {stones} 子？", "连着三盘了。下盘让你 {stones} 子？"] },
  { id: "go-hc-you-more", label: "围棋：你连赢三局（分先或你让她），她想要你让", vars: ["stones"], emotion: "sad", moment: "pout", defaults: ["连赢我三盘了……下盘你让我 {stones} 子？", "下盘你让我 {stones} 子，如何？"] },
  { id: "go-hc-you-less", label: "围棋：你让她还连输三局，她想你少让", vars: ["stones"], emotion: "happy", defaults: ["让我太多了，{stones} 子就够。", "让太多了。下盘少让一个，{stones} 子。"] },
  { id: "go-hc-even-you", label: "围棋：你让她两子还连输三局，她想分先", vars: [], emotion: "happy", defaults: ["你让我两子，我连赢三盘了。下盘分先？", "不用让了。下盘分先。"] },
  { id: "xq-check", label: "象棋：她将军 · 初识", vars: [], emotion: "happy", defaults: ["将。", "将军。"] },
  { id: "xq-check-1", label: "象棋：她将军 · 熟识、棋友", vars: [], emotion: "happy", defaults: ["将！", "将军！", "看招——将！", "将！看你怎么解。"] },
  { id: "xq-check-2", label: "象棋：她将军 · 老对手、知己", vars: [], emotion: "happy", defaults: ["将！这回跑不了。", "将军！", "看招——将！"] },
  { id: "xq-checked", label: "象棋：你将她 · 初识", vars: [], emotion: "surprised", defaults: ["嗯。", "咦？"] },
  { id: "xq-checked-1", label: "象棋：你将她 · 熟识、棋友", vars: [], emotion: "surprised", defaults: ["咦？", "好一将。", "来得好。"] },
  { id: "xq-checked-2", label: "象棋：你将她 · 老对手、知己", vars: [], emotion: "surprised", defaults: ["好一将。", "来得好。……还早。", "将我？呵。"] },
  { id: "xq-perpetual", label: "象棋：你长将、长捉第二次重复", vars: [], emotion: "neutral", defaults: ["再来回就是长将了。下次得换一步。", "又是这一步？第三次可不许走了。"] },
  { id: "xq-banned", label: "象棋：长将、长捉第三次走不了", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["长将、长捉不能三次。换一步。", "这步不许再走了。变一着。"] },
  { id: "xq-knight-leg", label: "象棋：蹩马腿", vars: [], emotion: "neutral", defaults: ["蹩马腿，马腿那格有子。", "蹩了马腿，跳不过去。"] },
  { id: "xq-bishop-eye", label: "象棋：塞象眼", vars: [], emotion: "neutral", defaults: ["塞象眼了。", "田字中间有子，象飞不过去。"] },
  { id: "xq-cannon-screen", label: "象棋：炮要隔一个子打", vars: [], emotion: "neutral", defaults: ["炮要隔一个子才能打。", "炮架不对，打不着。"] },
  { id: "xq-pawn-river", label: "象棋：兵没过河不能横走", vars: [], emotion: "neutral", defaults: ["兵没过河，只能往前。", "过了河才能横走。"] },
  { id: "xq-facing", label: "象棋：将帅照面", vars: [], emotion: "surprised", defaults: ["将帅不能照面！", "将帅照面，走不得。"] },
  { id: "xq-self-check", label: "象棋：走了被将军", vars: [], emotion: "neutral", defaults: ["走了这步，你就被将了。", "小心，这步送将。"] },
  { id: "xq-in-check", label: "象棋：先解将", vars: [], emotion: "happy", defaults: ["先解将。", "你被将着，先应将。"] },
  { id: "xq-draw-yes", label: "象棋：你求和她同意", vars: [], emotion: "neutral", defaults: ["好，和了。", "好，这盘平手。"] },
  { id: "xq-draw-no", label: "象棋：你求和她不同意", vars: [], emotion: "happy", defaults: ["不和。我还想赢。", "现在求和？休想。"] },
  { id: "xq-draw-early", label: "象棋：才开局就求和", vars: [], emotion: "surprised", defaults: ["才刚开始，求什么和。", "再下下，这才几步。"] },
  { id: "xq-draw-offer", label: "象棋：她提和", vars: [], emotion: "neutral", defaults: ["这盘磨不动了。和了吧？", "要不……算和棋？"] },
  { id: "xq-draw-on", label: "象棋：你不和，接着下", vars: [], emotion: "happy", defaults: ["好，接着下。", "不和？那我认真了。"] },
  { id: "xq-she-won", label: "象棋：她赢了 · 初识", vars: ["moves", "rounds"], emotion: "happy", moment: "cheer", defaults: ["绝杀。", "承让。"] },
  { id: "xq-she-won-1", label: "象棋：她赢了 · 熟识、棋友", vars: ["moves", "rounds"], emotion: "happy", moment: "cheer", defaults: ["绝杀！", "{rounds} 回合，承让。", "绝杀！再来？"] },
  { id: "xq-she-won-2", label: "象棋：她赢了 · 老对手、知己", vars: ["moves", "rounds"], emotion: "happy", moment: "cheer", defaults: ["绝杀！不服再来。", "{rounds} 回合。还来吗？"] },
  { id: "xq-you-won", label: "象棋：你赢了 · 初识", vars: ["moves", "rounds"], emotion: "sad", moment: "pout", defaults: ["被将死了。……服气。", "输了。"] },
  { id: "xq-you-won-1", label: "象棋：你赢了 · 熟识、棋友", vars: ["moves", "rounds"], emotion: "sad", moment: "pout", defaults: ["……服了。下回再战。", "{rounds} 回合，算你的。"] },
  { id: "xq-you-won-2", label: "象棋：你赢了 · 老对手、知己", vars: ["moves", "rounds"], emotion: "sad", moment: "pout", defaults: ["……这笔账，我记下了。", "好棋力。下回见真章。"] },
  { id: "xq-you-won-hard", label: "象棋：你赢了不留手的她", vars: ["moves", "rounds"], emotion: "surprised", moment: "stunned", defaults: ["全力以赴还是输了……佩服。", "{rounds} 回合赢了全力以赴的我……记住你了。"] },
  { id: "xq-her-resign", label: "象棋：她认输", vars: [], emotion: "sad", moment: "dizzy", defaults: ["我认输。……这盘你下得好。", "不下了。是你赢了。"] },
  { id: "xq-draw", label: "象棋：和棋", vars: [], emotion: "neutral", defaults: ["和了，不分胜负。", "平分秋色。再来？"] },
  // 象棋 X2：关键时刻叫不了模型时（docs/xiangqi.md §3.1 的「不叫时（台词）」那一列）
  { id: "xq-mate-her", label: "象棋：她有杀了", vars: ["steps"], emotion: "happy", defaults: ["{steps} 步之内……", "杀局已成。挡得住吗？"] },
  { id: "xq-missed-mate", label: "象棋：你错过了杀", vars: [], emotion: "surprised", defaults: ["咦？刚才你有杀的……", "好险。……你没看到吧？"] },
  { id: "xq-discover", label: "象棋：她抽将得子", vars: [], emotion: "happy", defaults: ["抽将！这子收了。", "一将一抽，归我了。"] },
  { id: "xq-discover-you", label: "象棋：你抽将得子", vars: [], emotion: "surprised", defaults: ["啧，被抽了。", "一将一抽……好手段。"] },
  { id: "xq-capture-you", label: "象棋：你吃了她的大子", vars: ["what"], emotion: "worried", moment: "annoyed", defaults: ["啧，我的{what}……", "{what}就这么没了？", "我的{what}！"] },
  { id: "xq-capture-her", label: "象棋：她吃了你的大子", vars: ["what"], emotion: "happy", defaults: ["{what}，收了。", "承让。{what}归我。", "这个{what}，笑纳了。"] },
  { id: "xq-sacrifice", label: "象棋：你弃子", vars: [], emotion: "surprised", defaults: ["弃子？有点意思。", "送的……还是下了套？"] },
  { id: "xq-sacrifice-her", label: "象棋：她弃子", vars: [], emotion: "happy", defaults: ["这子送你。敢吃么？", "送你的。吃不吃？"] },
  { id: "xq-threat", label: "象棋：她叫杀", vars: [], emotion: "surprised", defaults: ["小心，下一步有杀。", "这里要出事了。"] },
  { id: "xq-threat-you", label: "象棋：你叫杀", vars: [], emotion: "surprised", defaults: ["呵，想杀我？", "啧，这步有杀。"] },
  { id: "xq-empty-cannon", label: "象棋：空头炮", vars: [], emotion: "surprised", defaults: ["空头炮！", "中路空了。炮架上来了。"] },
  { id: "xq-trade", label: "象棋：兑车", vars: [], emotion: "neutral", defaults: ["车换车，干净。", "兑掉了。看谁马炮好。"] },
  { id: "xq-followed", label: "象棋指点：你照她的提示走了", vars: [], emotion: "happy", defaults: ["照我说的走了。不错。", "对，就是这样。"] },
  { id: "xq-endgame", label: "象棋：进入残局", vars: [], emotion: "neutral", defaults: ["进残局了。一步都不能松。", "子不多了，慢慢磨。"] },
  // 「棋逢对手」（docs/adaptive-level.md §4.6、§4.7）：试探局第一局开局、试探局里往上换了、老玩家第一次开局问一句
  { id: "adapt-first", label: "棋逢对手：头一盘先看看你", vars: [], emotion: "neutral", moment: "greet", defaults: ["……先看看你怎么下。", "先下着，我看看你。"] },
  { id: "adapt-probe-up", label: "棋逢对手：看完了认真下", vars: [], emotion: "surprised", defaults: ["嗯……那我不客气了。", "原来你会下啊。"] },
  { id: "adapt-offer", label: "棋逢对手：问老用户换不换", vars: [], emotion: "neutral", moment: "greet", defaults: ["……换个下法？我照你的水平来。", "多了一档「棋逢对手」，我照你的水平下。"] },
  // 定品（src/pin.ts，docs/board-games/gufeng-refs.md §2）：升品那一局终局以后说的（叫不了模型时）；{name} 品名、{words} 这一品的说法
  { id: "pin-first", label: "定品：头一回给你定品", vars: ["name", "words"], emotion: "happy", defaults: ["给你定个品：「{name}」。{words}", "看了你几盘，定个品——「{name}」。{words}"] },
  { id: "pin-up", label: "定品：升了一品", vars: ["name", "words"], emotion: "happy", moment: "applaud", defaults: ["该给你升一品了：「{name}」。{words}", "「{name}」。{words}"] },
  // 水平突变（docs/adaptive-level.md §6.4，L3）：这一局的终局那句换成这个；<阶段> 0–4 是初识、熟识、棋友、老对手、知己（叫不了模型时）
  { id: "adapt-up-0", label: "你突然下得好多了（初识）", vars: [], emotion: "surprised", defaults: ["……嗯？这几盘不太一样。", "……你这几盘，跟之前不一样。"] },
  { id: "adapt-up-1", label: "你突然下得好多了（熟识）", vars: [], emotion: "surprised", defaults: ["你最近……偷偷练了？", "这几盘怎么回事？你练过了吧。"] },
  { id: "adapt-up-2", label: "你突然下得好多了（棋友）", vars: [], emotion: "surprised", moment: "annoyed", defaults: ["这手哪里学来的？……下盘不让了。", "士别三日。下一盘，我认真了。"] },
  { id: "adapt-up-3", label: "你突然下得好多了（老对手）", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["好。记下了，下一盘你等着。", "……这笔账我记下了。下盘见。"] },
  { id: "adapt-up-4", label: "你突然下得好多了（知己）", vars: [], emotion: "happy", defaults: ["你棋力见长了。……不是客气话。", "……你真的变强了。我很高兴。"] },
  { id: "adapt-down-0", label: "你这几盘手沉（初识）", vars: [], emotion: "neutral", defaults: ["累了就歇会儿。", "……要不歇一会儿？"] },
  { id: "adapt-down-1", label: "你这几盘手沉（熟识）", vars: [], emotion: "worried", defaults: ["今天手有点沉啊。……累了？", "这几盘手不顺。歇一歇吧。"] },
  { id: "adapt-down-2", label: "你这几盘手沉（棋友）", vars: [], emotion: "worried", defaults: ["手不顺就别硬下。来日方长。", "今日先到这儿？改天再来。"] },
  { id: "adapt-down-3", label: "你这几盘手沉（老对手）", vars: [], emotion: "neutral", defaults: ["……今天不算。明天再来，我等你。", "这几盘不算数。养好了再来。"] },
  { id: "adapt-down-4", label: "你这几盘手沉（知己）", vars: [], emotion: "worried", defaults: ["棋又不会跑。累了就去歇着，我等你。", "……去歇会儿吧。我一直在。"] },
  // 棋缘（docs/board-games/bond.md §3.2、§3.3）：开局提一件旧事、到了新的一段、好久没下（叫不了模型时；好久没下一直是台词）
  { id: "bond-long-time", label: "棋缘：好久没下了", vars: ["days"], emotion: "neutral", moment: "greet", defaults: ["……许久未见。手生了吧。", "{days} 天没来了。还记得怎么下吗？"] },
  { id: "poem", label: "开局：她引一句诗（下雨、下雪、黄昏、夜里偶尔）", vars: ["poem"], emotion: "neutral", defaults: ["{poem}。", "……{poem}。"] },
  { id: "bond-recall", label: "棋缘：提一件旧事", vars: ["date", "what"], emotion: "neutral", defaults: ["{date}那回，{what}。", "还记得{date}那回吗？{what}。"] },
  { id: "bond-stage-1", label: "棋缘：熟识", vars: [], emotion: "neutral", moment: "greet", defaults: ["……你的下法，我差不多记住了。", "你爱下哪儿，我大概知道了。"] },
  { id: "bond-stage-2", label: "棋缘：棋友", vars: [], emotion: "happy", moment: "greet", defaults: ["下了这么多盘，该说说你棋上的毛病了。", "以后你下得不好，我可要直说了。"] },
  { id: "bond-stage-3", label: "棋缘：老对手", vars: [], emotion: "neutral", moment: "greet", defaults: ["你赢我的那几盘，我可都记着。", "老对手了，这盘别想轻松。"] },
  { id: "bond-stage-4", label: "棋缘：知己", vars: [], emotion: "happy", moment: "greet", defaults: ["下不下都行。……我都在。", "跟你下棋，输赢都好。"] },
  // 棋缘 Q2（docs/board-games/bond.md §3.3、§3.5）：开局名、赌注、镜子局、快棋超时、每月第一盘、评语；新得的一样她顺口提（叫不了模型时）
  { id: "opening-name", label: "棋缘：开局她叫出这路的名字", vars: ["name"], emotion: "neutral", defaults: ["又是「{name}」。", "「{name}」啊……我记得。", "这路是「{name}」吧。"] },
  { id: "wager-set", label: "棋缘：赌注定下了", vars: ["what"], emotion: "happy", defaults: ["好，就这么说定了。", "赌了。输了可别赖。"] },
  { id: "wager-pay", label: "棋缘：她赌输了，开局先认", vars: [], emotion: "neutral", moment: "greet", defaults: ["……愿赌服输。上一盘算你的。", "说好的，我认。上一盘你赢了。"] },
  { id: "wager-owe-say", label: "棋缘：她赌输了，开局说那一句", vars: ["what"], emotion: "neutral", moment: "greet", defaults: ["……{what}。就这一次，别让我再说。", "{what}。……行了，下棋。"] },
  { id: "wager-refuse", label: "棋缘：你开的赌注她不应", vars: ["what"], emotion: "neutral", moment: "annoyed", defaults: ["{what}？这个不赌。", "赌{what}？不赌。换一样。"] },
  { id: "wager-nick", label: "棋缘：你给那路开局起了外号", vars: ["name"], emotion: "neutral", defaults: ["「{name}」？……随你。", "叫「{name}」就「{name}」。"] },
  { id: "wager-ink", label: "棋缘：你给这盘题了字", vars: [], emotion: "happy", defaults: ["题就题吧，本子上可就留着了。", "写得还行。"] },
  { id: "wager-grip-you", label: "棋缘：你翻她的旧账", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["……那盘的事你还提？", "好好好，那盘算你的。别老翻。"] },
  { id: "wager-grip-her", label: "棋缘：她翻你的旧账", vars: [], emotion: "happy", defaults: ["说起来，上回赌输的是谁来着？", "别忘了，你还有个把柄在我这儿……现在用了。"] },
  { id: "wager-said", label: "棋缘：你认了赌注", vars: [], emotion: "happy", defaults: ["嗯，这还差不多。", "认了就好。这盘重新来。"] },
  { id: "wager-welch", label: "棋缘：你赖账", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["……赖账？我记下了。", "罢了，这次算你的。我记着。"] },
  { id: "mirror-open", label: "棋缘：镜子局开局", vars: [], emotion: "neutral", moment: "greet", defaults: ["这盘我用你的下法。", "这盘照你的习惯下。你自己破给我看。"] },
  { id: "blitz-timeout", label: "限时：你超时了", vars: [], emotion: "happy", defaults: ["时间到。这盘算我的。", "超时了。限时就是限时。"] },
  { id: "bond-month", label: "棋缘：每月第一盘说说上个月", vars: ["n", "won"], emotion: "neutral", moment: "greet", defaults: ["上个月 {n} 盘，你赢 {won} 盘。这个月呢？", "新的一月了。上月你赢了 {won} 盘。"] },
  { id: "bond-critique", label: "棋缘：评语", vars: ["what"], emotion: "neutral", defaults: ["你啊，{what}。我记着。", "你{what}。这路数，我看清了。"] },
  // 棋缘 Q3 邀约（docs/board-games/bond.md §3.8）：按由头说；现在只在你开局时说（退路），有了主线 games.invite 也是桌面气泡那一句
  { id: "invite-grudge", label: "邀约：上一盘她不服", vars: ["what"], emotion: "neutral", moment: "greet", defaults: ["……正想找你。上次那盘我不服。", "上一盘的账，今天算。"] },
  { id: "invite-wager", label: "邀约：还欠着赌注", vars: ["what"], emotion: "happy", moment: "greet", defaults: ["正想找你。欠的那注，还记得吧？", "那一注还欠着。来一盘？"] },
  { id: "invite-journey", label: "邀约：旅途停在半路", vars: ["what"], emotion: "neutral", moment: "greet", defaults: ["那一趟还没走完。接着？", "上回停在半路了，来把它走完。"] },
  { id: "invite-unlock", label: "邀约：有样新的想说", vars: ["what"], emotion: "happy", moment: "greet", defaults: ["正想找你。有样新的想跟你说。", "来得正好，我有个新主意。"] },
  { id: "invite-milestone", label: "邀约：快到整数盘了", vars: ["what"], emotion: "happy", moment: "greet", defaults: ["再下一盘就是个整数了。来？", "这盘下完，就凑个整了。"] },
  { id: "invite-anniversary", label: "邀约：第一盘一年了", vars: ["what"], emotion: "happy", moment: "greet", defaults: ["一年前的今天，我们下了第一盘。", "……一年了。再下一盘？"] },
  { id: "invite-stop", label: "邀约：你拒了三次", vars: [], emotion: "neutral", defaults: ["……那你想下了叫我。", "好。想下了再叫我。"] },
  { id: "unlock-mimic", label: "新得：学你", vars: [], emotion: "neutral", defaults: ["你那几手习惯……我也学着下下看。", "差不多的几手里，我挑像你的那手。"] },
  { id: "unlock-naming", label: "新得：开局起名", vars: [], emotion: "neutral", defaults: ["你老下的那几路，回头我给起个名字。", "你那几路开局，该有个名字了。"] },
  { id: "unlock-wager", label: "新得：赌一盘", vars: [], emotion: "happy", defaults: ["下次开局前，要不要赌点什么？", "光下没意思，以后赌一盘？"] },
  { id: "unlock-wager2", label: "新得：赌得大些", vars: [], emotion: "happy", defaults: ["光赌执后手没意思。以后赌点大的？", "赢的人给你那路开局起个外号，敢不敢？"] },
  { id: "unlock-wager3", label: "新得：欠一句难开口的", vars: [], emotion: "neutral", defaults: ["……以后赌「欠一句」，你挑什么我都认。", "欠一句的话，可以再难开口一点。"] },
  { id: "unlock-critique", label: "新得：评语", vars: [], emotion: "neutral", defaults: ["以后你棋风上的毛病，我一个月说你一回。", "你的毛病我都记着，每月说你一回。"] },
  { id: "unlock-month", label: "新得：这个月", vars: [], emotion: "neutral", defaults: ["以后每个月第一盘，我跟你算算上个月。", "每月第一盘，说说上个月怎么样。"] },
  { id: "unlock-blitz", label: "新得：限时", vars: [], emotion: "happy", defaults: ["想下快的？开新局时有「限时」一行。", "嫌慢？开新局时能挑「限时」。"] },
  { id: "unlock-series", label: "新得：三局两胜", vars: [], emotion: "happy", defaults: ["一盘不过瘾？开新局「细则」里能开三局两胜。", "三局两胜？开新局「细则」里有。"] },
  { id: "unlock-renju", label: "新得：连珠禁手", vars: [], emotion: "neutral", defaults: ["想下正规的？开新局「细则」里有连珠禁手。", "黑棋太占便宜……开新局「细则」里能开禁手。"] },
  { id: "unlock-mirror", label: "新得：镜子局", vars: [], emotion: "neutral", defaults: ["想看你自己的下法？开新局「细则」里有镜子局。", "镜子局：我整盘学你。开新局「细则」里能开。"] },
  // 启蒙（docs/primer.md §8）：讲规则的句子写死在题库里（你改不了）；这些是她的口气，你能改
  { id: "primer-ask-xq", label: "启蒙：第一次选象棋，问你会不会", vars: [], emotion: "neutral", moment: "greet", defaults: ["……你会下象棋吗？", "象棋，你会下吗？"] },
  { id: "primer-open", label: "启蒙：开蒙（第一课开始）", vars: [], emotion: "happy", moment: "greet", defaults: ["那就从棋盘认起。", "第一课，先认棋盘。"] },
  { id: "primer-list", label: "启蒙：回到课表，上次学到哪", vars: ["lesson"], emotion: "neutral", defaults: ["上次学到{lesson}，接着来？", "{lesson}还没学完呢。"] },
  { id: "primer-right", label: "启蒙：做对一道", vars: [], emotion: "neutral", defaults: ["嗯。", "对。", "就是这里。"] },
  { id: "puzzle-right", label: "残局：自己做出来了", vars: [], emotion: "happy", defaults: ["嗯，一手不让。", "好眼力。", "……这么快就看出来了？"] },
  { id: "puzzle-done", label: "残局：看了提示做出来", vars: [], emotion: "neutral", defaults: ["记住这一路了？", "下回自己找。"] },
  { id: "puzzle-stuck", label: "残局：错了三次", vars: [], emotion: "neutral", defaults: ["别急，我摆一遍。", "这道是有点绕。"] },
  // 游历（docs/board-games/journey-design.md §4、speech-ui-code.md §5，R2）：一关开头、过了没过、关主几种状态、接着来；模型那几句叫不了时也用这些
  { id: "journey-start", label: "游历：出发", vars: ["boss"], emotion: "happy", moment: "greet", defaults: ["走吧。顶上那个是我——「{boss}」的我。", "地图在这。走到顶，我等你。"] },
  { id: "journey-resume", label: "游历：接着来", vars: ["level"], emotion: "neutral", defaults: ["接着来。{level}。", "上回停在{level}。来。"] },
  { id: "journey-level", label: "游历：一关开头", vars: ["level"], emotion: "neutral", defaults: ["{level}。", "这一关：{level}。"] },
  { id: "journey-game", label: "游历：一盘开打", vars: ["level"], emotion: "neutral", defaults: ["{level}。来。", "{level}。这一盘我可不让。", "到{level}了。坐，落子。"] },
  { id: "journey-wager", label: "游历：下了赌注开打", vars: [], emotion: "happy", defaults: ["敢赌？有胆色。来。", "下了赌注，那我可认真了。", "哼，输了可别赖。"] },
  { id: "journey-pass", label: "游历：过了一关", vars: [], emotion: "happy", defaults: ["过了。挑一张。", "嗯，往上走。", "这一关算你的。挑一张。", "不错。接着走。"] },
  { id: "journey-pass-bare", label: "游历：过了一关，没有新卡可拿", vars: [], emotion: "happy", defaults: ["过了。接着往上走。", "嗯，往上走。", "不错。接着走。"] },
  { id: "journey-fail", label: "游历：这一关没过", vars: [], emotion: "neutral", defaults: ["没过。重来。", "……再来？", "干粮少了一份。再来。", "不急，再走一回。"] },
  { id: "journey-tea", label: "游历：茶歇", vars: [], emotion: "happy", defaults: ["坐。茶刚好，歇一会儿再走。", "走了这么远，喝口茶。", "不急。歇歇脚，路还长。"] },
  { id: "journey-tea-top", label: "游历：茶歇（再往上是关主）", vars: [], emotion: "happy", defaults: ["喝口茶。再往上，就是我了。", "歇好了再上来，我在顶上等你。", "坐。上面那一盘，我不会让。"] },
  { id: "journey-way", label: "游历：凑成了一路", vars: ["way"], emotion: "surprised", defaults: ["「{way}」成了？这下有点麻烦。", "凑齐了啊。「{way}」，我记下了。", "哼，「{way}」。别高兴太早。"] },
  { id: "journey-tight", label: "游历：手数快用完了", vars: [], emotion: "neutral", defaults: ["只剩三手了，想好再下。", "三手。够不够？", "手数不多了。"] },
  { id: "journey-stone", label: "游历：你用棋子动了她的子", vars: [], emotion: "surprised", defaults: ["哼，还带这样的。", "这一颗用得巧。", "动我的子？记下了。"] },
  { id: "journey-out", label: "游历：这一趟到此为止", vars: ["layer"], emotion: "neutral", moment: "annoyed", defaults: ["到第 {layer} 层。下回走远点。", "这一趟就到这。"] },
  { id: "journey-clear", label: "游历：打通了", vars: [], emotion: "surprised", moment: "applaud", defaults: ["……打通了。服气。", "走到顶了啊。"] },
  { id: "journey-boss-serious", label: "游历：关主「较真」开局", vars: [], emotion: "neutral", moment: "greet", defaults: ["来。", "……开始。"] },
  { id: "journey-boss-tease", label: "游历：关主「捉弄」开局", vars: [], emotion: "happy", moment: "greet", defaults: ["呵，小心脚下。", "局设好了。请。"] },
  { id: "journey-boss-hasty", label: "游历：关主「急性子」开局", vars: [], emotion: "happy", moment: "greet", defaults: ["快些！我可不等人。", "还等什么？落子！"] },
  { id: "journey-boss-guard", label: "游历：关主「护短」开局", vars: [], emotion: "neutral", moment: "greet", defaults: ["别走臭棋。只拦一次。", "来吧。走坏了我会说。"] },
  { id: "journey-boss-mirror", label: "游历：关主「学你」开局", vars: [], emotion: "neutral", moment: "greet", defaults: ["你的下法。……自己破给我看。", "这盘，我照你的样子下。"] },
  { id: "journey-boss-grudge", label: "游历：关主「记仇」开局", vars: [], emotion: "neutral", moment: "greet", defaults: ["上回的账，今日算。", "上次你从这里翻的。这次换我。"] },
  { id: "journey-guard", label: "游历：「护短」拦你一次", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["……确定？这步亏大了。", "等等，这步不行。再想想。"] },
  { id: "journey-reveal", label: "游历：藏车翻出来是车", vars: [], emotion: "surprised", defaults: ["……那个兵是车？！", "咦？藏着一个车。"] },
  { id: "journey-trap", label: "游历：你踩进「捉弄」的坑", vars: [], emotion: "happy", defaults: ["呵，中计了。", "就等你下这里。"] },
  { id: "journey-review", label: "游历：复盘券（旧一趟）", vars: ["how", "moves"], emotion: "neutral", defaults: ["这一关{how}，{moves} 手。棋没留谱，细的讲不了。", "{moves} 手，{how}。下一关看你的。"] },
  { id: "journey-hurry", label: "游历：「急性子」催你", vars: [], emotion: "neutral", defaults: ["快些！", "时辰快到了！", "想好没？"] },
  { id: "journey-unlock", label: "游历：卡池多了一张", vars: ["card"], emotion: "neutral", defaults: ["以后三选一里会有「{card}」了。", "「{card}」，给你放进卡池了。"] },
  { id: "primer-try-right", label: "启蒙：试试看一次就对", vars: [], emotion: "happy", defaults: ["嗯，你已经会了一半。", "原来会的。那我少讲两句。"] },
  // 卡住（错了 3 次、她摆过一遍）宽心的一句：接了模型时是模型说（叫不成就不说），没有模型时说这几句（docs/standalone.md §13）。五子棋的残局是 puzzle-stuck
  { id: "primer-stuck", label: "启蒙：象棋一道题错了三次（没有模型时）", vars: [], emotion: "neutral", defaults: ["不急。再看一遍。", "这道是难一点。", "慢慢来，棋又不跑。"] },
  { id: "primer-stuck-go", label: "启蒙：围棋一道题错了三次（没有模型时）", vars: [], emotion: "neutral", defaults: ["不急，看看气。", "这道是难一点。", "慢慢数，气不会跑。"] },
  { id: "primer-lesson-done", label: "启蒙：一课学完（叫不了模型时）", vars: ["lesson"], emotion: "happy", defaults: ["{lesson}，会了。", "嗯。下一课。"] },
  { id: "primer-done", label: "启蒙：结业", vars: [], emotion: "happy", moment: "applaud", defaults: ["……学完了。以后下指点局，我看着你。", "启蒙学完了。下一盘我看着你下。"] },
  { id: "primer-skip-pass", label: "启蒙：考一道，过了", vars: ["lesson"], emotion: "neutral", defaults: ["{lesson}你会，跳过。", "会的，这课不用学了。"] },
  { id: "primer-skip-miss", label: "启蒙：考一道，没过", vars: [], emotion: "neutral", defaults: ["那这一课还是看看吧。", "差一点。这课学一下。"] },
  { id: "primer-exam-pass", label: "启蒙：结业题全对", vars: [], emotion: "surprised", defaults: ["那不用我从头教了。", "都会？那直接下一盘。"] },
  { id: "primer-exam-miss", label: "启蒙：结业题有错", vars: [], emotion: "neutral", defaults: ["这几课还是看看。", "有几课还得学一下。"] },
  { id: "primer-game", label: "启蒙：第十课那一盘开局", vars: [], emotion: "happy", moment: "greet", defaults: ["我让你两匹马。下完就算学完了。", "最后一课，下一盘。我让你双马。"] },
  { id: "primer-probe", label: "启蒙：学完以后第一盘对弈", vars: [], emotion: "neutral", moment: "greet", defaults: ["学完了？那来下一盘真的，我先看看。", "这回不教了，我先看看你。"] },
  // 围棋的指点局和启蒙（docs/go.md §3.1、§3.2，docs/primer.md §3）
  { id: "go-blunder", label: "围棋：你下了一步大错", vars: [], emotion: "surprised", defaults: ["嗯？这手不对。", "这块要出事了。"] },
  { id: "go-followed", label: "围棋指点：你照她的提示救活、吃掉了一块", vars: [], emotion: "happy", defaults: ["救回来了。下次自己看。", "嗯，就是这里。"] },
  { id: "go-dragon", label: "围棋：一大块棋的死活", vars: [], emotion: "worried", defaults: ["这一大块，生死就在这几手。", "大龙要出事了……"] },
  { id: "go-guide-open", label: "围棋指点局开局", vars: [], emotion: "happy", moment: "greet", defaults: ["慢慢下，走错了我提醒。", "走坏了我拦。请。"] },
  { id: "go-guide-open-give", label: "围棋指点局开局（她让你子）", vars: ["stones"], emotion: "happy", moment: "greet", defaults: ["让你 {stones} 子。走坏了我拦。", "先摆 {stones} 子。走错了我提醒。"] },
  { id: "go-guide-open-take", label: "围棋指点局开局（你让她子）", vars: ["stones"], emotion: "surprised", moment: "greet", defaults: ["让我 {stones} 子？……行，走坏了照样拦你。", "你让我 {stones} 子。那我看着你下。"] },
  { id: "primer-ask-go", label: "启蒙：第一次选围棋，问你会不会", vars: [], emotion: "neutral", moment: "greet", defaults: ["……你会下围棋吗？", "围棋，你会下吗？"] },
  { id: "primer-open-go", label: "启蒙：围棋开蒙（第一课开始）", vars: [], emotion: "happy", moment: "greet", defaults: ["那就从数气开始。", "好，第一课，先数气。"] },
  { id: "primer-game-go", label: "启蒙：围棋第八课那一盘开局", vars: [], emotion: "happy", moment: "greet", defaults: ["我让你 4 子。下完就算学完了。", "最后一课，下一盘 9 路。我让你 4 子。"] },
  // 一盘下完以后（src/aftermath.ts）：终局点评关键一手（叫不了模型时）、下一局开局的情绪（口气档 0 初识 / 1 熟识、棋友 / 2 老对手、知己）、回到桌面后提一句
  { id: "key-blunder", label: "终局：点评关键一手（你的大错）", vars: ["turn", "unit"], emotion: "neutral", defaults: ["第 {turn} {unit}。自己看。", "关键在第 {turn} {unit}……你知道的。"] },
  { id: "key-caught", label: "终局：点评关键一手（你抓住她的失误）", vars: ["turn", "unit"], emotion: "sad", defaults: ["哼，第 {turn} {unit}，被你抓住了。", "……第 {turn} {unit}，算你眼尖。"] },
  { id: "key-turn", label: "终局：点评关键一手（你的好棋）", vars: ["turn", "unit"], emotion: "surprised", defaults: ["第 {turn} {unit}，好棋。", "第 {turn} {unit}……那步漂亮。"] },
  { id: "mood-lost-0", label: "开局：上一盘输给你（初识）", vars: [], emotion: "neutral", moment: "greet", defaults: ["上一盘……这次我会认真的。", "再来一盘吧，这次不一样。"] },
  { id: "mood-lost-1", label: "开局：上一盘输给你（熟识、棋友）", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["上一盘不算，我没认真。", "刚才那盘是让你的。这盘来真的。"] },
  { id: "mood-lost-2", label: "开局：上一盘输给你（老对手、知己）", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["上一盘不算。这盘讨回来。", "别得意，刚才那盘是我手滑。"] },
  { id: "mood-comeback-0", label: "开局：上一盘被你翻盘（初识）", vars: [], emotion: "neutral", moment: "greet", defaults: ["上一盘被你扳回来了……这次小心点。", "上一盘……这次我不会大意了。"] },
  { id: "mood-comeback-1", label: "开局：上一盘被你翻盘（熟识、棋友）", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["上一盘明明是我占上风……不算。", "刚才那盘是我自己送的，不算。"] },
  { id: "mood-comeback-2", label: "开局：上一盘被你翻盘（老对手、知己）", vars: [], emotion: "neutral", moment: "annoyed", defaults: ["上一盘是我送你的。这盘讨回来。", "上一盘，我记着。这次不会了。"] },
  { id: "mood-smug-0", label: "开局：她连赢你几盘（初识）", vars: [], emotion: "happy", moment: "greet", defaults: ["还来？好，请。", "嗯……这盘也请多指教。"] },
  { id: "mood-smug-1", label: "开局：她连赢你几盘（熟识、棋友）", vars: [], emotion: "happy", moment: "greet", defaults: ["又来送一盘？", "还没输够？来。"] },
  { id: "mood-smug-2", label: "开局：她连赢你几盘（老对手、知己）", vars: [], emotion: "happy", moment: "greet", defaults: ["今天打算扳回一盘吗？", "来，看你什么时候赢我。"] },
  { id: "mood-soft-0", label: "开局：你连输了几盘（初识）", vars: [], emotion: "neutral", moment: "greet", defaults: ["慢慢来，不着急。", "这盘慢慢下。"] },
  { id: "mood-soft-1", label: "开局：你连输了几盘（熟识、棋友）", vars: [], emotion: "neutral", moment: "greet", defaults: ["这盘换个下法试试？我看着。", "别急，慢慢想。"] },
  { id: "mood-soft-2", label: "开局：你连输了几盘（老对手、知己）", vars: [], emotion: "neutral", moment: "greet", defaults: ["不急，我陪你多下几盘。", "慢慢下，我又不走。"] },
  { id: "after-you-won", label: "回到桌面：刚才那盘你赢了", vars: ["game"], emotion: "neutral", moment: "pout", defaults: ["那盘{game}……算你赢。", "哼，还在想那盘{game}。"] },
  { id: "after-she-won", label: "回到桌面：刚才那盘她赢了", vars: ["game"], emotion: "happy", moment: "cheer", defaults: ["那盘{game}，下次再来。", "那盘{game}，还想再下吗？"] },
  { id: "after-draw", label: "回到桌面：刚才那盘和了", vars: ["game"], emotion: "neutral", defaults: ["那盘{game}，谁也没赢。", "那盘{game}，下回分高下。"] },
  { id: "after-you-won-key", label: "回到桌面：你赢了，提关键一手", vars: ["game", "turn", "unit"], emotion: "neutral", moment: "pout", defaults: ["第 {turn} {unit}那步……我还在想。", "{game}第 {turn} {unit}，算你厉害。"] },
  { id: "after-she-won-key", label: "回到桌面：她赢了，提关键一手", vars: ["game", "turn", "unit"], emotion: "neutral", moment: "cheer", defaults: ["{game}第 {turn} {unit}，换一下呢？", "第 {turn} {unit}那步，回头再看看？"] },
];

/** 登记成通知来源的台词（PluginLineKind 没有 moment，去掉）。 */
export const LINE_KINDS: PluginLineKind[] = LINES.map(({ moment: _moment, ...kind }) => kind);

const BY_ID = new Map(LINES.map((l) => [l.id, l]));

export interface Said {
  kind: string;
  say: string;
  emotion?: PluginEmotion;
  moment?: PluginMoment;
}

/**
 * 按棋缘分了档的台词（越熟说话越不一样）：基础那一种是初识，`<id>-1` 熟识、棋友，`<id>-2` 老对手、知己。
 * tier 用 aftermath.ts 的 toneOf(阶段)。没分档的回原来的 id。
 */
export function tierLine(id: string, tier: number): string {
  const t = Math.max(0, Math.min(2, Math.round(tier)));
  return t && BY_ID.has(`${id}-${t}`) ? `${id}-${t}` : id;
}

/** 每种台词上一回挑的是第几句：不连着说同一句。 */
const lastPick = new Map<string, number>();

/** 挑一句、填上变量（最多 30 字，接口的上限）；和这种台词上一回挑的那句不一样（有两句以上时）。 */
export function pickLine(id: string, values: Record<string, string | number> = {}, rng: () => number = Math.random): Said | null {
  const kind = BY_ID.get(id);
  if (!kind) return null;
  const n = kind.defaults.length;
  let k = Math.min(n - 1, Math.floor(rng() * n));
  if (n > 1 && lastPick.get(id) === k) k = (k + 1) % n;
  lastPick.set(id, k);
  const raw = kind.defaults[k] ?? kind.defaults[0];
  const say = raw.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? "")).slice(0, 30);
  return { kind: id, say, emotion: kind.emotion, moment: kind.moment };
}

// ── 开局的官话（先一句官话『开阵』『请』……，再接她的开局话）──────────
// 小窗里她开局那一条先写这一句，后面三个点跳着（她在想），她的话到了接在后面；桌面气泡只说她那一句（一个时刻一句）。
// 放在这个文件里：fonts/subset.py 把这里的字切进书法字体（开头那一句用书法写）。

/** 谁先下 → 挑一句。you：你先下（或你受让先走）；her：她先下。 */
export const OPENING_LEADS: Record<"gomoku" | "go" | "xiangqi", Record<"you" | "her", readonly string[]>> = {
  gomoku: { you: ["请。", "请先。"], her: ["我先了。", "先行一步。"] },
  go: { you: ["请。", "请先。"], her: ["我先了。", "先行一步。"] },
  xiangqi: { you: ["开阵。", "请。"], her: ["开阵。", "我先了。"] },
};

export function openingLead(game: "gomoku" | "go" | "xiangqi", herFirst: boolean, rng: () => number = Math.random): string {
  const list = OPENING_LEADS[game][herFirst ? "her" : "you"];
  return list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
}
