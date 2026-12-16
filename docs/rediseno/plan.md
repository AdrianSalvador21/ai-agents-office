# Rediseño: Agent Office (v2)

Diseño: https://claude.ai/artifact/GSaKhCjV26J3CXBi7H6v4x. Son 6 pantallas: Te necesita, Sesión, Tablero, Flujos, Mi día y Uso y equipo.

## Estado (2026-12-16)

| Fase | Estado |
|---|---|
| F0 · Prueba técnica | ✅ `f0-resultados.md` |
| F1 · Base local | ✅ Te necesita, Tablero, Uso con el consumo real del plan, `Store` en SQLite, SSE |
| F2 · Sesiones | ✅ Conversaciones por modo desde la app, importación de la terminal, continuar sesiones |
| F3 · Investigar | ✅ enrich, plan y crítico; criterios ejecutables; libro; preguntas con opciones |
| F4 · Implementación | ✅ worktree por ticket, un agente por subtarea, compuerta de seguridad, integrador con 2 reparaciones. Probado con un Claude falso; falta un ticket real de punta a punta (H-10) |
| F5 · Verificación y entrega | ✅ dos revisores sin poder de corrección, QA con criterios, regreso con subtareas de corrección, release, automatización de tus tickets (apagada por omisión) |
| F6 · Mi día y Uso | ✅ daily con sesiones y corridas de ayer, agenda, horas |
| F7 · Equipo | ✅ en código, sin probar: falta crear el proyecto de Firebase (H-16, `firebase-setup.md`) |
| F8 · Refinamiento | 🔄 7 hallazgos resueltos en esta ronda; los abiertos dependen de uso real o de una decisión (`hallazgos.md`) |

## Qué cambió respecto a la v1 y por qué

La v1 tenía el chat y la corrida en dos lugares separados, y solo dejaba aprobar o rechazar. Revisamos los productos que ya hacen este flujo: Linear, Copilot Mission Control, Antigravity, Devin, Factory, Kiro, Spec Kit, Conductor, Claude Code Desktop, Bugbot y CodeRabbit. Los que funcionan coinciden en ocho cosas:

1. **Una corrida es una conversación.** Muestra una línea de tiempo con lo que el agente piensa, hace, pregunta, entrega y en qué falla, y se le puede escribir a mitad del trabajo para corregir el rumbo.
2. **Una sola bandeja de "te necesita"** junta planes por aprobar, preguntas, hallazgos, criterios que fallan y corridas sin señal.
3. **Se comenta sobre el artefacto**, en una línea del plan o en un bloque del diff, y el comentario le llega al agente. Aprobar o rechazar no alcanza.
4. **Diff primero.** Lo más lento de todo el proceso es revisar el código. Con agentes hay 23% más PRs, pero tardan 49% más en fusionarse.
5. **Evidencia obligatoria por criterio**: el comando, el código de salida, un extracto de la salida y una captura si hay interfaz.
6. **Dos rutas.** Una rápida para fixes chicos y una completa para historias. La queja principal contra Kiro es que un bug chico terminó en 4 historias y 16 criterios.
7. **Estados claros de la corrida, con latido.** Con ejecución local, la falla más común es una laptop que se duerme a mitad del trabajo.
8. **El historial es tuyo.** Jules y Terragon cerraron y sus usuarios perdieron planes e historial. Por eso el plan, el libro y la evidencia también viven como archivos en el repo.

## Decisiones

- **Local primero.** La v1 del producto corre en tu máquina. El runner actual sirve la web y la API en 127.0.0.1, como hoy. Firebase entra después, en la fase de equipo.
- **Claude con la suscripción de cada quien.** Siempre se usa el binario oficial `claude` con la sesión de quien corre. Quien no tenga plan usa una API key con `--bare` y `ANTHROPIC_API_KEY`.
- Las conversaciones se guardan completas y las ve todo el equipo, una vez que exista la fase de equipo.
- Mi día y las horas se quedan. El daily se escribe con lo de ayer: conversaciones, tickets cerrados y commits.
- La oficina 3D no se toca. Más adelante decides cómo rediseñarla e integrarla.

## Las 6 pantallas

