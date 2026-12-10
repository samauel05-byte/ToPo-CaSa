# ToPo-CaSa

Sistema de gestión para un departamento de topografía: panel, solicitudes y proyectos, programación de salidas, inventario de equipos, datos de campo (importación CSV), planos con flujo de aprobación, archivo técnico, personal, costos, reportes y administración (usuarios, bitácora, catálogos).

Aplicación de una sola página (`index.html`), sin dependencias ni servidor. Los datos se guardan en el `localStorage` del navegador; la primera vez se carga un conjunto de datos de ejemplo.

## Dos modos de funcionamiento

- **Modo local** (por defecto, `config.js` vacío): sin servidor; los datos y las cuentas viven en el `localStorage` del navegador y hay cuentas de demostración. Sirve para probar.
- **Modo nube** (Supabase): usuarios reales con login seguro, datos compartidos entre todos, cambios en tiempo real y permisos por rol aplicados en la base de datos (RLS), no solo en pantalla.

```bash
python3 -m http.server 8000   # abrir http://localhost:8000
```

## Puesta en marcha del modo nube (Supabase)

1. Crea un proyecto en Supabase.
2. En el editor SQL ejecuta `supabase/migrations/001_schema.sql` (tablas, permisos por rol, bitácora a prueba de falsificación, tiempo real) y, si quieres datos de ejemplo, `supabase/seed.sql`.
3. Despliega la función `supabase/functions/usuarios` (sin verificación JWT; hace sus propias comprobaciones) y define el secreto `BOOTSTRAP_TOKEN` con un valor aleatorio.
4. Crea el primer jefe (una sola vez; después la acción queda deshabilitada):
   ```bash
   curl -X POST "https://<proyecto>.supabase.co/functions/v1/usuarios" \
     -H "Content-Type: application/json" -H "x-bootstrap-token: <BOOTSTRAP_TOKEN>" \
     -d '{"action":"bootstrap","username":"jefe.topo","nombre":"Jefatura de Topografía","password":"<clave-de-8+-caracteres>"}'
   ```
5. Edita `config.js` con la URL del proyecto y la llave pública (`publishable`/`anon`), y publica los archivos estáticos (`index.html`, `config.js`) donde quieras (GitHub Pages, Vercel…).

Los usuarios inician sesión con su nombre de usuario (internamente `usuario@topocasa.app`). **Solicitar cuenta** crea un usuario pendiente con rol de solo consulta; el jefe lo aprueba, le asigna rol y restablece claves desde Administración. La llave de servicio solo vive en la función, nunca en el navegador.

### Permisos por rol (aplicados en la base de datos)

| Rol | Lee | Escribe |
|---|---|---|
| Jefe de departamento | todo | todo, usuarios y catálogos |
| Topógrafo | todo menos costos | proyectos, salidas, equipos, datos de campo |
| Dibujante | todo menos costos | planos y archivo técnico |
| Solo consulta | todo | nada |

Aprobar o rechazar planos y ver Administración queda reservado al jefe. No se puede desactivar ni degradar al último jefe activo.

## Acceso en modo local

La pantalla de acceso es de cortina deslizante (iniciar sesión / solicitar cuenta; las solicitudes quedan pendientes hasta que el jefe las aprueba en Administración). Cuentas de demostración del modo local (también visibles en la pantalla de login):

| Usuario | Contraseña | Rol |
|---|---|---|
| jefe.topo | Topo2026! | Jefe de departamento |
| aperalta | Campo2026! | Topógrafo |
| lreynoso | Plano2026! | Dibujante |
| gerencia | Consulta2026! | Solo consulta |

En modo local el login es una barrera de interfaz, no seguridad real (quien abra las herramientas del navegador puede leer o modificar los datos). Para uso real, usa el modo nube.

## Identidad visual y botones

- Logo propio (`logo.svg`: teodolito sobre curvas de nivel, azul y dorado), favicon (`favicon.svg`, `favicon-32.png`), `apple-touch-icon.png`, iconos PWA y `manifest.webmanifest`.
- Todos los botones funcionan: crear/editar/eliminar en proyectos, programación, equipos, campo, gabinete, archivo (con subida y descarga real de archivos), personal y catálogos; exportaciones CSV, impresión de reportes y bitácora.

## Yerleny, la asistente de IA

Botón flotante «Yerleny» (abajo a la derecha). Se le escribe en español lo que se necesita y lo hace sobre los datos del sistema, respetando el rol de quien inició sesión:

- Consultar proyectos, salidas, equipos, personal, libretas, planos, documentos y alertas.
- Hacer todo lo que permite el sistema: solicitudes, salidas, equipos (alta, edición, calibración, préstamo), personal, planos (versiones, revisión, aprobación), libretas de campo, documentos, costos y catálogos; y abrir módulos.
- Adjuntar archivos con el clip 📎 del chat (hasta 50 MB): los archiva como documento de un proyecto o importa un CSV de puntos como libreta.
- Eliminar o cancelar algo **siempre pide confirmación** en el chat.

