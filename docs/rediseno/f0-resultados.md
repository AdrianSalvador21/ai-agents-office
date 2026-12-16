# F0 · Prueba técnica (2026-12-15)

Probado contra Claude Code **2.1.281**, con la sesión de Adrian (plan Max) y prompts mínimos en haiku. Las pruebas corrieron en una carpeta temporal; nada tocó los repos.

## Resultados

| # | Qué se probó | Resultado | Cómo lo usamos |
|---|---|---|---|
| T1 | `claude -p … --model haiku --effort low --output-format stream-json --verbose` | ✅ Funciona. `init` informa `model`, `permissionMode`, `apiKeySource: none` (usa la suscripción) y la lista de `tools`. El `result` trae `total_cost_usd`, `usage`, `modelUsage`, `permission_denials`, `num_turns` y `is_error` | El modelo y el esfuerzo se eligen por paso. Los tokens salen de `usage` y `modelUsage` |
| T1 | **`rate_limit_event`** en el stream | ✅ **Existe**: `rate_limit_info.unifiedWindows.five_hour.utilization` y `seven_day.utilization`, con `resetsAt` para cada una, además de `status` (`allowed` / …). En la prueba: 7% de la ventana de 5 h y 23% de la semanal | **La pantalla de Uso puede mostrar tu consumo real del plan**, no solo un estimado. La documentación y la investigación decían que no existía |
| T2 | `--disallowedTools Bash` con `--permission-mode dontAsk` | ✅ Bash desaparece de `tools`. El agente no puede usarla y lo dice | Para prohibir herramientas por paso |
| T3 | `--allowedTools "Write(sub/**)"` | ❌ Niega **todo**, incluso dentro de `sub/` | No usar `Write(...)` |
| T4 | `--allowedTools "Edit(sub/**)"` y `"Edit(./sub/**)"` | ✅ Crea `sub/dentro.txt` y niega `fuera.txt`. Lo negado aparece en `permission_denials` | Para limitar cada subtarea a sus archivos: `Edit(<ruta>/**)` cubre todas las herramientas que editan |
| T5 | `--bare` sin `ANTHROPIC_API_KEY` | ✅ Falla de forma clara: `is_error: true`, `result: "Not logged in · Please run /login"` | Se detecta y se avisa: "esta máquina no tiene plan ni API key" |
| T6 | ¿Se guardan las sesiones de `-p`? | ✅ Sí, en `~/.claude/projects/<carpeta>/<session_id>.jsonl` | El importador las encuentra con el `session_id` del `init` |
| T7 | Perfil de 5 conversaciones reales | ✅ Ninguna línea corrupta. Trae `gitBranch` en cada mensaje y un título (`ai-title`). **42.6 MB quedan en 0.34 MB** en la versión limpia (texto del usuario, texto del asistente y nombres de herramientas). La sesión más grande, de 40 MB, queda en unos 306 KB | Las conversaciones completas caben sin problema en SQLite y, más adelante, en Firestore. La sesión se liga al ticket por la rama o por la clave en el prompt |

## Hallazgos que cambian el plan

1. **El consumo del plan sí se puede leer.** El `rate_limit_event` trae el porcentaje de la ventana de 5 h y de la semanal. Con esto:
   - el runner puede **no arrancar** una corrida larga si la ventana pasa de un umbral, por ejemplo 80%;
   - la pantalla de Uso muestra las dos barras reales.
2. **Las corridas cargan todo lo de tu Claude Code**: 156 herramientas (todos los MCP), hooks de usuario y plugins. En la prueba, el primer mensaje creó unos 12 k tokens de caché. Para los pasos del flujo:
   - pasar solo las herramientas que necesitan con `--tools` o `--strict-mcp-config`;
   - marcar las corridas con `STRATIS_OFFICE_AUTO` para que los hooks no las cuenten como tu trabajo, como ya hace Mi día.
3. **Las reglas por ruta van con `Edit(...)`, nunca con `Write(...)`.**
4. **Al importar, ignorar los tipos internos.** El `.jsonl` incluye tipos como `mode`, `atis-latch`, `frame-link`, `file-history-*`, `queue-operation`, `cost-state` y `artifact-*`. Solo sirven `user` (sin `isMeta`), `assistant`, `ai-title`, `system:compact_boundary` y `system:away_summary`. Todo lo demás se ignora, y si aparece un tipo desconocido no debe romper la importación.

## Pendiente

- La política de suscripción: revisarla en el Help Center antes de F4. Esta prueba no la resuelve.
- Probar `--resume` y `--max-turns` cuando se alcanza el límite, en F2.
- `cleanupPeriodDays` quedó en **180** en `~/.claude/settings.json`.