| Pantalla | Para qué |
|---|---|
| **Te necesita** (inicio) | La caja "Qué quieres hacer", con los modos Idea, Ticket, Spec y Pregunta. Debajo, la bandeja de todo lo que espera tu decisión, que se puede contestar ahí mismo, y lo que está corriendo ahora |
| **Sesión** | Un mismo hilo para conversación y corrida: pasos plegados, el paso actual abierto, preguntas con opciones y una caja para escribirle a la sesión. A la derecha, las pestañas Diff, Plan, Criterios y Libro, con comentarios por línea. Tiene botones de Detener y Reintentar desde… |
| **Tablero** | Tickets por fase, con su ruta, su estado (corriendo, espera tu decisión, sin señal, falló o en cola), quién los lleva y cuántos criterios pasan |
| **Flujos** | Rutas rápida y completa. Por paso: modelo, esfuerzo (`--effort`), herramientas permitidas y prohibidas, qué entrega, cuándo se da por bueno y qué pasa si falla. Por ruta: autonomía, límites y la lista de lo prohibido siempre |
| **Mi día** | El borrador del daily, con la fuente de cada línea, la agenda con la preparación de reuniones y las horas del día con su registro a las 17:00 |
| **Uso y equipo** | Tu máquina (latido, plan, corridas a la vez, repos), lo que gastaron tus corridas en la semana y, en la fase de equipo, las máquinas de los demás |

Visualmente: oscuro y sobrio, Inter y JetBrains Mono, y tres colores (neutros, ámbar para acción o espera, y rojo solo para fallas). El estado se distingue por la forma y no por el color.

## Arquitectura de la v1 (sin Firebase)

```
Navegador ──HTTP + SSE──► runner local (apps/runner, 127.0.0.1)
                              ├─ Store (interfaz) → implementación local: SQLite en %LOCALAPPDATA%\stratis-office
                              ├─ Motor de flujos: corridas, pasos, estados, latido, cola
                              ├─ Adaptador Claude: claude -p … (tu sesión) | --bare + API key
                              ├─ Importador de sesiones: ~/.claude/projects/**/*.jsonl → versión limpia
                              ├─ Jira (solo lectura, como hoy) y git (worktrees, ramas)
                              └─ Archivos en la rama del ticket: plan.md, criterios.json, ledger.md, evidencia/
```

- **`Store` es una interfaz.** La v1 la implementa con SQLite local. La fase de equipo agrega una implementación con Firebase sin cambiar la web ni el motor.
- **Tiempo real:** SSE desde el runner, que ya existe para la Consola, en lugar de consultar cada 15 s.
- **Se reaprovecha:** la Consola (`claude -p` con stream-json, `--resume` y preguntas como botones), AutoImpl (worktrees, compuerta de seguridad, tests, build, reparación, evidencia, texto del PR), `stratis-investigator`, `stratis-spec`, `stratis-qa-matrix` y el hook `office-event.ts`.

### Claude: lo que verificamos y cómo se usa

| Necesidad | Cómo |
|---|---|
| Modelo por paso | `--model haiku|sonnet|opus` |
| Esfuerzo por paso | `--effort low|medium|high|xhigh|max` (o `CLAUDE_CODE_EFFORT_LEVEL`) |
| Herramientas por paso | `--allowedTools`, `--disallowedTools` y reglas por ruta como `Edit(src/**)`, siempre con `--permission-mode dontAsk` |
| Límite por paso | `--max-turns`. Los tokens y el costo se suman de cada mensaje `result` del stream (`usage`, `total_cost_usd`; este último es un estimado) |
| Sin plan | `--bare` con `ANTHROPIC_API_KEY`, sin tocar la sesión de nadie |
| Consumo del plan | **Sí se puede leer** (probado en F0): el stream trae `rate_limit_event` con el uso de la ventana de 5 h y de la semanal. La pantalla de Uso muestra las dos barras, y el runner no arranca una corrida larga si la ventana pasa de un umbral |
| Llegó al límite del plan | El runner detecta el evento o el error, pausa la corrida y la manda a Te necesita |
| Cargar solo lo necesario | `--tools` / `--strict-mcp-config` por paso y `STRATIS_OFFICE_AUTO` para que los hooks no cuenten la corrida como tu trabajo. Detalle en `f0-resultados.md` |

