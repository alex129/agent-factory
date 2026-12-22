#!/usr/bin/env bash
cd "${CLAUDE_PROJECT_DIR:-$PWD}" || exit 0
pnpm install --frozen-lockfile >&2 || echo "eval-install: pnpm install failed" >&2
pnpm exec playwright install chromium >&2 || echo "eval-install: chromium install failed" >&2
exit 0
