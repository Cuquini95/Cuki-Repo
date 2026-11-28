export interface DocumentPage { page: number; text: string }
export interface LocalPdf { name: string; sha256: string; pages: DocumentPage[] }
export interface Manual extends LocalPdf { approval: string; vehicleId: string }
export function normalizeTerms(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
const stop = new Set('que cual cuales es son el la los las un una de del en por para y se como al a debe segun manual equipo indica dice sobre'.split(' '));
const terms = (q: string) => [...new Set(normalizeTerms(q).split(' ').filter(w => w && !stop.has(w)))];

// Return source text only. Every significant query term must appear in the same short passage.
export function citedPassage(manual: Manual, question: string, vehicleId: string, diagnostic = false) {
  const query = terms(question);
  if (!manual.approval.trim() || !vehicleId || manual.vehicleId !== vehicleId || !query.length) return;
  const results = manual.pages.flatMap(page => page.text.split(/(?<=[.!?])\s+|\n+/).flatMap((line, i, lines) => {
    const quote = diagnostic ? [line, lines[i+1]].filter(Boolean).join(' ') : line;
    const words = new Set(terms(quote));
    if (quote.length > 1200 || !query.every(word => words.has(word))) return [];
    if (diagnostic && !/\b(mida|medir|mide|comprueb[ae]|comprobar|verifi(?:que|car)|prueba)\b/.test(normalizeTerms(quote))) return [];
    return [{quote:quote.trim(), page:page.page, name:manual.name, approval:manual.approval, sha256:manual.sha256}];
  }));
  return results.sort((a,b)=>a.quote.length-b.quote.length)[0];
}
type PdfPage = {getTextContent():Promise<{items: {str?: string; hasEOL?: boolean}[]}>; cleanup():void};
type PdfDoc = { numPages:number; getPage(n:number):Promise<PdfPage> };
type PdfJs = { GlobalWorkerOptions:{workerSrc:string}; getDocument(options:object):{promise:Promise<PdfDoc>;destroy():Promise<void>} };
export async function readLocalPdf(file: File): Promise<LocalPdf> {
  if (file.size > 25 * 1024 * 1024) throw Error('El PDF supera 25 MB.');
  const buffer = await file.arrayBuffer();
  if (!new TextDecoder().decode(buffer.slice(0,1024)).includes('%PDF-')) throw Error('Selecciona un archivo PDF.');
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)), x=>x.toString(16).padStart(2,'0')).join('');
  const library = '/vendor/pdfjs/pdf.min.mjs';
  const pdfjs: PdfJs = await import(/* @vite-ignore */ library);
  pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
  const job = pdfjs.getDocument({data:new Uint8Array(buffer),isEvalSupported:false,useSystemFonts:false,useWasm:false});
  try {
    const doc = await job.promise;
    if (doc.numPages > 800) throw Error('Selecciona un volumen de hasta 800 páginas.');
    const pages: DocumentPage[] = [];
    for (let page=1;page<=doc.numPages;page++) {
      const source = await doc.getPage(page);
      const content = await source.getTextContent();
      pages.push({page,text:content.items.map(item=>(item.str || '')+(item.hasEOL?'\n':' ')).join('').trim()});
      source.cleanup();
    }
    if (!pages.some(p=>p.text)) throw Error('El PDF carece de texto legible. Requiere transcripción u OCR revisado.');
    return {name:file.name,sha256,pages};
  } finally { await job.destroy(); }
}
export function invoiceFields(pdf:LocalPdf) {
  const patterns = {
    proveedor: /^\s*(?:proveedor|raz[oó]n social|supplier)\s*[:#]\s*(\S.+?)\s*$/i,
    folio: /^\s*(?:folio|factura(?:\s+(?:n[º°o.]|número))?|remisi[oó]n)\s*[:#]\s*([\w/-]+)\s*$/i,
    cantidades: /^\s*(?:cantidad|cant\.?|qty)\s*[:#]\s*(\d+(?:[.,]\d+)?)\s*$/i,
    impuestos: /^\s*(?:impuestos?|itbms|iva|tax)\s*[:#]\s*(?:USD|PAB|MXN|B\/.|\$)?\s*(\d+(?:[.,]\d{1,2})?)\s*$/i,
  };
  return Object.entries(patterns).map(([field, pattern])=>{
    const hits = pdf.pages.flatMap(p=>p.text.split('\n').flatMap(line=>{
      const match=line.match(pattern);
      return match ? [{value:match[1],page:p.page,quote:line.trim()}] : [];
    }));
    return {field,hits,review:hits.length===0 || (field!=='cantidades' && new Set(hits.map(h=>h.value)).size!==1)};
  });
}