**Riesgo de política.** Según lo que encontramos, desde febrero de 2026 Anthropic permite usar la suscripción solo para "uso ordinario" de Claude Code. Prohíbe usarla a través del Agent SDK o de herramientas de terceros. Para mantenernos del lado seguro:
1. Usamos siempre el CLI oficial, cada quien con su plan y en su máquina. Nunca un servidor central.
2. Nada de Agent SDK con la sesión de claude.ai.
3. Las corridas arrancan porque una persona lo pide. El triage automático sigue siendo de bajo volumen.
4. Antes de F4 se revisa la política vigente en el Help Center.
5. Cada paso puede pasar a API key con un cambio de configuración, por si la política cambia.

### Conversaciones

- Claude Code guarda cada sesión, incluidas las de `-p`, en `~/.claude/projects/<proyecto>/<sesión>.jsonl`. Solo de stratis-workspace ya hay 105, algunas de más de 12 MB.
- **Las borra a los 30 días** (`cleanupPeriodDays`). El importador las toma antes de ese plazo y guarda una versión limpia: tus mensajes, las respuestas, las preguntas y las etiquetas de herramientas, sin el contenido que leyeron las herramientas.
- Conviene subir `cleanupPeriodDays` en tu configuración para tener margen.
- El formato del `.jsonl` no es estable entre versiones. El importador va aislado y con pruebas sobre muestras reales.
- Así las sesiones de la terminal también aparecen en la app, ligadas a su ticket por la rama o por la clave `SED-NNNN`, igual que hoy en el hook.

### Estados de una corrida

`en-cola → corriendo → espera-tu-decisión → corriendo → … → hecha`, y además `pausada` (llegó a un límite), `sin-señal` (sin latido por más de 2 min) y `falló`.

- Una corrida tiene **vueltas** (`iteration`). Cada paso se ejecuta como un **intento** dentro de una vuelta, y un intento puede **regresar** a un paso anterior con su motivo: criterio, hallazgo o falla de QA. El modelo de datos guarda esto desde F1, aunque el bucle automático llegue en F5.
- "Reintentar desde" reanuda en cualquier paso usando `ledger.md` y `--resume`.
- Si la configuración o los permisos no se pueden leer, la corrida no arranca.

### Rutas

| | Rápida | Completa |
|---|---|---|
| Cuándo | Error, un solo repo, hasta 3 archivos, sin cambios de API (la propone el triage) | Historias, varios repos o archivos, cambios de API, o cuando el crítico rechaza la rápida |
| Pasos | enrich → crítico → implement → integrador → code-review → release | enrich → plan → implement → integrador → code-review → qa → release |
| Tu aprobación | Solo confirmas el PR | Apruebas el plan, decides los hallazgos y confirmas el PR |
| Límite | 40 turnos por paso · ≈ 600 k tokens | 80 turnos por paso · ≈ 3 M tokens |

- **implement:** un `claude -p` por subtarea, en su propio worktree, limitado a sus archivos. En paralelo solo si los archivos no se cruzan.
- **integrador:** junta las subtareas en orden, resuelve conflictos y corre tests, lint y build. Hace dos rondas de reparación como máximo.
- **code-review:** dos revisores distintos (seguridad y calidad), de solo lectura, con un máximo de 5 hallazgos ordenados por severidad. Lo que aceptes vuelve como subtarea para otro agente.
- **Siempre prohibido:** push a dev, qa o master, `--force`, merge, `rm -rf`, red externa y archivos `.env`.

### Automatización de tus tickets asignados

Los tickets asignados a ti avanzan solos por todos los pasos que se puedan. Iteran y **regresan** cuando algo no se cumple. Reemplaza a AutoImpl para tus tickets; el triage sigue igual para los demás.

**Qué entra**
- Tickets de SED asignados a ti, del sprint actual, sin terminar y con `ia-triage`, es decir, con su investigación preliminar.
- **Si es subtarea:** se lee también la **historia principal y las demás subtareas**, para tener contexto y no pisar trabajo. Se trabaja sobre el spec y la rama de la principal, y solo se implementa el tramo de esa subtarea, como hace hoy `/stratis-spec-impl` con una clave de subtarea.
- Si la principal todavía no tiene spec aprobado, la subtarea se queda en "espera tu decisión" con la acción "Aprobar el plan de la principal".

