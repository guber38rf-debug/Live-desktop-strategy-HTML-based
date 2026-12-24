#!/usr/bin/env bash
set -Eeuo pipefail

BRANCH="feature/settlement-ai-levels"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
    echo "ОШИБКА: папка не является Git-репозиторием."
    exit 1
}
cd "$ROOT"

CURRENT="$(git branch --show-current)"
if [[ "$CURRENT" != "$BRANCH" ]]; then
    echo "ОШИБКА: активна ветка $CURRENT, нужна $BRANCH"
    exit 1
fi

if [[ -d .git/rebase-merge || -d .git/rebase-apply || -f .git/MERGE_HEAD ]]; then
    echo "ОШИБКА: обнаружена незавершённая операция Git."
    exit 1
fi

echo "===== ПРОВЕРКА ИЗМЕНЕНИЙ ====="
git status --short

git add -A -- . \
    ':(exclude)**/*.before-*' \
    ':(exclude)public/models/trees/optimized/broadleaf_lod0_test.glb' \
    ':(exclude)public/models/trees/realistic_tree.glb'

if git diff --cached --quiet; then
    echo "Новых изменений для отправки нет."
    exit 0
fi

git diff --cached --check

echo "===== ТЕСТЫ ====="
bun run test

echo "===== СБОРКА ====="
bun run build

echo "===== КОММИТ ====="
git commit -m "Update project $(date +%Y-%m-%d_%H-%M)"

echo "===== ОТПРАВКА НА GITHUB ====="
git push -u origin "$BRANCH"

echo "===== ГОТОВО ====="
git status -sb
