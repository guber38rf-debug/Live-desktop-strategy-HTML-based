#!/usr/bin/env bash
set -Eeuo pipefail

BRANCH="feature/settlement-ai-levels"
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

if [[ "$(git branch --show-current)" != "$BRANCH" ]]; then
    echo "ОШИБКА: переключись на ветку $BRANCH"
    read -r -p "Нажми Enter для выхода..."
    exit 1
fi

echo "===== ОБНОВЛЕНИЕ GITHUB ====="

git add -A -- . \
  ':(glob,exclude)**/*.before-*' \
  ':(glob,exclude)**/*.bak' \
  ':(glob,exclude)**/*.tmp' \
  ':(exclude)public/models/trees/optimized/broadleaf_lod0_test.glb' \
  ':(exclude)public/models/trees/realistic_tree.glb' \
  ':(exclude)update-github.sh' \
  ':(exclude)Обновить_GitHub.desktop'

if git diff --cached --quiet; then
    echo "Изменений для отправки нет."
else
    git -c core.hooksPath=/dev/null commit -m "Update project $(date +%Y-%m-%d_%H-%M)"
fi

git push -u origin "$BRANCH"

echo
echo "ГОТОВО: GitHub обновлён."
read -r -p "Нажми Enter для закрытия..."
