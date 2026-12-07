# Adrian's Office

Tablero local de la automatización IA del workspace. A la izquierda, una oficina isométrica en 3D (three.js) con look pixel art, sus agentes y Adrian. A la derecha, el panel, con una barra fija (Jira, sesiones activas, próxima corrida del triage, cupo diario, tema claro/oscuro y Minimizar) y cinco secciones:

- **Hoy**: "Necesita tu atención" (fallas, conversaciones de la Consola que esperan tu respuesta, ramas subidas con el PR por confirmar y tickets con dudas resueltas), el pipeline de tickets en 6 etapas, los specs abiertos, las corridas de hoy y la última actividad ("ver todo" abre la bitácora completa con filtro por origen).
- **Tickets**: agrupados por lo que les falta, con filtro por etapa y búsqueda. "Copiar PR" copia el título y la descripción del PR de AutoImpl.
- **Specs**: Activos, Borradores, Implementados y Obsoletos, con filtro por disciplina, avance (criterios o última validación) y la siguiente acción.
- **Agentes**: el triage programado y AutoImpl (horario, próxima corrida, semana, pausar/reanudar y habilitar/deshabilitar con confirmación) y el equipo de la Consola.
- **Consola**: las conversaciones con las skills.

Por omisión el panel muestra solo el trabajo del **sprint actual, del sprint anterior y los Errores del backlog** (sin sprint y sin terminar). El selector de la barra cambia a "Solo sprint actual" o "Todo" y se recuerda en el navegador. Cada ticket lleva la etiqueta "Sprint actual", "Sprint anterior" o "Fix backlog"; un spec entra si su ticket o el ticket padre están en el alcance; las subtareas entran con su padre y viceversa. Las fallas de AutoImpl y las conversaciones que esperan respuesta siguen apareciendo en Hoy aunque estén fuera, marcadas "fuera del sprint". Sin Jira, se muestra todo con la nota "sin datos de sprint".

Los colores son neutros, un solo naranja de acento y rojo solo para fallas. El tema sigue al sistema hasta que eliges uno con el botón de sol/luna (se guarda en el navegador).

## Cómo correrlo

Requiere Node 20.19 o más reciente (recomendado 24).

```bash
npm install
npm run dev        # desarrollo: runner en 127.0.0.1:4173 + Vite en 127.0.0.1:5173 (abre la URL "modo desarrollo" que imprime)
npm run build      # compila la página a apps/web/dist
npm start          # producción: el runner sirve apps/web/dist y la API en http://127.0.0.1:4173
PORT=5000 npm start
npm run typecheck  # TypeScript de todos los paquetes
```

En desarrollo, Vite reenvía `/api` al runner; el runner acepta además los orígenes de `OFFICE_DEV_ORIGINS` (por omisión `http://127.0.0.1:5173,http://localhost:5173`; vacío = ninguno).

## Estructura

Un monorepo de npm workspaces organizado por negocio, todo en TypeScript:

| Carpeta | Qué es |
|---|---|
| `apps/web` | La página: React 19 + Vite. Panel (Hoy, Trabajo, Equipo, Mi día), conversación, biblioteca. |
| `apps/runner` | El servidor local (Node + tsx): API, consola de skills, sesiones en vivo, biblioteca. No sabe nada de Stratis. |
| `packages/core` | Contratos compartidos: el manifest de una oficina, el contrato del motor 3D y los tipos de la API. |
| `packages/engine` | La oficina 3D (three.js): `createOffice(contenedor, manifest)`. Tiene su playground en `packages/engine/playground`. |
| `businesses/stratis` | El negocio Stratis: `manifest.ts` (salas, personajes, rutinas), `runner/` (Jira, triage, AutoImpl, specs, Mi día) y `web/` (los 6 pasos, las skills del panel). |
| `hooks/office-event.ts` | El hook de Claude Code que escribe `events.jsonl` (`node hooks/office-event.ts`). |

