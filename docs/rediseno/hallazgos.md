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
