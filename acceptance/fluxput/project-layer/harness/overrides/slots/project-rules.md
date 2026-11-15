## Reglas inquebrantables

- Conventional commits (semantic-release automático)
- NUNCA non-null assertions (`!`) — manejar null/undefined explícitamente
- NUNCA barrel files (`index.ts`), sin excepción — tampoco en `packages/shared` ni `packages/ui`: se importan por el subpath del fichero que declara el símbolo (`@packages/shared/domain/<ruta>`, `@packages/ui/components/<fichero>`)
- NUNCA comentarios ni JSDoc — el código debe ser autoexplicativo; refactorizar (renombrar/extraer) en vez de comentar. Única excepción: directivas de linter/compilador (`biome-ignore`, `@ts-expect-error`)
- NUNCA commits sin orden explícita del usuario — `/task <{{project:tracker.issue_prefix}}XXX>` sin `--no-pr` es esa orden (entrega automática: commits, push y PR)
- SIEMPRE `Nullable<T>` en vez de `T | null`
- SIEMPRE pnpm desde la raíz del monorepo (nunca npm excepto en apps/mobile)
- NUNCA `cd` y una redirección de salida (`>`, `>>`, `2>&1`, `2>/dev/null`) en el mismo comando — dispara una aprobación manual imposible de silenciar y `danger-guard` lo deniega; usa rutas absolutas, `git -C <dir>`, `pnpm --dir <dir>`/`--filter` o `npm --prefix <dir>`. `{{project:environments.mobile.test_command}}` (sin redirección) sí vale