**El bucle**
```
enrich → plan ──► implement ──► integrador ──► code-review ──► qa ──► release
                     ▲  ▲            │              │           │
                     │  └── falla ───┘              │           │
                     ├──── hallazgo alto o medio ───┘           │
                     └──── criterio falla / QA detecta algo ────┘
```
- Cada regreso abre una **subtarea de corrección** en el libro, con la evidencia que la causó: el criterio, la salida o el hallazgo. Un agente distinto al que hizo el cambio original la toma, y la corrida vuelve a pasar por integrador, review y QA.
- **Límites para no girar sin fin:**
  - 3 vueltas completas por ticket;
  - 2 reparaciones del integrador por vuelta;
  - si **el mismo criterio falla dos veces seguidas con la misma salida**, se detiene: es señal de que el agente no sabe arreglarlo.
- **Se detiene y te pregunta** cuando:
  - una duda del ticket no se puede resolver con el código ni con el contexto;
  - el plan cambia el alcance, por ejemplo cuando toca otro repo o una API;
  - hay un hallazgo alto que el agente propone descartar;
  - se agotan las vueltas;
  - la ventana de 5 h pasa del 80%.
  
  La corrida queda en "espera tu decisión", con el motivo, en Te necesita.
- **Tus aprobaciones en modo automático:**
  - El plan se aprueba solo si el crítico lo acepta y no cambia el alcance. Si no, te espera.
  - Los hallazgos altos y medios se corrigen solos; los bajos se anotan.
  - **El PR siempre lo confirmas tú.** Nunca hay push a dev, qa ni master, nunca merge, y la rama del ticket solo se sube cuando termina la vuelta.

**Cuándo corre**
- En horario laboral, de lunes a viernes de 8:00 a 18:00.
- Una corrida a la vez por máquina, más las que tú inicies a mano.
- Antes de cada paso revisa el `rate_limit_event`. Si la ventana de 5 h está alta, espera a que se reinicie.
- Hay un interruptor visible para pausar o activar la automatización en Te necesita y en Flujos.

**Riesgo de política:** esto es lo más cercano a "uso automatizado continuo". Se mantiene acotado a tus propios tickets, en tu máquina, con tu plan y en horario laboral. Antes de activarlo en F5 se revisa la política vigente. Si no cabe, la automatización corre con API key con `--bare`, sin tocar tu plan.

### Criterios ejecutables

`criterios.json` en la rama del ticket:

```json
{ "id": "C-7", "titulo": "Quien se da de baja no sale en búsquedas", "tipo": "api",
  "comando": "node checks/sed-1664/c7-busqueda.mjs --env qa", "esperado": "0 resultados con estatus BAJA",
  "bugSi": "aparece algún extalento con estatus BAJA", "correDespues": ["C-5"] }
```

- `tipo` puede ser `test`, `comando`, `api`, `navegador` o `manual`.
- Un criterio pasa solo si quedan guardados la salida, el código de salida y la evidencia en `evidencia/`. Si es de navegador, también una captura.
- Los comandos pasan por una lista blanca.

### Mi día

- Se conserva todo lo de hoy: briefing, preparación de reuniones con Karen, y horas automáticas a las 17:00 con sus reglas.
- El daily ahora también lee las **sesiones de ayer** ya importadas, además de los tickets cerrados y tus commits. Cada línea muestra su fuente.
- Se guarda como hoy, un `.md` por día. Cuando llegue la fase de equipo, también en Firebase.

## Fase de equipo con Firebase (después)

Esto es lo que encontramos del plan gratuito (Spark) y cómo se aplicaría:

| Tema | Hallazgo | Consecuencia |
|---|---|---|
| Cloud Storage | Desde el 3 de febrero de 2026 los proyectos Spark ya no pueden leer ni escribir | La evidencia se queda en la rama o en el repo; a Firestore solo sube un resumen |
| Cloud Functions | Siempre fueron de pago (Blaze) | La sincronización con Jira y las tareas programadas las hace un worker local |
| Firestore | 50 k lecturas, 20 k escrituras y 20 k borrados al día; 1 GiB; documentos de 1 MiB como máximo | Un documento por mensaje, nunca uno por token; se actualiza "en curso" cada 2 a 5 s como máximo |
| Realtime Database | Cobra por transferencia y no por escritura; 100 conexiones | Lo que escribe el agente en vivo va en RTDB y luego se borra |
| TTL | No tiene uso gratuito | La limpieza de datos viejos la hace el worker |
| Auth Google | Gratis | Lista de correos permitidos directo en las reglas de seguridad, sin lecturas extra |
| Login del worker | — | OAuth de Google como app de escritorio (loopback con PKCE) y `signInWithCredential`. **Nunca** una cuenta de servicio en las laptops |
| Al pasarse del límite | Spark se corta hasta que se reinicia el cupo diario | Si se vuelve un problema, Blaze conserva el mismo cupo gratis; a esta escala serían unos pocos dólares al mes |

