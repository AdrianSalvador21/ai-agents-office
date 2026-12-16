# Hallazgos

Lo que salió mal, lo que no funciona como se esperaba y lo que falta refinar. Cada fase lo va llenando, y **F8 · Refinamiento** cierra lo que quede abierto (ver `plan.md`).

Severidad: **alta** (bloquea o da información falsa) · **media** (estorba o confunde) · **baja** (detalle).

## Abiertos

Lo que queda depende de una decisión tuya, de uso real o de crear el proyecto de Firebase.

| # | Fase | Severidad | Hallazgo | Qué falta |
|---|---|---|---|---|
| H-16 | F7 | alta | La sincronización con Firebase y las reglas de seguridad tienen pruebas unitarias, pero nunca se han probado contra un proyecto real | Crear el proyecto con `firebase-setup.md`, conectar dos cuentas y probar que alguien fuera de la lista no puede leer nada |
| H-10 | F4 | media | El flujo completo con código real (implement, integrador, review y QA sobre un repo de Stratis) solo se probó con el Claude falso. La primera corrida real (SED-1879) se detuvo con razón en el plan y **espera tu respuesta** | Contestar SED-1879, o elegir un ticket chico, y llevarlo de punta a punta |
| H-12 | F5 | media | La evidencia se queda en la carpeta de la corrida. Todavía no se copia a la rama ni a `features/` del workspace, aunque la decisión fue guardarla en los dos lugares | Escribir en tu checkout del workspace necesita tu visto bueno. Propuesta: al subir la rama, hacer commit de `evidencia/` en ella y copiarla al spec del ticket |
| H-07 | F1 | baja | Dos acciones de Te necesita todavía mandan a la oficina vieja: "Investigar de nuevo" (triage) y las horas | Agregar el triage como paso suelto de una corrida. Editar los bloques de horas desde la app nueva |
| H-11 | F4 | baja | Las subtareas corren una tras otra en el mismo worktree; el plan prometía correrlas en paralelo cuando no tocan los mismos archivos | Un worktree por subtarea y merge en el integrador, si el uso real lo justifica |
| H-13 | F5 | baja | Los criterios de tipo navegador siempre los verifica una persona | Un paso de QA con navegador que capture la evidencia, como hace AutoImpl |
| H-14 | F7 | media | La sesión de Firebase de la máquina se guarda en un JSON sin cifrar en `%LOCALAPPDATA%` | Cifrarla con DPAPI, como el token de Jira |
| H-15 | F7 | media | El equipo se ve como tabla, pero todavía no hay pantalla para leer las sesiones y corridas de otra persona | Una lista y un lector de `sessions/` y `runs/` en Firestore |
| H-04 | F2 | baja | La primera importación lee unos 300 MB de transcripts. No bloquea el servidor, pero tarda varios segundos | Medirlo con uso real |

## Resueltos

| # | Fase | Hallazgo | Cómo se resolvió |
|---|---|---|---|
| R-01 | F1 | Los textos de Te necesita y el Tablero nombraban a los personajes de la oficina ("Nora dejó dudas…", "Seguir con Leo") | `plain()` los cambia por pasos ("El triage…") |
| R-02 | F1 | Te necesita repetía la misma frase como título y como texto | El nombre del ticket va como título y el detalle debajo |
| R-03 | F2 | El importador perdía los argumentos de los comandos (`/stratis-spec` sin `SED-1664…`) | Los argumentos se leen con su propia expresión |
| R-04 | F2 | Las opciones numeradas se mostraban con el formato en bruto (`` `stratis-spec` ``) | `parseOptions` quita las comillas de código y las negritas |
| R-05 | F2 | Durante el primer turno, la caja de respuesta decía "no se puede continuar desde aquí" | Mientras trabaja dice "Espera a que termine el turno…" |
| R-06 | F2 | La caja de respuesta fija tapaba las opciones al hacer scroll | Se agregó un margen al final del hilo |
| R-07 | F2 | La importación síncrona habría bloqueado el servidor | Ahora procesa un archivo por turno |
| R-08 | F2 | Leer los mensajes de una sesión no pedía el token | Ahora lo pide, igual que la Consola |
| R-09 | F2 | En modo Pregunta Claude intentaba comandos (`ls`) que no tiene permitidos | El prompt de Idea y Pregunta dice que no hay terminal y que use Glob, Grep y Read |
| R-10 | F4 | `git` escribe avisos de fin de línea (LF/CRLF) en stderr y el motor los leía como archivos cambiados, así que la compuerta descartaba todo | `git()` separa stdout de stderr |
| R-11 | F3 | En una corrida que pregunta, la duda salía dos veces y las opciones (a), (b) y (c) venían dentro del texto | La duda se muestra una vez y las opciones llegan aparte en el JSON y se ven como botones |
| R-12 | F3 | La regla `Write(ruta/**)` bloquea todo en Windows | Se usa solo `Edit(...)`, que cubre la escritura, con rutas absolutas en el formato `//c/...` |
| R-13 | F8 | La clave de un ticket importado salía de la rama del workspace, que casi nunca es el tema ("ai-agents vs ai-agents-next" aparecía como SED-1832) | La rama solo cuenta si la sesión corrió dentro de un repo de app. Las sesiones se volvieron a importar (versión 3) |
| R-14 | F8 | Al continuar desde la app una sesión de la terminal, perdía la etiqueta "Terminal" | Se guarda su origen: "Terminal, seguida aquí" |
| R-15 | F8 | Los títulos largos de las sesiones se cortaban a 90 caracteres | Ahora se cortan a 140 y el encabezado los muestra completos |
| R-16 | F8 | El nombre de la máquina era el hostname de Windows (`1wjpb94`) | `machineName` en `office.config.json` |
| R-17 | F8 | "Programar con…" en Te necesita mandaba a la oficina vieja | Ahora inicia un flujo ("Llevarlo por el flujo") |
| R-18 | F8 | La lista de sesiones no decía con qué modelo trabajaba hasta terminar | El modelo aparece en la lista desde el primer turno |
| R-19 | F8 | Mi día se quedaba en "Cargando…" la primera vez | Sus datos se piden desde que abre la app, no al entrar a la página |
