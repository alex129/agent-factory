## Reglas inquebrantables

- Conventional commits (semantic-release automático)
- NUNCA non-null assertions (`!`) — manejar null/undefined explícitamente
- NUNCA barrel files (`index.ts`), sin excepción — tampoco en `packages/shared` ni `packages/ui`: se importan por el subpath del fichero que declara el símbolo (`@packages/shared/domain/<ruta>`, `@packages/ui/components/<fichero>`)
- NUNCA comentarios ni JSDoc — el código debe ser autoexplicativo; refactorizar (renombrar/extraer) en vez de comentar. Única excepción: directivas de linter/compilador (`biome-ignore`, `@ts-expect-error`)
- NUNCA commits sin orden explícita del usuario — `/task <{{project:tracker.issue_prefix}}XXX>` sin `--no-pr` es esa orden (entrega automática: commits, push y PR)
- SIEMPRE `Nullable<T>` en vez de `T | null`
- SIEMPRE pnpm desde la raíz del monorepo (nunca npm excepto en apps/mobile)
- NUNCA `cd` y una redirección de salida (`>`, `>>`, `2>&1`, `2>/dev/null`) en el mismo comando — dispara una aprobación manual imposible de silenciar y `danger-guard` lo deniega; usa rutas absolutas, `git -C <dir>`, `pnpm --dir <dir>`/`--filter` o `npm --prefix <dir>`. `{{project:environments.mobile.test_command}}` (sin redirección) sí vale

## Simplicidad

- El cambio más pequeño que cumple el objetivo.
- Si una herramienta o librería estándar ya cubre la necesidad, se usa tal cual: con su propia configuración, sin envoltorio.
- Ni scripts, ni checks, ni condiciones (p. ej. "solo falla lo nuevo"), ni configuración ni abstracciones propias, salvo que la tarea declare una necesidad concreta. Lo que ya exigen las convenciones, los docs de arquitectura y las skills del proyecto (un puerto y su adaptador, un límite de entrada, una validación) forma parte de la necesidad, no es complejidad no pedida.
- Rige al escribir el trabajo (issues, ideas, propuestas), al implementar y al revisar: la complejidad no pedida es un hallazgo cuyo arreglo es la alternativa más simple.

## Pipeline

`/task <{{project:tracker.issue_prefix}}XXX>` — Pipeline completo (detecta entorno automáticamente) con entrega automática: commits, push, {{project:ci.names.preflight}} y PR lista para revisión, nunca mergeada

`/task <{{project:tracker.issue_prefix}}XXX> --no-pr` — Igual, pero se detiene en el resultado final: commits solo con orden explícita, sin push, PR, archivo ni paso a In Review

`/task <épica>` — En una épica de subtareas independientes (sin `blockedBy` entre hermanas) lista sus subtareas con su estado y se detiene, para lanzar cada una con su propio `/task` y su propia PR; con `--all` implementa la épica entera en un bloque y una PR. Una épica con bloqueos entre hermanas sigue implementándose entera

### Test commands

{{project-block:test-commands}}

## OpenSpec

| Comando | Acción |
|---------|--------|
| `/openspec-explore <tema>` | Explorar una idea |
| `/openspec-propose <nombre>` | Crear change con artefactos |
| `/openspec-archive-change [nombre]` | Archivar change completado |

## Documentación por entorno

Para convenciones, patrones y reglas específicas, los sub-agentes leen on-demand:
- `{{project:environments.backend.docs.path}}` — {{project:environments.backend.label}}
- `{{project:environments.web.docs.path}}` — {{project:environments.web.label}}
- `{{project:environments.mobile.docs.path}}` — {{project:environments.mobile.label}}
- `{{project:environments.shared.docs.path}}` — {{project:environments.shared.label}}

## Lecturas de contexto

- Agrupa en un mismo turno las lecturas independientes, y lee un rango de líneas en vez del fichero entero cuando basta.
- Usa `node scripts/harness/context/ctx.mjs` para reunir el contexto de un fichero o de un diff en una sola llamada:
  - un fichero: `node scripts/harness/context/ctx.mjs --file <ruta> [--lines a-b] --tests --consumers --conventions <entorno>`
  - un diff: `node scripts/harness/context/ctx.mjs --diff <base> --siblings --rules`
- `ctx.mjs` complementa el digest, no lo sustituye: las secciones de docs y las skills que nombra el digest se siguen leyendo.

## Harness del agente

Esta configuración de agente se genera a partir de `harness/` (+ `.agents/skills/`). NUNCA edites a mano `.claude/`, `.codex/`, `CLAUDE.md`, `AGENTS.md` ni los `apps/*/AGENTS.md` — son artefactos generados y cualquier edición manual se pierde en la siguiente regeneración.

Para modificar el harness (modelos, roles, skills, hooks, reglas, instrucciones): lee primero `docs/harness/README.md`, edita el source correspondiente bajo `harness/` (o `.agents/skills/`), y luego ejecuta `pnpm harness:build`.

## Grafo de código

El artefacto commiteado es `{{project:graph.artifact}}` junto con `{{project:graph.manifest}}`. Antes de la primera consulta, ejecuta `{{project:graph.unpack}}` para restaurar de forma determinista el grafo local `{{project:graph.local}}`; es idempotente. Se consulta con `graphify explain` / `graphify path`.

- El artefacto está commiteado, pero el CLI NO viene con el repo. Si `graphify` no está en el PATH: `{{project:graph.install}}` (o `{{project:graph.install_fallback}}`). Tarda segundos.
- Instálalo cuando lo necesites, no al arrancar la sesión.
- Si la instalación falla (sin red, sin permisos), dilo explícitamente y cae a `Explore` — nunca inventes lo que habría respondido el grafo.
