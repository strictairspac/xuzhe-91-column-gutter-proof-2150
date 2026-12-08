#!/usr/bin/env bash
# 改稿批次 RV-91 幂等执行入口。可重复运行：
#   bash tools/revision/run-batch.sh            # 重新生成 handoff/ 全部产物
#   bash tools/revision/run-batch.sh --e2e      # 额外用 Playwright 驱动真实 dist 应用走查并导出凭证
set -euo pipefail
cd "$(dirname "$0")/../.."

echo "[1/2] 执行幂等改稿批次（认定线索 -> 落改 -> 试校 -> 补印 diff -> 导出）..."
tsx tools/revision/apply-batch.ts

if [[ "${1:-}" == "--e2e" ]]; then
  echo "[2/2] Playwright 端到端走查真实构建（播种昨日状态 -> 界面改稿 -> 试校 -> 签发 -> 导出）..."
  tsx tools/revision/e2e-app.ts
else
  echo "[2/2] 跳过浏览器端到端（加 --e2e 可运行）。"
fi

echo "完成。交付目录：/workspace/handoff"
