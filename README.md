# 棋枰 QiPing

**五子棋、围棋、象棋，一张中式棋桌。** 在浏览器里直接玩：**[redcarpg.github.io/QiPing](https://redcarpg.github.io/QiPing/)**

- 对手、形势判断、复盘全是本机算法，不调模型，断网也能下。
- 宣纸、榧木、天书三种盘面，深浅两色；桌上有光影，跟着时辰和天气变（窗格的影子、黄昏、夜里、下雨），可以在设置里关掉。
- 棋子从棋罐里拿，落子、吃子、终局都有动画和声音。
- 存档都在本机，可以导出、导入。

<p align="center"><img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/gomoku-five.gif" width="640" alt="五子棋：连成五子，墨晕开写出大字「胜」；窗格的影子落在棋盘上"></p>

## 三种棋

| | 玩法 |
|---|---|
| **五子棋** | 对弈、指点；残局（一道一道的必胜题，对手挑最难缠的挡法） |
| **围棋** | 9 / 13 / 19 路，可让子；对弈、指点；9 路的启蒙课，从气和提子学起 |
| **象棋** | 执红执黑，可让单马、双马、单车等；揭棋；开局库认得几十路开局的名字；启蒙课从每种子怎么走学起 |

| 五子棋 | 围棋 | 象棋 |
|---|---|---|
| <img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/gomoku-day.jpg" alt="五子棋，中午的光，窗格的影子"> | <img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/go-13.jpg" alt="围棋 13 路，上午的光"> | <img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/xiangqi-dusk.jpg" alt="象棋，黄昏的光"> |

<p align="center"><img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/go-capture.gif" width="420" alt="围棋提子：三颗白子被提走"></p>

**难度**：「手下留情」「认真」「全力以赴」几档，或者选「棋逢对手」：对手看你最近几盘下得怎么样，调到和你差不多的水平。三种棋各算各的，你下得越来越好，对手也跟着变强。

**指点**：对手让着你下、悔棋不限、不算成绩。你要走大错前会先拦一句，问「为什么」「这步怎么样」都有回答。

## 下完以后

- **复盘**：一手一手往回看，转折点、大错、好棋都标在盘上，配一条形势折线，每个转折点用一句话讲为什么。
- **再想一手**：停到你的大错那一手，自己再下一次，看换一手会不会好。
- **争一手**：觉得判错了，可以争。后台深算那一手：翻了案，那一手改标「不算错」；没翻案，把罚你的那条线摆在盘上，说清楚为什么。还可以「亲手下」：从那一手接着下，对手全力罚你，到头看你是不是有理。
- **棋谱本**：留下想记住的局，导出成棋谱文件。

| 复盘 | 终局 |
|---|---|
| <img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/review.jpg" alt="五子棋复盘：转折点、形势折线、再想一手"> | <img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/xiangqi-win.gif" width="380" alt="象棋终局：墨晕开，写出大字「胜」，盖上「你胜」的印"> |

## 游历

三种棋各有一趟六层的舆图，一关一关往上走，每层有自己的时辰和天气，最上面是关主。路上靠规则卡过关：出发先挑一张，干粮有限，茶歇能歇一口气；同一路的卡凑齐三张成路，多一条那一路的规则。起雾时盲下，下雨时换成连珠局或揭棋，还会遇上奇遇。

<p align="center"><img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/journey-pick.jpg" width="600" alt="游历：过了一关，拿一张规则卡"></p>

一趟六层，每层的时辰和天气不一样，棋盘上的光跟着变：

<p align="center"><img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/journey-weather.jpg" alt="游历同一盘棋在六层里的样子：白天晴、黄昏阴、黄昏雾、夜里小雨"></p>

## 怎么玩

### 网页版

在线版：[redcarpg.github.io/QiPing](https://redcarpg.github.io/QiPing/)（每次同步自动更新）。存档在你这个浏览器里，换浏览器、清浏览器数据就没了，设置里可以导出、导入；也能装成 PWA，离线打开。

网页版没有接模型：对手只说写好的台词，不能聊天；下棋用自带的算法。

<p align="center"><img src="https://raw.githubusercontent.com/RedCarpG/assets/main/qiping/readme/new-game-dark.jpg" width="720" alt="网页版的新局页，深色，夜里的光"></p>

自己在本机跑要 Node 22 以上：

```sh
npm install
npm run standalone         # 打包到 standalone-dist/
npm run standalone:serve   # 打开 http://127.0.0.1:8730/
```

### 桌面版（Tauri 2）

```sh
npm run standalone:tauri:build   # 要装 Rust 工具链
```

存档写在本机的文件夹里，导出时弹「另存为」，只开一个窗口。

## 开发

```sh
npm run typecheck
npm test                   # 页面测试（*.dom.test.ts）要 Playwright，没装就跳过
```

| 目录 | 是什么 |
|---|---|
| `src/` | 后台（TypeScript）：存档、对局记录、游历、什么时候开口 |
| `web/` | 页面：三种棋的规则、自带引擎、画面、动画、声音、光影 |
| `standalone/` | 网页版、桌面版（Tauri）的宿主 |
| `test/` | 单元测试、页面测试、截图脚本（`node test/screens/shoot-<名字>.mjs`） |
| `bench/` | 自对弈、调难度、题库生成和校验的脚本 |
| `fonts/` | 切字体子集（`python fonts/subset.py <目录>`；界面上新加的字要重切） |

## 第三方

字体都是 SIL Open Font License 1.1，许可原文和版权在 [`web/fonts/OFL.txt`](web/fonts/OFL.txt)：

- 站酷小薇 ZCOOL XiaoWei（题头、页签）
- 思源宋体 Noto Serif SC（正文）
- Cormorant Garamond（题头的西文）
- 马善政 Ma Shan Zheng（对手的话、印章）
- 智莽行 Zhi Mang Xing（终局的大字）

## 许可

这个仓库目前没有开源许可：代码可以看，但保留所有权利。字体按各自的 OFL 许可。

## 关于这个仓库

这里是开发仓库的快照，发版时同步一次。
