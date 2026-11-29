# Trans Plus Flota Panama

Versión de Trans Plus Flota Panama para el proyecto existente en Supabase. Los datos y los accesos operativos se leen del proyecto de producción.

Para compilar, copia `.env.example` a `.env.local`, configura la URL y la clave publicable de Supabase y ejecuta `bun install --frozen-lockfile`, `bun run lint` y `bun run build`. Para compilar en Vercel, configura las mismas variables en el proyecto.

Ejecuta `bun run test` para las pruebas de regresión. Los documentos PDF se guardan por activo en una tabla privada de Supabase. En otra instalación del piloto, aplica la migración `supabase/migrations/20261124224454_vehicle_documents.sql` sobre el esquema existente antes de activar la carga de documentos.
