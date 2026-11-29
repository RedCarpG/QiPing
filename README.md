# 棋枰 QiPing

和她下五子棋、围棋、象棋。她是桌宠 Cirra 里的角色；棋枰是 Cirra 的一个小游戏插件，也能不接 Cirra、单独在浏览器里玩。

- **三种棋**：五子棋（含残局题）、围棋（9 / 13 / 19 路，可让子）、象棋（可让子、揭棋）。
- **她怎么下**：落子、形势判断、复盘都是本机的算法（自带引擎），不调模型；难度可选，也可以让她照你的水平下（「棋逢对手」）。
- **复盘**：下完能看关键几手，「再想一手」自己重下大错的那一步。
- **启蒙、游历**：从规则学起的几课；按地图一关一关过的游历。
- **手感**：落子、吃子、终局的动画和声音，宣纸、木纹的棋盘，深浅两色。

## 单独运行（网页版）

要 Node 22 以上。

```sh
npm install
npm run standalone         # 打包到 standalone-dist/
npm run standalone:serve   # 打开 http://127.0.0.1:8730/
```

- 存档在浏览器的 IndexedDB 里，设置里能导出、导入。
- 不接模型时她只说写死的台词。
- 象棋只用自带引擎（浏览器起不了别的程序）。

> 现在 `npm install` 还装不上：编译和测试要用的工具包 `cirra-plugins-kit` 还没公开。

桌面版（Tauri 2）在 `standalone/tauri/`：`npm run standalone:tauri:build`，要装 Rust 工具链。

## 开发

```sh
npm run typecheck
npm test                   # 页面测试（*.dom.test.ts）要 Playwright，没装就跳过
```

| 目录 | 是什么 |
|---|---|
| `src/` | 插件后台（TypeScript）：存档、棋缘、对局记录、她什么时候开口 |
| `web/` | 小窗页面：三种棋的规则、自带引擎、画面、动画、声音 |
| `standalone/` | 不接 Cirra 时的宿主：网页版、桌面版（Tauri） |
| `test/` | 单元测试、页面测试、截图脚本（`test/screens/shoot-*.mjs`） |
| `bench/` | 自对弈、题库生成和校验的脚本 |
| `fonts/` | 切字体子集的脚本（`python fonts/subset.py <目录>`） |

在 Cirra 里，插件的 id 是 `board-games`。

## 可选的外部引擎

插件不带、不下载这些程序，只在你自己装了、在设置里指给它时才用：

- **Pikafish**（象棋，GPL v3）
- **Rapfi**（五子棋，GPL v3；网络文件 CC0）

## 第三方

字体都是 SIL Open Font License 1.1，许可原文和版权在 [`web/fonts/OFL.txt`](web/fonts/OFL.txt)：

- 站酷小薇 ZCOOL XiaoWei
- 思源宋体 Noto Serif SC
- Cormorant Garamond
- 马善政 Ma Shan Zheng
- 智莽行 Zhi Mang Xing

## 许可

这个仓库目前没有开源许可：代码可以看，但保留所有权利。字体按各自的 OFL 许可。

## 关于这个仓库

这里是开发仓库的快照，发版时同步一次。
