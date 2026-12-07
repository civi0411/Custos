#!/usr/bin/env bash
set -euo pipefail

# Enforce product/package naming while reporting the staged Goose compatibility debt.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"
for root in platform apps sdk workbenches; do
  [[ -d "$root" ]] || { echo "ERROR: missing source root $root" >&2; exit 1; }
done
failures=0

cargo_status=0
grep -rnIE \
  --include='Cargo.toml' \
  --exclude-dir=node_modules \
  --exclude-dir=dist \
  --exclude-dir=target \
  --exclude-dir=.git \
  '^name[[:space:]]*=[[:space:]]*"goose([_-]|"|$)' \
  platform apps sdk workbenches || cargo_status=$?
if [[ "$cargo_status" -eq 0 ]]; then
  echo "ERROR: Rust package/library targets owned by Custos must use a Custos name." >&2
  failures=1
elif [[ "$cargo_status" -ne 1 ]]; then
  echo "ERROR: Cargo.toml naming check failed to run (grep exit $cargo_status)." >&2
  failures=1
fi

pkg_status=0
grep -rnIE \
  --include='package.json' \
  --exclude-dir=node_modules \
  --exclude-dir=dist \
  --exclude-dir=target \
  --exclude-dir=.git \
  '"name"[[:space:]]*:[[:space:]]*"(@[^"/]+/)?goose([_-]|"|$)' \
  apps/desktop/ui apps/mobile/ui || pkg_status=$?
if [[ "$pkg_status" -eq 0 ]]; then
  echo "ERROR: Custos-owned application packages must not use Goose product names." >&2
  failures=1
elif [[ "$pkg_status" -ne 1 ]]; then
  echo "ERROR: package.json naming check failed to run (grep exit $pkg_status)." >&2
  failures=1
fi

legacy_roots=()
for root in platform apps sdk workbenches xtask config packages examples evals; do
  [[ -d "$root" ]] && legacy_roots+=("$root")
done
legacy_files=0
if [[ "${#legacy_roots[@]}" -gt 0 ]]; then
  legacy_files="$({ grep -rilI \
    --exclude-dir=node_modules \
    --exclude-dir=dist \
    --exclude-dir=target \
    --exclude-dir=.git \
    'goose' "${legacy_roots[@]}" 2>/dev/null || true; } | wc -l | tr -d ' ')"
fi
echo "Goose-named compatibility/debt files: ${legacy_files}"
echo "Classify these with docs/research/upstream-dissection.md and docs/status/README.md; the count is informational until the compatibility exit gate."

if [[ "$failures" -ne 0 ]]; then
  exit 1
fi

echo "Naming checks passed."
