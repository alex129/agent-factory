## Reglas inquebrantables

- Conventional commits (semantic-release automático)
- NUNCA non-null assertions (`!`) — manejar null/undefined explícitamente
- NUNCA barrel files (`index.ts`)
- NUNCA comentarios ni JSDoc — el código debe ser autoexplicativo; refactorizar (renombrar/extraer) en vez de comentar. Única excepción: directivas de linter/compilador (`biome-ignore`, `@ts-expect-error`)
- NUNCA commits sin que el usuario lo pida explícitamente
- SIEMPRE `Nullable<T>` en vez de `T | null`
- SIEMPRE pnpm desde la raíz del monorepo (nunca npm excepto en apps/mobile)

## Pipeline

`/task <FLUX-XXX>` — Pipeline completo (detecta entorno automáticamente)

### Test commands

| Entorno | Comando |
|---------|---------|
| Backend unit | `pnpm --filter backend test` |
| Backend integration | `pnpm test:backend:integration:debug tests/integration/{feature}/` |
| Web | `pnpm ts-check && pnpm biome check apps/web` |
| Mobile | `cd apps/mobile && npm test` |
| Shared | `pnpm --filter @packages/shared test` |

## OpenSpec

| Comando | Acción |
|---------|--------|
| `/openspec-explore <tema>` | Explorar una idea |
| `/openspec-propose <nombre>` | Crear change con artefactos |
| `/openspec-apply-change [nombre]` | Implementar tareas |
| `/openspec-archive-change [nombre]` | Archivar change completado |

## Documentación por entorno

Para convenciones, patrones y reglas específicas, los sub-agentes leen on-demand:
- `apps/backend/docs/` — Backend
- `apps/web/docs/` — Web
- `apps/mobile/docs/` — Mobile
- `packages/shared/docs/` — Shared

## Grafo de código

`graphify-out/graph.json` — grafo generado del repositorio: qué llama a qué, dónde vive cada símbolo, qué toca un cambio. Se consulta con `graphify explain` / `graphify path`.

- El grafo está commiteado, pero el CLI NO viene con el repo. Antes de consultarlo, si `graphify` no está en el PATH: `uv tool install --upgrade 'graphifyy[sql,terraform]'` (o `pip install --upgrade 'graphifyy[sql,terraform]'`). Tarda segundos.
- Instálalo cuando lo necesites, no al arrancar la sesión.
- Si la instalación falla (sin red, sin permisos), dilo explícitamente y cae a `Explore` — nunca inventes lo que habría respondido el grafo.
