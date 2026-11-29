import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, cpSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const sha = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const [archiveArg, directoryArg] = process.argv.slice(2);
if (!archiveArg || !directoryArg) throw Error('Uso: node prepare.mjs fuente-base.tgz directorio-vacío');
const archive = resolve(archiveArg);
const directory = resolve(directoryArg);
if (sha(archive) !== manifest.archiveSha256) throw Error('La base no coincide con el despliegue auditado.');
if (existsSync(directory) && readdirSync(directory).length) throw Error('El directorio de salida debe estar vacío.');
mkdirSync(directory, {recursive:true});
execFileSync('tar', ['-xzf', archive, '-C', directory]);
execFileSync('git', ['apply','--unidiff-zero','--whitespace=nowarn',join(here,'changes.patch')], {cwd:directory,stdio:'inherit'});
cpSync(join(here,'files'),directory,{recursive:true});
execFileSync('git', ['apply','--whitespace=nowarn',join(here,'mobile.patch')], {cwd:directory,stdio:'inherit'});
for (const [name,digest] of Object.entries(manifest.files)) {
  if (!manifest.generated.includes(name) && sha(join(directory,name)) !== digest) throw Error('Contenido inesperado en '+name);
}
console.log('Código conciliado con el manifiesto de Vektor Flota.');
