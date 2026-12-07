# TopoGestión

Sistema de gestión para un departamento de topografía: panel, solicitudes y proyectos, programación de salidas, inventario de equipos, datos de campo (importación CSV), planos con flujo de aprobación, archivo técnico, personal, costos, reportes y administración (usuarios, bitácora, catálogos).

Aplicación de una sola página (`index.html`), sin dependencias ni servidor. Los datos se guardan en el `localStorage` del navegador; la primera vez se carga un conjunto de datos de ejemplo.

## Uso

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```

Desde la barra superior de cada módulo se puede **exportar un respaldo JSON** o **restablecer los datos de ejemplo**.

## Límites conocidos

Los datos son por navegador (no hay multiusuario ni login real); los roles de Administración son informativos.
