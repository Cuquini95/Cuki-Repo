# Vektor Flota en Vercel

Esta revisión actualiza la aplicación que se sirve en el proyecto Vercel **vektor-flota-transplus**. El archivo fuente del despliegue base está en ese proyecto. Contiene configuración de la empresa y se mantiene en el almacenamiento de despliegues de Vercel. El código añadido está en `files/`. Los cambios sobre archivos existentes se pueden revisar en `changes.patch`.

## Reproducir

Descargar el archivo privado `app-source.tgz` del despliegue identificado en `manifest.json`. El instalador comprueba su SHA-256 y reconstruye el proyecto en un directorio vacío.

```sh
node release/vektor/prepare.mjs /ruta/privada/app-source.tgz /tmp/vektor-revision
cd /tmp/vektor-revision
bun install --frozen-lockfile
npm run build:shift-desk
npm run build:capture
npm run lint
npm test
npm run build
```

La corrección cubre el cierre por equipo y turno, las correcciones de horómetro, el doble control de compras, los reintentos de recepción y el aislamiento entre proyectos. La base de datos y las funciones Supabase tienen su propio despliegue. Para la validación integral, aplicar únicamente las migraciones pendientes y desplegar las dos funciones en la base de pruebas asignada. Configurar la URL y la clave publicable de ese entorno mediante las variables VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY.

## Vista previa Vercel

El despliegue de consulta usa la revisión GitHub indicada en sus metadatos y la fuente base del proyecto Vercel. El script build-preview.sh comprueba los paquetes generados, ejecuta las pruebas y compila el modo de solo lectura. La vista requiere una cuenta con membresía. Los cambios operativos requieren la versión de escritura y el esquema Supabase correspondiente.