**Cómo funciona:** el navegador envía la conversación a `api/yerleny.js` (función de Vercel), que habla con Google Gemini (o Anthropic). La clave nunca llega al navegador. Las herramientas se ejecutan en el navegador, sobre sus propios datos; solo viaja a la IA lo que Yerleny consulta.

**Activarla (una vez):** en Vercel → proyecto → Settings → Environment Variables:

| Variable | Obligatoria | Para qué |
| --- | --- | --- |
| `GEMINI_API_KEY` | sí (o la de Anthropic) | clave gratuita de Google AI Studio (aistudio.google.com/apikey) |
| `ANTHROPIC_API_KEY` | alternativa | clave de la API de Anthropic, si no hay de Gemini |
| `YERLENY_MODEL` | no | modelo (por defecto `gemini-3.5-flash-lite` o `claude-sonnet-5-5`) |
| `YERLENY_CODE` | no | si se define, el chat pide ese código de acceso; recomendado, porque el sistema en modo local no tiene servidor de usuarios |

Después, volver a desplegar. Sin la clave, el chat avisa que falta y el resto del sistema funciona igual. El servidor limita 30 consultas por IP cada 10 minutos y 1 500 al día.

## Importar y exportar equipos

En **Inventario de equipos**, «Exportar» descarga el inventario en CSV y «Importar» carga uno (columnas: código, serie, instrumento, categoría, próxima calibración; admite `,` o `;`). Los códigos nuevos se agregan y los existentes se actualizan. Hay un ejemplo en `equipos-prueba.csv`.

## Rol Administrador

Cuenta `admin` (contraseña inicial `Admin2026!`, no aparece en la lista demo; cámbiala con el botón «Contraseña»). Tiene acceso a todo el sistema.

## Actividad por usuario

En **Administración → Actividad por usuario** (Jefe de departamento y Administrador): último acceso, número de sesiones, **tiempo activo** (pestaña visible y con uso en los últimos 2 min), acciones registradas y quién está activo ahora. «Ver actividad» muestra las últimas sesiones y lo que hizo cada persona; se puede exportar a CSV. Los datos se guardan en el navegador donde se usa el sistema; para verlos de todos desde un solo lugar hace falta activar la nube.

### Yerleny: respuesta en vivo, archivos y resumen matutino
- **En vivo**: con Gemini la respuesta aparece mientras se escribe (SSE).
- **Archivos adjuntos**: al adjuntar con 📎, Yerleny lee el contenido (texto/CSV/JSON/KML en el mensaje; PDF e imágenes ≤ 2 MB como archivo) y responde preguntas como «resume este informe». También puede archivarlos con `guardar_adjunto`.
- **Informes**: «hazme el informe del proyecto X» abre el PDF del proyecto.
- **Resumen matutino**: la primera vez que alguien entra cada día, Yerleny deja un resumen de salidas, calibraciones vencidas y planos pendientes, y el botón parpadea.

## Uso en campo (sin internet) y avisos

ToPo-CaSa es instalable (Android: «Instalar app»; iPhone: «Compartir → Agregar a inicio») y funciona **sin internet** gracias a `sw.js`: tras la primera visita con señal, la app abre, inicia sesión y trabaja con los datos guardados en el dispositivo. Un aviso inferior indica cuando no hay conexión (Yerleny sí necesita internet). Los datos viven en cada dispositivo; compartirlos entre brigadas exige activar la nube.

**Avisos:** en «Alertas → Activar avisos» el dispositivo recibe un resumen diario (salidas de hoy, calibraciones vencidas, entregas atrasadas, planos por aprobar), sin repetirlo. Funciona al abrir la app o mientras está abierta; los avisos con la app cerrada requieren un servidor de notificaciones push (nube).

## Reportes

- **Informe PDF de proyecto** (Solicitudes y proyectos → «Informe PDF»): datos generales, barra de avance, costos vs presupuesto (solo roles con acceso a Costos), salidas, planos, **mapa de los puntos levantados** y documentos. Se abre la impresión del navegador: elige «Guardar como PDF».
- **Mapa de puntos** (Datos de campo → «Mapa»): plano a escala con norte, barra de escala, nombres y color por cota.
- **Avance por proyecto**: nueva gráfica en Reportes y estadísticas.

## Pruebas automáticas
```bash
npm install
npx playwright install chromium
npm test
```
Abre el sitio en un navegador real y comprueba acceso, permisos por rol, informes, importación, Yerleny (con el modelo simulado, sin gastar cuota), uso sin conexión y la API `/api/yerleny`. En GitHub se ejecutan solas en cada PR (`.github/workflows/test.yml`).
