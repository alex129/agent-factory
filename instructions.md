## Reglas inquebrantables

- Conventional commits (semantic-release automático)
- NUNCA non-null assertions (`!`) — manejar null/undefined explícitamente
- NUNCA barrel files (`index.ts`), sin excepción — tampoco en `packages/shared` ni `packages/ui`: se importan por el subpath del fichero que declara el símbolo (`@packages/shared/domain/<ruta>`, `@packages/ui/components/<fichero>`)
- NUNCA comentarios ni JSDoc — el código debe ser autoexplicativo; refactorizar (renombrar/extraer) en vez de comentar. Única excepción: directivas de linter/compilador (`biome-ignore`, `@ts-expect-error`)
- NUNCA commits sin orden explícita del usuario — `/task <FLUX-XXX>` sin `--no-pr` es esa orden (entrega automática: commits, push y PR)
- SIEMPRE `Nullable<T>` en vez de `T | null`
- SIEMPRE pnpm desde la raíz del monorepo (nunca npm excepto en apps/mobile)
- NUNCA `cd` y una redirección de salida (`>`, `>>`, `2>&1`, `2>/dev/null`) en el mismo comando — dispara una aprobación manual imposible de silenciar y `danger-guard` lo deniega; usa rutas absolutas, `git -C <dir>`, `pnpm --dir <dir>`/`--filter` o `npm --prefix <dir>`. `cd apps/mobile && npm test` (sin redirección) sí vale

## Pipeline

`/task <FLUX-XXX>` — Pipeline completo (detecta entorno automáticamente) con entrega automática: commits, push, Preflight y PR lista para revisión, nunca mergeada

`/task <FLUX-XXX> --no-pr` — Igual, pero se detiene en el resultado final: commits solo con orden explícita, sin push, PR, archivo ni paso a In Review

### Test commands

| Entorno | Comando |
|---------|---------|
| Backend unit | `pnpm --filter backend test` |
| Backend integration | `pnpm test:backend:integration:debug tests/integration/{feature}/` |
| Web | `pnpm ts-check && pnpm biome check apps/web` |
| Mobile | `cd apps/mobile && npm test` |
| Web/Mobile e2e lint | `pnpm lint:e2e-stability --files <files>` |
| Web/Mobile UI evidence test ids | `pnpm lint:ui-evidence-testids --base origin/<base>` |
| Shared | `pnpm --filter @packages/shared test` |

## OpenSpec

| Comando | Acción |
|---------|--------|
| `/openspec-explore <tema>` | Explorar una idea |
| `/openspec-propose <nombre>` | Crear change con artefactos |
| `/openspec-archive-change [nombre]` | Archivar change completado |

## Documentación por entorno

Para convenciones, patrones y reglas específicas, los sub-agentes leen on-demand:
- `apps/backend/docs/` — Backend
- `apps/web/docs/` — Web
- `apps/mobile/docs/` — Mobile
- `packages/shared/docs/` — Shared

## Harness del agente

Esta configuración de agente se genera a partir de `harness/` (+ `.agents/skills/`). NUNCA edites a mano `.claude/`, `.codex/`, `CLAUDE.md`, `AGENTS.md` ni los `apps/*/AGENTS.md` — son artefactos generados y cualquier edición manual se pierde en la siguiente regeneración.

Para modificar el harness (modelos, roles, skills, hooks, reglas, instrucciones): lee primero `docs/harness/README.md`, edita el source correspondiente bajo `harness/` (o `.agents/skills/`), y luego ejecuta `pnpm harness:build`.

## Grafo de código

El artefacto commiteado es `graphify-out/graph.json.gz` junto con `graphify-out/manifest.json`. Antes de la primera consulta, ejecuta `pnpm graph:unpack` para restaurar de forma determinista el grafo local `graphify-out/graph.json`; es idempotente. Se consulta con `graphify explain` / `graphify path`.

- El artefacto está commiteado, pero el CLI NO viene con el repo. Si `graphify` no está en el PATH: `uv tool install 'graphifyy[sql,terraform]==0.9.62'` (o `pip install 'graphifyy[sql,terraform]==0.9.62'`). Tarda segundos.
- Instálalo cuando lo necesites, no al arrancar la sesión.
- Si la instalación falla (sin red, sin permisos), dilo explícitamente y cae a `Explore` — nunca inventes lo que habría respondido el grafo.
