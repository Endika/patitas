#!/usr/bin/env bash
# Comma-separated game-logic files a PR must leave without surviving mutants: every changed
# source file plus every source a changed test imports directly. Only the files listed in
# LOGIC count: rendering, React components and browser glue are checked by looking at them.
set -euo pipefail
base="$1"

LOGIC='^src/(domain|application)/.*\.ts$|^src/infrastructure/(storage|memoryStorage|idbStorage)\.ts$|^src/engine/(math|audio/onset)\.ts$|^src/engine/motion/(routine|fetch|locomotion|ik|poses|gaits)\.ts$|^src/engine/puppy/(behaviour|anatomy|dirt|coat)\.ts$|^src/engine/room/(apart|bodies|ball|crowd|layout|furniture|fpsMeter)\.ts$|^src/presentation/(breedSwitch|debugClock|hints|needsBeat|swatch|tricks|roomStage|useGame|useFleeting)\.ts$|-logic\.ts$'

resolve() {
  local p="$1"
  for c in "$p" "$p.ts" "$p/index.ts"; do [ -f "$c" ] && { echo "$c"; return; }; done
}

# A deleted test counts too, through the imports it had on the base branch.
git diff --name-only --diff-filter=AMRD "$base"...HEAD -- src tests |
  while read -r f; do
    case "$f" in
      tests/*.test.ts | tests/*.test.tsx)
        { [ -f "$f" ] && cat "$f" || git show "$base:$f"; } |
          grep -oE "from '[^']+'" | sed -E "s/from '(.*)'/\1/" |
          while read -r spec; do
            case "$spec" in
              @/*) resolve "src/${spec#@/}" ;;
              .*) resolve "$(realpath -m --relative-to=. "$(dirname "$f")/$spec")" ;;
            esac
          done
        ;;
      *) [ -f "$f" ] && echo "$f" ;;
    esac
  done |
  sed -E 's/\.ts\.ts$/.ts/' |
  { grep -E "$LOGIC" || true; } |
  sort -u |
  paste -sd, -
