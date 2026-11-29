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

## Publicar en el dominio de producción

La raíz histórica del repositorio contiene la demo. El proyecto de Vercel publica la aplicación operativa desde `release/vektor`. El envío de cambios a `main` por sí solo no publica la demo en producción.

Para repetir el despliegue, usa la revisión integrada en `main` y los archivos privados del proyecto Vercel identificados por el despliegue base del manifiesto. En el directorio de compilación deben estar `app-source.tgz`, `.env.production`, `fiscal-check.ts`, `unit-check.ts` y el `package.json` del envoltorio. Descarga la revisión de GitHub en un subdirectorio y, desde el directorio de compilación, ejecuta `bash github-release/release/vektor/build-preview.sh production`. La salida es `dist`. El argumento predeterminado sigue compilando una vista previa de consulta.

En el mismo proyecto Vercel, usa el destino `production`, conserva la configuración de rutas y cabeceras del último despliegue operativo y registra el SHA como `gitMetadata.commitSha`. Coteja el SHA servido por el dominio principal y comprueba allí el inicio de sesión, el editor de inspecciones y su service worker. Las migraciones y funciones de Supabase se despliegan por separado. Consulta su historial antes de repetir una migración.
