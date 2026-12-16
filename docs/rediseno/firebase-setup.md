# Conectar el equipo con Firebase (F7)

La app funciona completa en tu máquina sin esto. Firebase solo sirve para que el equipo se vea entre sí: quién está conectado, el uso de su plan, sus corridas y sus sesiones completas. Cada quien sigue corriendo Claude con su propio plan en su máquina.

Todo cabe en el **plan gratuito (Spark)**:
- La app solo usa **Auth** con Google y **Firestore**.
- No usa Storage ni Functions, que hoy piden el plan Blaze.
- Escribe como máximo cada 2 minutos y solo lo que cambió.

## 1. El proyecto
1. En https://console.firebase.google.com crea un proyecto, por ejemplo `agent-office`. No hace falta Analytics.
2. **Authentication → Método de acceso → Google → Habilitar.**
3. **Firestore Database → Crear base de datos**, en modo producción, con la región más cercana (por ejemplo `nam5`).
4. **Configuración del proyecto → General**: copia la *Clave de API web* y el *ID del proyecto*.

## 2. El cliente de OAuth para escritorio
La máquina inicia sesión con tu Gmail por el navegador y regresa a `http://127.0.0.1:<puerto>/api/v2/team/callback`.
1. En https://console.cloud.google.com, con el mismo proyecto seleccionado, ve a **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**.
2. Tipo **App de escritorio**. Google acepta cualquier puerto de `127.0.0.1` en este tipo de cliente.
3. Si te pide la pantalla de consentimiento: tipo *Externo*, y agrégate a ti (y al equipo) como usuarios de prueba.
4. Copia el *ID de cliente* y el *secreto*. Para un cliente de escritorio, Google no considera confidencial el secreto. Aun así, vive solo en tu `office.config.json`, que no se sube al repo.

## 3. La configuración local
En `office.config.json`, en la raíz del repo (está en `.gitignore`), agrega la sección `team` como en `office.config.example.json`:
```json
"team": {
  "firebase": { "apiKey": "AIza…", "projectId": "agent-office" },
  "oauth": { "clientId": "….apps.googleusercontent.com", "clientSecret": "GOCSPX-…" }
}
```
Reinicia el runner.

## 4. Las reglas de seguridad
1. En `firebase/firestore.rules` cambia `TU_CORREO@gmail.com` por la lista de correos del equipo. Solo ellos pueden leer, y cada quien solo escribe lo suyo.
2. Publícalas, ya sea con `npx firebase-tools deploy --only firestore:rules --project <id>` desde la carpeta `firebase/`, o pegándolas en **Firestore → Reglas** de la consola.

## 5. Conectar
En la app, **Uso y equipo → Conectar con Google**. Se abre Google, eliges tu cuenta y la pestaña dice "Listo". La máquina empieza a sincronizar y la tabla del equipo se llena.

## Qué se guarda y cuánto cuesta
| Colección | Qué | Escrituras |
|---|---|---|
| `members/{correo}` | Máquina, versión de Claude Code, plan o API key, uso de 5 h y semanal, corridas activas | 1 cada 2 min por máquina conectada (unas 300 en una jornada) |
| `runs/{id}` | Resumen de cada corrida: ticket, paso, estado, vuelta | 1 por corrida que cambió |
| `sessions/{id}` y `sessions/{id}/chunks/{n}` | La sesión completa: tus mensajes, las respuestas y las herramientas usadas, nunca su contenido, en bloques de menos de 1 MB | Las sesiones que cambiaron, máximo 15 por ciclo |

El cupo gratuito es de 20 000 escrituras y 50 000 lecturas al día. Si se agota, Firestore se detiene hasta el día siguiente. La app sigue funcionando local y lo muestra como error en Uso y equipo.

## Pendiente
- La sesión de Firebase de la máquina se guarda en `%LOCALAPPDATA%\stratis-office\team-auth.json`. Conviene cifrarla con DPAPI, como el token de Jira (H-14 en `hallazgos.md`).
- La vista web de las sesiones de otras personas todavía no existe. Hoy solo se ve la tabla del equipo (H-15).