Un negocio nuevo es otra carpeta en `businesses/` con su manifest, su `BusinessRunner` (`apps/runner/src/business.ts`) y sus helpers del panel.

**Dónde está el workspace de Stratis.** El tablero lee specs, scripts del triage, repos, skills y MCP del workspace de Stratis (`businesses/stratis/src/runner/paths.ts`). Lo busca en este orden: la variable `STRATIS_WORKSPACE`, `office.config.json` → `businesses.stratis.workspace` (archivo local que no se sube; copia `office.config.example.json`), la carpeta hermana `../stratis-workspace` y, por último, la carpeta de arriba (el acomodo anterior, `stratis-workspace/dashboard`). Al arrancar imprime cuál usó. Los datos personales (token de Jira, registros, dailies, horas, libros) siguen en `%LOCALAPPDATA%`, fuera de los dos repos.

Al arrancar, el servidor imprime una dirección con un token (`http://127.0.0.1:4173/?k=...`). Ábrela así para usar la Consola. El token cambia cada vez que arrancas el servidor. La página lo guarda solo en esa pestaña y lo quita de la barra de direcciones.

three.js va dentro del build; el navegador solo necesita internet para las fuentes (Google Fonts). Sin WebGL, el panel de datos sigue funcionando.

- `http://127.0.0.1:4173/?mock=1` muestra datos de ejemplo animados.
- La página consulta `/api/summary` cada 15 s. Si el servidor no responde al abrir la página, cambia a datos de ejemplo.

## Qué lee

Todo es de solo lectura y el servidor escucha solo en `127.0.0.1`.

| Fuente | Qué usa |
|---|---|
| `%LOCALAPPDATA%\stratis-triage\triage-AAAA-MM.log` | Líneas JSON del triage (`Write-TriageLog`) y de AutoImpl (`event: "autoimpl"`). |
| `%LOCALAPPDATA%\stratis-triage\runs\` | Solo los nombres de archivo, para detectar un triage en curso. |
| `%LOCALAPPDATA%\stratis-triage\state.json` | `date` y `dailyCount`. |
| `%LOCALAPPDATA%\stratis-triage\poll.lock` | Solo si existe (indica un ciclo en curso). |
| `%LOCALAPPDATA%\stratis-autoimpl\runs\<KEY>-<fecha>\` | `run.json`, `result.json` (título del PR y número de supuestos y dudas) y los nombres de los archivos de evidencia. |
| `_autoimpl\SED-*` | Solo los nombres de carpeta, para detectar una implementación en curso. |
| `features/**/spec.md` | Encabezado: título, Status, Date, Objective, Jira y Branch; la fila "Resultado esperado" del Intent; las casillas de "Acceptance criteria" y las filas ✅/⚠️/❌ del último `### Pass` de "## Validation". |
| `%LOCALAPPDATA%\stratis-autoimpl\runs\<KEY>-<fecha>\result.json` | `prTitle` y `prDescription`, solo cuando pides "Copiar PR" (`/api/pr`). |
| Tarea programada `\Stratis\Stratis Triage` | Cada minuto, `Get-ScheduledTask` + `Get-ScheduledTaskInfo`: estado, próxima y última corrida, último resultado. |
| `%LOCALAPPDATA%\stratis-autoimpl\enabled` | Solo si existe (AutoImpl habilitado) o si existe `enabled.paused` (deshabilitado desde el tablero). |
| `scripts/triage/*.ps1` | Los valores por omisión de `DailyCap`, `StartHour`, `EndHour`, `IntervalMinutes` y `StartAt`. |
| `%LOCALAPPDATA%\stratis-office\events.jsonl` (y `.1`) | Eventos de las sesiones de Claude Code que escribe `hooks/office-event.ts`: inicio y fin de sesión, comando o skill en curso, subagentes. Últimos 2 días. No guarda el texto de los prompts. |
| Jira (solo lectura) | Cada 5 min: tickets de SED con etiquetas `ia-*` actualizados en los últimos 30 días (clave, resumen, estado, tipo, etiquetas); tickets de SED de los últimos 14 días sin `ia-triage`, sin terminar y que no son subtareas ("Nuevos sin triage"); el estado de los tickets de los specs (`key in (...)`, de 50 en 50); y el alcance del sprint: el sprint activo del tablero 514 (`sprint in openSprints()`), el último cerrado del mismo tablero (`sprint in closedSprints() AND updated >= -60d`, campo `customfield_10020`), los tickets de ambos más los Errores sin sprint y sin terminar, y las subtareas de esos tickets (`parent in (...)`). Usa el mismo token que el triage (`jira-token.xml`, DPAPI): un PowerShell hijo lo descifra y el valor queda solo en memoria. No se registra en ningún log ni se envía al navegador. Sin token o sin red, el tablero sigue funcionando solo con los logs. |

