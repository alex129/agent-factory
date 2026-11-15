---
name: create-branch
description: Create a git branch from a Linear task ID following the project's branch-naming and conventional-commit conventions.
---

# /create-branch

Crear una rama de git basada en el sistema de versionado del proyecto.

## Uso

```
/create-branch <TASK_ID>
```

Ejemplo: `/create-branch FLUX-108`

## Instrucciones

1. Leer la sección `## Development Workflow` de `docs/onboarding/DEVELOPMENT.md` para obtener las convenciones de nombrado de ramas y tipos de commit
2. Extraer el identificador de la tarea proporcionada (ej: `FLUX-108`)
3. Determinar el tipo de rama según la naturaleza de la tarea:
   - `feat/` para nuevas funcionalidades
   - `fix/` para corrección de bugs
   - `refactor/` para refactorizaciones
   - `docs/` para documentación
   - `chore/` para mantenimiento
   - Otros tipos según los definidos en `docs/onboarding/DEVELOPMENT.md`
4. Proponer el nombre de rama al usuario con formato `{type}/flux-{number}-{kebab-description}`
5. **Esperar aprobación del usuario** antes de crear la rama

## Proceso

1. **Validar entrada**: Verificar que se proporcionó un ID de tarea válido
2. **Leer convenciones**: Consultar `docs/onboarding/DEVELOPMENT.md` para el formato de ramas
3. **Proponer nombre**: Mostrar al usuario el nombre de rama propuesto y pedir confirmación
4. **Crear rama**: Ejecutar `git checkout -b <nombre-rama>` desde el HEAD actual
5. **Confirmar**: Mostrar la rama creada y su estado

## Notas

- SIEMPRE crear la rama desde el HEAD actual. NUNCA cambiar a main, develop, ni ninguna otra rama antes de crear la nueva rama
- Los tipos de rama siguen los mismos tipos que conventional commits definidos en `docs/onboarding/DEVELOPMENT.md`
