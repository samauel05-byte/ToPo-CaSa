# TopoGestión

Sistema de gestión para un departamento de topografía: panel, solicitudes y proyectos, programación de salidas, inventario de equipos, datos de campo (importación CSV), planos con flujo de aprobación, archivo técnico, personal, costos, reportes y administración (usuarios, bitácora, catálogos).

Aplicación de una sola página (`index.html`), sin dependencias ni servidor. Los datos se guardan en el `localStorage` del navegador; la primera vez se carga un conjunto de datos de ejemplo.

## Uso

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```

Desde la barra superior de cada módulo se puede **exportar un respaldo JSON** o **restablecer los datos de ejemplo**.

## Acceso y roles

La app pide usuario y contraseña, con una pantalla de acceso de cortina deslizante (iniciar sesión / solicitar cuenta; las solicitudes quedan pendientes hasta que la jefatura las aprueba en Administración) (contraseñas guardadas como hash SHA-256 con sal por usuario, bloqueo de 30 s tras 5 intentos fallidos, cierre por inactividad a los 30 min). Cuentas de demostración (también visibles en la pantalla de login):

| Usuario | Contraseña | Rol |
|---|---|---|
| jefe.topo | Topo2026! | Jefe de departamento (todo, incluida Administración y aprobar planos) |
| aperalta | Campo2026! | Topógrafo (proyectos, salidas, equipos, campo) |
| lreynoso | Plano2026! | Dibujante (planos y archivo) |
| gerencia | Consulta2026! | Solo consulta (sin edición) |

Cambia las contraseñas desde «Contraseña» (menú lateral) o desde Administración antes de usarlo con datos reales.

## Límites conocidos

Los datos y las cuentas viven en el `localStorage` del navegador: no hay multiusuario compartido y el login es una barrera de interfaz, no seguridad real (quien abra las herramientas del navegador puede leer o modificar los datos). Para uso en producción hace falta un backend con autenticación (p. ej. Supabase).