Solo usa `jira-token.xml` para la consulta de lectura a Jira descrita arriba. No abre `chrome-qa`, `cache` ni `wt`, no escribe en Jira y, fuera de la Consola, no ejecuta `claude`. Antes de enviarlos a la página, quita de los textos los enlaces, las rutas locales, los correos y los hosts (el texto del PR conserva sus enlaces, porque es para pegarlo en el PR).

Lo único que cambia es lo que pides desde **Agentes**, con el token de la Consola y una confirmación en la página:

- Triage: Pausar/Reanudar corre `Disable-ScheduledTask` / `Enable-ScheduledTask` sobre `\Stratis\Stratis Triage`. Mientras está pausado, AutoImpl tampoco corre (se lanza desde el mismo ciclo).
- AutoImpl: Deshabilitar renombra `enabled` a `enabled.paused` (nunca lo borra); Habilitar lo regresa (o crea un `enabled` vacío si no existe ninguno).
- Cada acción agrega una línea a `%LOCALAPPDATA%\stratis-office\automation-actions.log` (hora, objetivo, acción y resultado).

## Endpoints

- `GET /api/summary`: todo lo que usa la página (incluye `automation`: tarea, AutoImpl, cupo diario y la última acción).
- `GET /api/pr?key=SED-NNNN`: título, descripción y rama del PR de la última ejecución correcta de AutoImpl.
- `POST /api/automation` (token): `{ "target": "triage" | "autoimpl", "action": "pause" | "resume" }`. Cualquier otro valor responde 400.
- `GET /api/runs`: eventos de triage y AutoImpl, más las ejecuciones archivadas de AutoImpl.
- `GET /api/specs`: encabezados de los specs.

## La oficina

Un piso de startup en vista isométrica. Afuera hay jardín, árboles, setos, flores, banqueta, calle, postes de luz y una ciudad al fondo que cambia con la hora del día. Adentro hay ocho salas alrededor de un pasillo con paredes de vidrio:

- **Sala de juegos**: neón GAME ROOM, arcade, ping-pong, futbolito, TV con consola, puffs y trofeos.
- **War room**: mesa larga con 12 sillas, pizarrón y pantalla con una nota por ticket de los logs.
- **Dirección**: escritorio de Adrian, trofeo, tapete y un librero de carpetas, una por spec, del color de su status.
- **Cocina**: alacenas, tarja, cafetera, frutero, garrafón, refri y mesa larga con bancos amarillos.
- **Laboratorio de QA**: racks con LEDs, banco de pruebas y una luz de build que toma el resultado de la última ejecución de AutoImpl.
- **Open space**: cuatro islas de escritorios (los de los agentes), jardinera central con árbol y un librero de consulta.
- **Recepción**: muro de madera con neón STRATIS, recepción, sillones azules y un robot mascota.
- **Zona relax**: sofá, sillones, puffs, mesa de centro, TV con paisaje y librero.

Controles:

