#!/usr/bin/env bash
# 背景音乐的文件（docs/board-games/bgm.md §6）：从 Suno 下载的 WAV 处理成 web/music/ 里的 Opus。
# 用法（仓库根目录）：bash bench/bgm-prepare.sh <放 WAV 的目录>
#   目录里的文件名就是出来的名字：day-1.wav → web/music/day-1.opus。名字要和 web/music.js 的 TRACKS 对得上。
# 每一首：去掉开头的静音、结尾超过 1.5 秒的静音 → 头尾淡入淡出（1 秒、1.5 秒）→ 统一响度（EBU R128，两遍）→ Opus。
# 要 ffmpeg（带 libopus）。码率改 KBPS。
set -euo pipefail
SRC="${1:?WAV 目录}"
OUT="web/music"
LUFS=-23
TP=-2
KBPS=64k
mkdir -p "$OUT"
for f in "$SRC"/*.wav; do
  n=$(basename "$f" .wav)
  m=$(ffmpeg -hide_banner -nostats -i "$f" -af "loudnorm=I=$LUFS:TP=$TP:LRA=20:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')
  read -r ii tp lra th off < <(echo "$m" | python3 -c "import sys,json;d=json.load(sys.stdin);print(d['input_i'],d['input_tp'],d['input_lra'],d['input_thresh'],d['target_offset'])")
  af="silenceremove=start_periods=1:start_threshold=-55dB:stop_periods=-1:stop_threshold=-55dB:stop_duration=1.5"
  af="$af,areverse,afade=t=in:d=1.5,areverse,afade=t=in:d=1"
  af="$af,loudnorm=I=$LUFS:TP=$TP:LRA=20:measured_I=$ii:measured_TP=$tp:measured_LRA=$lra:measured_thresh=$th:offset=$off:linear=true,aresample=48000"
  ffmpeg -hide_banner -loglevel error -y -i "$f" -af "$af" -c:a libopus -b:a "$KBPS" -map_metadata -1 "$OUT/$n.opus"
  echo "$n: ${ii} LUFS → $LUFS LUFS, $(du -h "$OUT/$n.opus" | cut -f1)"
done
