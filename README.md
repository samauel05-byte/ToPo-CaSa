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

## Presencia en línea (solo Administrador)

El rol **Administrador** (usuario `admin`) ve en la barra lateral quién está conectado ahora, desde qué hora y qué módulo tiene abierto, más la actividad reciente (quién entró y quién salió y a qué hora). Los demás roles no ven nada de esto. Cada navegador envía una señal cada 20 s a `api/presencia.js`, que guarda solo eso en memoria (sin base de datos) y solo devuelve la lista a quien se identifica como Administrador. Si Vercel reinicia la función, el historial se vacía y la lista se rehace sola en segundos.

La cuenta `admin` se crea sola (contraseña inicial `Admin2026!`, no aparece en la lista de cuentas demo): **cámbiala** desde el botón «Contraseña».

## Importar y exportar equipos

En **Inventario de equipos**, «Exportar» descarga el inventario en CSV y «Importar» carga uno (columnas: código, serie, instrumento, categoría, próxima calibración; admite `,` o `;`). Los códigos nuevos se agregan y los existentes se actualizan. Hay un ejemplo en `equipos-prueba.csv`.
