import {checklistResults} from '../inspectionPaper/grading';
import type {InspectionItemResult} from '../../types/fleet';

interface PaperTrial {
  pageId:string; sha256:string; readerA:string; readerB:string; correctionSeconds:number;
  cells:{key:string; detected:InspectionItemResult|null; humanA:InspectionItemResult|null; humanB:InspectionItemResult|null}[];
}
export function paperMetrics(rows:PaperTrial[]) {
  if(!Array.isArray(rows) || !rows.length) throw Error('Faltan páginas.');
  const seen=new Set<string>(),hashes=new Set<string>(),allowed=new Set([...checklistResults(2,true),...checklistResults(2,false),...checklistResults(3,true),null]);
  let agreed=0,disputed=0,correctAccepted=0,falseAccepted=0,omissions=0,seconds=0;
  for(const p of rows){
    if(!p.pageId || seen.has(p.pageId) || !/^[a-f\d]{64}$/i.test(p.sha256) || hashes.has(p.sha256.toLowerCase()) ||
      !p.readerA?.trim() || !p.readerB?.trim() || p.readerA.trim().toLowerCase()===p.readerB.trim().toLowerCase() ||
      !Number.isFinite(p.correctionSeconds) || p.correctionSeconds<0 || !Array.isArray(p.cells) || !p.cells.length)
      throw Error('Verifica página, huella, dos anotadores y duración.');
    seen.add(p.pageId);hashes.add(p.sha256.toLowerCase());seconds+=p.correctionSeconds;
    const keys=new Set<string>();
    for(const c of p.cells){
      if(!c.key || keys.has(c.key) || ![c.detected,c.humanA,c.humanB].every(v=>allowed.has(v)))throw Error('Casilla o etiqueta no válida.');
      keys.add(c.key);
      if(c.humanA!==c.humanB){disputed++;continue}
      agreed++;
      if(c.detected===null){if(c.humanA!==null)omissions++}
      else if(c.detected===c.humanA) correctAccepted++; else falseAccepted++;
    }
  }
  return {pages:seen.size,agreed,disputed,correctAccepted,falseAccepted,omissions,
    precision:correctAccepted+falseAccepted?correctAccepted/(correctAccepted+falseAccepted):null,correctionSeconds:seconds,secondsPerPage:seconds/seen.size};
}
