#!/usr/bin/env bash
# Comma-separated game-logic files a PR must leave without surviving mutants: every changed
# source file plus the source each changed or deleted test is named after. Engine tests import
# half the engine, so following imports would drag in every file not yet swept; the full sweep
# catches a mutant only another file's test killed. Only the files listed in LOGIC count:
# rendering, React components and browser glue are checked by looking at them.
set -euo pipefail
base="$1"

LOGIC='^src/(domain|application)/.*\.ts$|^src/infrastructure/(storage|memoryStorage|idbStorage)\.ts$|^src/engine/(math|audio/onset)\.ts$|^src/engine/motion/(routine|fetch|locomotion|ik|poses|gaits)\.ts$|^src/engine/puppy/(behaviour|anatomy|dirt|coat)\.ts$|^src/engine/room/(apart|bodies|ball|crowd|layout|furniture|fpsMeter)\.ts$|^src/presentation/(breedSwitch|debugClock|hints|needsBeat|swatch|tricks|roomStage|useGame|useFleeting)\.ts$|-logic\.ts$'

git diff --name-only --diff-filter=AMRD "$base"...HEAD -- src tests |
  while read -r f; do
    case "$f" in
      tests/*.test.ts | tests/*.test.tsx) echo "src/${f#tests/}" | sed -E 's/\.test\.tsx?$/.ts/' ;;
      *) [ -f "$f" ] && echo "$f" ;;
    esac
  done |
  while read -r f; do [ -f "$f" ] && echo "$f"; done |
  { grep -E "$LOGIC" || true; } |
  sort -u |
  paste -sd, -
