# 木纹贴图的来源

web/feel-wood.js 用。都来自 [Poly Haven](https://polyhaven.com)，许可 [CC0 1.0](https://polyhaven.com/license)（公有领域，不用署名；这里照样写清来源）。
由 `bench/wood-prepare.py` 下载 1k 的 Diffuse、Rough，处理成三张灰度 webp（纹转成横着走）：`-c` 明暗（768）、`-h` 高度（明暗的高通，384）、`-g` 光泽（1 − 粗糙度，256）。

| 文件 | 用在哪 | Poly Haven 原图 |
|---|---|---|
| `elm-*.webp` | 浅色主题的桌面（老榆木；用同是环孔材、山形纹的橡木代替） | [Oak Veneer 01](https://polyhaven.com/a/oak_veneer_01) |
| `rosewood-*.webp` | 深色主题的桌面（老红木） | [Rosewood Veneer1](https://polyhaven.com/a/rosewood_veneer1) |
| `kaya-*.webp` | 棋墩的面（榧木一类的浅色细纹） | [Okoume Veneer](https://polyhaven.com/a/okoume_veneer) |
| `jujube-*.webp` | 棋罐、象棋棋盒（枣木一类的红褐细纹） | [Rosewood Veneer 02](https://polyhaven.com/a/rosewood_veneer_02) |
