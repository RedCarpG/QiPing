# 宣纸贴图的来源

窗底那一层 `.paper`（web/css/base.css，主题的 `--paper-tex`）用。原图来自 [ambientCG](https://ambientcg.com)，许可 [CC0 1.0](https://docs.ambientcg.com/license/)（公有领域，不用署名；这里照样写清来源）。
由 `bench/paper-prepare.py` 下载 2K 的 Color，揉成 1024 × 1024 的灰度 webp（中灰 128 是不变，soft-light 叠在底色上）：浅色用 `xuan.webp`，深色用 `xuan-night.webp`（纤维、云絮减轻，不往暗里去，暗底上不显脏）。

| 文件 | 取了什么 | ambientCG 原图 |
|---|---|---|
| `xuan.webp` | 细颗粒（高通） | [Paper001](https://ambientcg.com/view?id=Paper001) |
| `xuan.webp` | 短纤维、杂点（高通）、纸浆厚薄的一团团（带通） | [Paper002](https://ambientcg.com/view?id=Paper002) |
