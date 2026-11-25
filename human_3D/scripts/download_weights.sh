#!/usr/bin/env bash
# 断点续传下载 TripoSR 权重，连接被重置就自动重试直到下满
cd "/d/lilili_all/ClothTwin/human_3D" || exit 1
URL="https://hf-mirror.com/stabilityai/TripoSR/resolve/main/model.ckpt"
OUT="triposr/weights/model.ckpt"
TARGET=$((1599 * 1024 * 1024))  # 约 1.6GB，留点余量判断
mkdir -p triposr/weights

for i in $(seq 1 60); do
  CUR=$(stat -c%s "$OUT" 2>/dev/null || echo 0)
  if [ "$CUR" -ge "$TARGET" ]; then
    echo "完成: $CUR bytes (第 $i 次检查)"
    break
  fi
  echo "第 $i 次续传，当前 $CUR bytes ..."
  curl -L -sS --max-time 300 --retry 2 --retry-delay 2 \
    -C - -o "$OUT" "$URL" 2>&1 | tail -1
  sleep 1
done

FINAL=$(stat -c%s "$OUT" 2>/dev/null || echo 0)
echo "最终大小: $FINAL bytes = $(( FINAL / 1024 / 1024 )) MB"