- Arrastra para mover la vista.
- Usa la rueda o pellizca para hacer zoom.
- Gira la vista 90° con los botones ⟲ ⟳ o con las teclas Q y E. Las paredes que quedan entre la cámara y una sala se bajan.
- Haz doble clic en una sala para enfocarla.
- Los botones de abajo saltan a cada sala, y "Todo" muestra el piso completo.
- Al hacer clic en una persona se resaltan sus filas en el panel y la cámara la sigue.

Con la vista alejada solo se muestran las etiquetas con el nombre y el estado (trabajando, falló, listo). Los globos con el ticket aparecen al acercar la vista.

## Personajes

| Personaje | Qué representa | Dónde trabaja | Cuándo trabaja |
|---|---|---|---|
| Triage (detective) | `stratis-triage` programado | War room | Cuando hay un `runs/<KEY>-*.json` sin su línea en el log (dentro del timeout de 15 min) o existe `poll.lock` o cuando alguna sesión corre `/stratis-triage` |
| AutoImpl (constructor) | `stratis-autoimpl` | Laboratorio de QA | Cuando existe la carpeta `_autoimpl/SED-*` o cuando una sesión corre `stratis-autoimpl` o `stratis-spec-impl` |
| Spec writer | Specs de `features/` | Su escritorio del open space | Cuando una sesión corre `/stratis-spec`, `stratis-generate-task` o `stratis-sprint`; si no, cuando un `spec.md` cambió en los últimos 20 min |
| Investigator | Subagente de SED-1832 | Librero de consulta del open space | Mientras un subagente `stratis-investigator` está activo; muestra "listo" unos minutos al terminar |
| Reviewer | Subagente de SED-1832 | Pizarrón del war room | Mientras un subagente `stratis-reviewer` está activo; muestra "listo" unos minutos al terminar |

Al terminar una ejecución, el personaje celebra o muestra "!" en el mismo lugar durante 15 min. Mientras no trabajan, pasean por la cocina, la sala de juegos, la zona relax y su escritorio del open space. Si dos coinciden, juegan ping-pong.

**Adrian** está siempre en la oficina. Trabaja en Dirección y de vez en cuando va por café o a descansar. Si hubo actividad en una sesión interactiva en los últimos 10 min, se queda tecleando en su escritorio con la etiqueta "en sesión".

**Adrian y Karen en la oficina:** Karen trabaja desde un sillón naranja al costado de Dirección, con su laptop en una mesita (no comparte escritorio con Adrian); de vez en cuando va a jugar (maquinita, tele, ping-pong, futbolito) o camina por la oficina. Adrian (playera negra y short) hace pausa activa cada 25 min (5 min en la tele, la maquinita o preparando café; de :25 a :30 y de :55 a :00). De 14:00 a 15:00 los dos comen juntos en la barra de la cocina (`routines` en `businesses/stratis/src/manifest.ts`).

## Panel