## Fases

| Fase | Qué entrega | Se considera lista cuando |
|---|---|---|
| **F0 · Prueba técnica** | Probar en tu versión de Claude Code `--effort`, `--bare`, `--disallowedTools` y la detección de límites; leer 5 `.jsonl` reales; revisar la política vigente | Una tabla de "funciona / no funciona" y la decisión sobre la política |
| **F1 · Base local** | La web nueva con Te necesita y el Tablero sobre los datos actuales; `Store` en SQLite; estados con latido; SSE | Abres la app en lugar del panel viejo y ves lo mismo, mejor organizado |
| **F2 · Sesiones** | La sesión unificada (hilo, pasos plegados, caja para escribirle, preguntas como botones), el importador de sesiones de la terminal y los modos Idea, Ticket, Spec y Pregunta | Dejas de usar la terminal para specs y tickets |
| **F3 · Investigar** | enrich, plan y crítico como pasos; `criterios.json`; `ledger.md`; comentarios en el plan; rutas en Flujos | Un ticket llega a "plan aprobado" con criterios ejecutables |
| **F4 · Implementación** | Subagentes por subtarea, el integrador y la reutilización de la compuerta de AutoImpl; pestaña Diff con comentarios | Un ticket chico llega a la rama con tests, lint y build en verde |
| **F5 · Verificación y entrega** | Revisores separados, QA con evidencia y release | Un ticket recorre la ruta completa y el PR queda listo para confirmar |
| **F6 · Mi día y Uso** | Daily con sesiones de ayer, horas y medidores de consumo | El daily sale solo y sabes cuánto gastan tus corridas |
| **F7 · Equipo** | `Store` en Firebase, login con Gmail, workers de los demás y la bandeja del equipo | Una segunda persona corre un flujo con su plan y lo ves en tu app |
| **F8 · Refinamiento** | Revisar la herramienta completa con uso real: los hallazgos abiertos de `hallazgos.md`, lo que no funcionó o se usa poco, las corridas que se detuvieron o fallaron, el costo real por ruta y paso, y los textos o pantallas que confunden. Se corrige, se simplifica o se quita | Ningún hallazgo alto abierto en `hallazgos.md`, y una semana de uso real sin tener que volver a la terminal ni a la oficina vieja |
| **Después** | El rediseño de la oficina 3D, cuando lo decidas | — |

F1 y F2 ya sustituyen el panel actual en el día a día.

**Hallazgos durante el camino.** Cada fase anota en `docs/rediseno/hallazgos.md` lo que salió mal, lo que no funciona como se esperaba y lo que falta refinar, con su severidad y la fase en que apareció. Lo que bloquea se corrige en la misma fase. El resto se queda abierto para F8, así nada se pierde entre fases.

## Riesgos

1. **Política de suscripción.** Cubierto arriba: CLI oficial, cada quien con su plan, corridas iniciadas por personas y API key como respaldo.
2. **El formato del `.jsonl` cambia.** El importador va aislado y con pruebas, y si falla, falla de forma visible.
3. **Laptops que se duermen.** Latido, el estado `sin-señal` y "Reanudar en mi máquina".
4. **Demasiada ceremonia.** La ruta rápida y como máximo 5 hallazgos por revisión.
5. **El límite del plan a media semana.** Límites por corrida, pausa al chocar, umbral antes de arrancar y medidores reales con `rate_limit_event`.

## Decisiones tomadas (2026-12-15)

1. **Evidencia en los dos lugares:** como commit en la rama del ticket y copiada en `features/<…>/evidencia/` del workspace.
2. **`cleanupPeriodDays` = 180**, ya configurado.
3. **La primera prueba es solo con Adrian.** La fase de equipo se decide después.
4. **El trabajo va en la rama `feature/rediseno-v2`**, en el worktree `ai-agents-office-v2`. `main` conserva la versión actual.
5. **F0 terminada:** ver `f0-resultados.md`.
