#!/usr/bin/env bash
# 对应 decryptAll.bat：下载并解密 CPU / GPU / SoC 数据库
# 输出到 data/ 目录（cpus_db.json / gpus_db.json / socs_db.json 及对应 _formatted.json）
#
# 用法:  bash scripts/decryptAll.sh      (在任意目录执行均可)
# 依赖:  python3 + cryptography 或 pycryptodome (pip install cryptography)
set -euo pipefail

cd "$(dirname "$0")/.."

if [ -z "${PYTHON:-}" ]; then
  if command -v python3 >/dev/null 2>&1; then
    PYTHON=python3
  else
    PYTHON=python
  fi
fi

mkdir -p data

"$PYTHON" scripts/decrypt_ijr_db.py -a cpul -o data/cpus_db.json
"$PYTHON" scripts/decrypt_ijr_db.py -a gpul -o data/gpus_db.json
"$PYTHON" scripts/decrypt_ijr_db.py -a socl -o data/socs_db.json

echo "download and decrypt complete"
