# Hallazgos

Lo que salió mal, lo que no funciona como se esperaba y lo que falta refinar. Cada fase lo va llenando, y **F8 · Refinamiento** cierra lo que quede abierto (ver `plan.md`).

Severidad: **alta** (bloquea o da información falsa) · **media** (estorba o confunde) · **baja** (detalle).

## Abiertos

| # | Fase | Severidad | Hallazgo | Idea para resolverlo |
|---|---|---|---|---|
| H-02 | F2 | media | La clave de un ticket importado se toma de la rama si no escribiste ninguna, y la rama del workspace casi nunca es el tema. Por ejemplo, "ai-agents vs ai-agents-next" aparece como SED-1832 | No usar la rama del workspace como fuente. Usarla solo cuando la sesión corre dentro de un repo de app |
| H-03 | F2 | media | Al responder una sesión importada de la terminal desde la app, pasa a ser "App" y pierde la etiqueta "Terminal" | Guardar el origen por separado (`origin`) y que "App" signifique solo "la continuaste aquí" |
| H-04 | F2 | baja | La primera importación lee unos 300 MB de transcripts. No bloquea el servidor, pero tarda varios segundos | Medirlo con uso real. Si molesta, leer solo los últimos N días al inicio y el resto en segundo plano |
| H-05 | F2 | baja | Los títulos largos de una sesión se cortan en el encabezado sin mostrar el resto | Pasar el título completo a una línea secundaria o a un `title` |
| H-06 | F1 | baja | El nombre de la máquina sale como el hostname de Windows (`1wjpb94`), que no dice nada | Permitir un nombre propio en `office.config.json` |
| H-07 | F1 | media | Los botones de Te necesita que todavía dependen de la oficina vieja (triage, implementación, horas) mandan a `?oficina`. Es un salto de contexto | Se resuelve al llegar F3, F4 y F6 |
| H-08 | F2 | baja | Mientras corre el primer turno, la lista dice "Pregunta · App · ahora", pero no hay indicador de costo ni de modelo hasta terminar | Mostrar modelo y esfuerzo desde el inicio, y el costo al cerrar el turno |
| H-09 | F6 | media | La primera vez que se abre Mi día en la app nueva se queda en "Cargando…" varios segundos. Al recargar entra al instante | Medir si es la lectura de Outlook. Mostrar lo que ya hay mientras termina |
| H-10 | F4 | media | El flujo completo con código real (implement, integrador, review y QA sobre un repo de Stratis) solo se probó con el Claude falso en un repo temporal. La primera corrida real (SED-1879) se detuvo con razón en el plan | Correr un ticket chico real de punta a punta en F8 y anotar lo que falle |
| H-11 | F4 | media | Las subtareas corren una tras otra en el mismo worktree. El plan prometía paralelo cuando los archivos no se cruzan | Paralelo con un worktree por subtarea y merge en el integrador, si el tiempo lo justifica |
| H-12 | F5 | media | La evidencia queda en la carpeta de la corrida, pero todavía no se copia a la rama ni a `features/` del workspace (la decisión fue "en los dos lugares") | Al confirmar el PR: commit de `evidencia/` en la rama y copia al spec del ticket |
| H-13 | F5 | baja | Los criterios de tipo navegador siempre los verifica una persona | Paso de QA con navegador (chrome-devtools, como la evidencia de AutoImpl) que capture y adjunte |
| H-14 | F7 | media | La sesión de Firebase de la máquina se guarda en un JSON sin cifrar en `%LOCALAPPDATA%` | Cifrarla con DPAPI, como el token de Jira |
| H-15 | F7 | media | El equipo se ve como tabla (presencia, uso, corridas activas), pero todavía no hay pantalla para leer las sesiones y corridas de otra persona | Lista y lector de lo que hay en `sessions/` y `runs/` de Firestore |
| H-16 | F7 | alta | La sincronización con Firebase y las reglas de seguridad están escritas y con pruebas unitarias, pero no se han probado contra un proyecto real (falta crearlo) | Crear el proyecto con `firebase-setup.md`, conectar una máquina y una segunda cuenta, y probar que alguien fuera de la lista no lee nada |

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
| R-09 | F2 | En modo Pregunta Claude intentaba comandos (`ls`) que no tiene permitidos | El prompt de Idea y Pregunta dice que no hay terminal y que use Glob, Grep y Read |
| R-08 | F2 | Leer los mensajes de una sesión no pedía el token | Ahora lo pide, igual que la Consola |
| R-10 | F4 | `git` escribe avisos de fin de línea (LF/CRLF) en stderr y el motor los leía como archivos cambiados, así que la compuerta descartaba todo | `git()` separa stdout de stderr |
| R-11 | F3 | En una corrida que pregunta, la duda salía dos veces y las opciones (a), (b) y (c) venían dentro del texto | La duda se muestra una vez y las opciones llegan aparte en el JSON y se ven como botones |
| R-12 | F3 | La regla `Write(ruta/**)` bloquea todo en Windows | Se usa solo `Edit(...)`, que cubre la escritura, con rutas absolutas en el formato `//c/...` |
