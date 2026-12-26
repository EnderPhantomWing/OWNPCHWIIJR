#!/usr/bin/env bash
# 对应 convertToXlsx.bat：把 data/ 下格式化后的 JSON 导出为 xlsx
# 仅本地手动使用，GitHub workflow 不调用；xlsx 属于生成产物，已在 .gitignore 中忽略
# 输出到仓库根目录（cpus_db.xlsx / gpus_db.xlsx / socs_db.xlsx）
#
# 用法:  bash scripts/convertToXlsx.sh      (在任意目录执行均可)
# 依赖:  python3 + openpyxl (pip install openpyxl)
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -z "${PYTHON:-}" ]; then
  if command -v python3 >/dev/null 2>&1; then
    PYTHON=python3
  else
    PYTHON=python
  fi
fi

"$PYTHON" scripts/export_db_xlsx.py data/cpus_db_formatted.json cpus_db.xlsx
"$PYTHON" scripts/export_db_xlsx.py data/gpus_db_formatted.json gpus_db.xlsx
"$PYTHON" scripts/export_db_xlsx.py data/socs_db_formatted.json socs_db.xlsx

echo "json to xlsx complete"