Organizado por lo que quieres hacer, no por cómo funciona el sistema por dentro (diseño: https://claude.ai/artifact/N5mJCCKELPK6jdCQQUUfYG):

- **Hoy**: lo siguiente para ti (máximo 3 cosas, de la más urgente a la menos, cada una con un solo botón), tu daily, tu agenda y lo que pasó mientras no estabas.
- **Trabajo**: cada ticket y su plan son un solo recorrido de 6 pasos (Llegó → Investigado → Dudas resueltas → Plan escrito → Código → Revisión y pruebas), agrupados por a quién le toca. Al abrir uno se ve su recorrido completo, el resumen del plan y lo que ha pasado.
- **Equipo**: quién trabaja solo (Nora, Bruno y Karen, con su interruptor) y a quién le pides algo, por la acción ("Escribir el plan de un ticket · Sofía").
- **Mi día**: daily, reuniones y horas en una sola página; "Días anteriores" para el historial.
- Hablar con alguien abre un panel lateral de conversación (ya no hay pestaña Consola). El estado del sistema queda en una línea al pie. La primera vez se muestra una bienvenida; después, con el botón ?.

## Biblioteca

Un lector de libros de dominio público, sin IA. Se abre con el letrero «Biblioteca · leer» sobre el librero de Dirección o con el botón de libro del panel.

- **Lista inicial** (`apps/runner/src/library/catalog.json`): Martí, Bécquer, Darío, Pardo Bazán, Palma y Cervantes. Solo obras de dominio público en México: autor y traductor murieron antes de 1926 (la ley protege 100 años tras la muerte).
- **Buscar más**: Gutendex (gutendex.com), la API gratuita de Project Gutenberg, solo en español, solo libros de texto (no audiolibros) y con la misma regla. Gutendex es lento y a veces responde 503: el error se muestra y se puede reintentar.
- **Textos**: se bajan una sola vez de gutenberg.org a `%LOCALAPPDATA%\stratis-office\library\<id>.txt`. Al arrancar, el servidor baja en segundo plano los de la lista; un libro buscado se baja al abrirlo (puede tardar un minuto).
- **Progreso**: la página en que vas se guarda en `%LOCALAPPDATA%\stratis-office\library\progress.json` (y en el navegador, como respaldo). «Sigue leyendo» muestra los libros a medias.
- Teclado: ← y → pasan página, Esc cierra.

## Consola

La sección **Consola** del panel corre skills `stratis-*` y permite conversar con ellas como en la terminal, a través de los personajes. Para abrir la conversación, haz clic en un personaje, en su nombre arriba de la Consola o en su fila del **Equipo** (sección Agentes). Las acciones del panel ("Iniciar spec", "Triar", "Implementar", "Revisar y aprobar") abren la conversación con la clave ya escrita; nada arranca hasta que presionas Iniciar.

| Personaje | Skill | Dónde trabaja |
|---|---|---|
| Sprint | `/stratis-sprint` | War room, frente al tablero |
| Spec writer | `/stratis-spec` | Su escritorio del open space |
| Task writer | `/stratis-generate-task` | Open space |
| Implementer | `/stratis-spec-impl` | Open space |
| Ecosystem | `/stratis-ecosystem-impact` | Mesa del war room, junto al globo |
| QA matrix | `/stratis-qa-matrix` | Laboratorio de QA, muro de dispositivos |
| QA automator | `/stratis-qa-automate` | Laboratorio de QA, banco de pruebas |
| Hours | `/stratis-log-hours` | Recepción |
| Triage | `/stratis-triage` | War room |

- Cada conversación corre `claude -p "/<skill> <argumento>"` desde la raíz del workspace, con `--permission-mode dontAsk` y `--max-turns 80`. Solo puede usar las herramientas del `allowed-tools` de esa skill, más `Agent` y `ToolSearch`.
- Las respuestas siguen la misma sesión (`--resume`). Cuando la skill pregunta con opciones numeradas, aparecen como botones. Si hace varias preguntas, contestas cada una y se envían juntas.
- **Cancelar** termina el proceso.
- Mientras trabaja, el personaje va a su puesto. Cuando espera tu respuesta muestra "tu turno", y al terminar muestra "listo".
- Las herramientas se muestran como etiquetas cortas (por ejemplo, "Leyendo · archivo.md" o "Jira · getJiraIssue"), nunca con sus parámetros.
- Seguridad:
  - El servidor solo escucha en 127.0.0.1 y solo acepta ese host y origen.
  - Cada llamada a `/api/console/*` lleva el token.
  - Solo corre las skills de la lista.
  - Los textos de la conversación viven solo en memoria. En `%LOCALAPPDATA%\stratis-office\console-threads.json` se guardan los datos de cada conversación (skill, argumento, id de sesión, estado y horas), para poder retomarla después de reiniciar.
- Con `?mock=1` y en la vista previa, la Consola simula una conversación y no llama a Claude.

## Mi día

Pestaña **Mi día** (Daily · Reuniones · Horas · Historial) y tarjeta de briefing en **Hoy**. Código en `businesses/stratis/src/runner/myday/`; datos en
`%LOCALAPPDATA%\stratis-office\` (`daily\` un `.md` por día, `myday\hours\`, `myday\prep\`, `myday\briefing\`, `myday\myday.log`).

**Karen · Planificadora** (`businesses/stratis/src/runner/myday/karen.md`) es el personaje de Mi día. Trabaja sola y también a pedido desde la Consola.

**Automático:** la tarea `\Stratis\Mi dia` (`businesses/stratis/src/runner/myday/Register-MyDayTask.ps1`) corre `myday/cli.ts tick` con tsx cada 15 min, de lunes a viernes, de 7:45 a 18:00, y también al iniciar sesión. En cada pulso hace lo que toque:

- **Desde las 8:00:**
  - el briefing (sin IA);
  - el borrador del daily, que escribe Karen con `claude -p`, Sonnet y sin herramientas, imitando tus últimos dailies;
  - las horas de días anteriores que quedaron sin registrar.
- **Una hora antes de cada reunión real:** Karen la prepara. No prepara el Daily, Parking Lot (opcional), los bloques de «Registro de horas» ni las reuniones de menos de 20 min; tampoco los menciona en el daily ni los registra como reunión.
  - Lee la invitación de esa reunión, tus avances y el sprint.
  - Investiga en Jira, Confluence o Figma, o delega en `stratis-investigator`, solo si hay una duda concreta.
  - Solo lectura, máximo 25 pasos.
- **Desde las 17:00:** registra las horas del día en Jira, y Tempo las toma.

Si el tablero se abre después de las 8:00 y falta la mañana, la genera en ese momento. Para pausar todo: «Pausar» en Mi día, o crear `myday\paused`.

**Horas: excepción personal y explícita a SED-1583 y `/stratis-log-hours`.** Esas dos piden siempre vista previa y nunca estiman. Aquí, a petición del usuario, se registran 8 h automáticas cada día hábil con reglas fijas, sin IA (`myday/hours.ts`):

- **Bloques fijos:**
  - 9:30–9:45: SSM-146 [Daily];
  - reuniones de Outlook: SSM-146 [Reunión].
- **El resto hasta las 17:30:**
  - **Reparto:** por puntos de actividad, en bloques de 15 min, máximo 4 tickets.
  - **Puntos por ticket:**
    - minutos de sesión de Claude Code;
    - commits propios, donde una ráfaga cuenta como uno;
    - specs tocados;
    - Jira solo como refuerzo de un ticket que ya tiene otra señal.
- **Sin señal:** continúa los tickets del día anterior que siguen abiertos y, si no hay, toma tus tickets del sprint.
- **No duplica:**
  - tus registros manuales del día conservan su horario y cuentan para las 8 h;
  - un día con registros `[auto]` no se vuelve a escribir.
- **Comentario de cada registro:** `[auto] [Actividad] …`.
- **Para evitarlo:** «Hoy no registrar», también para días futuros, o editar los bloques antes de las 17:00, lo que congela la propuesta.
- **Nunca rellena días anteriores a la instalación** (`myday\config.json`) **ni días sin actividad en la PC**.

**Agenda:** se lee de Outlook clásico por COM (`myday/agenda.ps1`). Normalmente solo título y hora. La descripción se lee solo de la reunión que Karen prepara.

**Hook:** `hooks/office-event.ts` guarda, además del evento, solo las keys `SED|SSM|SSU-NNN` que aparecen en el prompt, en el argumento de una skill o en la rama; nunca el texto. Las corridas automáticas de Karen llevan `STRATIS_OFFICE_AUTO` y no cuentan como tu trabajo.

CLI: `npm run myday -- propose [fecha]` (ver el reparto sin escribir) · `register <fecha>` · `morning [fecha]` · `prep <fecha> <índice>` · `tick`.
