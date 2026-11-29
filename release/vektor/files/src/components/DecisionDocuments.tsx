import {useEffect,useRef,useState} from 'react';
import type {FleetState} from '../types/fleet';
import {citedPassage,invoiceFields,normalizeTerms,readLocalPdf,type LocalPdf} from '../utils/decisionSupport/documents';
import {scopedRecords} from '../utils/decisionSupport/operations';
import {downloadDecision} from './DecisionTrials';

const inputClass =
  'mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20';
const primaryBtn =
  'inline-flex min-h-9 items-center justify-center rounded-lg bg-[#215acb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6] disabled:cursor-not-allowed disabled:bg-slate-300';
const secondaryBtn =
  'inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

export function DecisionDocuments({state,actor,mode}:{state:FleetState;actor:string;mode:'manual'|'diagnosis'|'invoice'}){
  const project=state.settings.activeProjectId, rows=scopedRecords(state,project);
  const [target,setTarget]=useState(''),[pdf,setPdf]=useState<LocalPdf>(),[approval,setApproval]=useState(''),[question,setQuestion]=useState(''),[searched,setSearched]=useState('');
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[review,setReview]=useState('');
  const seq=useRef(0);
  useEffect(()=>()=>{seq.current++},[]);
  const [url,setUrl]=useState('');
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url]);
  function resetSource(){seq.current++;setUrl('');setPdf(undefined);setApproval('');setSearched('');setReview('');setError('');setBusy(false)}
  async function load(file:File|undefined){
    resetSource();if(!file)return;
    const request=seq.current;setBusy(true);
    try{const parsed=await readLocalPdf(file);if(request!==seq.current)return;setPdf(parsed);setUrl(URL.createObjectURL(file))}
    catch(e){if(request===seq.current)setError(e instanceof Error?e.message:'No se pudo leer el archivo.')}
    finally{if(request===seq.current)setBusy(false)}
  }
  const diagnostic=mode==='diagnosis', invoice=mode==='invoice';
  const issue=diagnostic?rows.issues.find(i=>i.id===target):undefined;
  const asset=diagnostic?issue?.vehicleId:target;
  const options=invoice?state.purchaseOrders.filter(p=>(p.projectId||'tmf-panama')===project).map(p=>({id:p.id,label:p.code})):
    diagnostic?rows.issues.map(i=>({id:i.id,label:i.code+' · '+i.title})):rows.vehicles.map(v=>({id:v.id,label:v.code}));
  const citation=pdf && asset && searched?citedPassage({...pdf,approval,vehicleId:asset},searched,asset,diagnostic):undefined;
  const order=invoice?state.purchaseOrders.find(p=>p.id===target&&(p.projectId||'tmf-panama')===project):undefined;
  const quantities=(values:string[])=>values.map(v=>Number(v.replace(',','.'))).sort((a,b)=>a-b).join('|');
  const expected=order?{
    proveedor:order.vendorName || state.vendors.find(v=>v.id===order.vendorId)?.name || '',
    folio:order.invoiceNumber || '', cantidades:order.items.map(i=>String(i.invoicedQty??i.quantity)).join(' | '),
    impuestos:order.invoiceTax===undefined?'':String(order.invoiceTax)
  }:undefined;
  const extracted=pdf && invoiceFields(pdf).map(field=>{
    const baseline=expected?.[field.field as keyof typeof expected]||'';
    const values=field.hits.map(h=>h.value);
    const agrees=!field.review && !!baseline && (field.field==='cantidades'?quantities(values)===quantities(baseline.split(' | ')):
      field.field==='impuestos'?Number(values[0].replace(',','.'))===Number(baseline):
      normalizeTerms(values[0])===normalizeTerms(baseline));
    return {...field,baseline,agrees};
  });
  const targetLabel = invoice?'Orden de compra':diagnostic?'Falla registrada':'Equipo del manual';
  return (
    <div className="space-y-4 text-xs">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block font-medium text-slate-700">
          {targetLabel}
          <select aria-label={targetLabel} className={inputClass} value={target} onChange={e=>{resetSource();setQuestion('');setTarget(e.target.value)}}>
            <option value="">Seleccionar</option>
            {options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
        </label>
        <label className="block font-medium text-slate-700">
          {invoice?'PDF de factura o remisión':'PDF de la edición aprobada para este equipo'}
          <input
            aria-label="Documento PDF"
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-xs text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-[#eef4ff] file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-[#163f92] hover:file:bg-[#dce8ff] disabled:opacity-50"
            type="file"
            disabled={!target}
            accept="application/pdf,.pdf"
            onChange={e=>{const f=e.target.files?.[0];e.target.value='';void load(f)}}
          />
        </label>
      </div>

      {issue && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-700">
          <span className="font-mono font-semibold text-slate-900">{issue.code}</span> · {issue.description} · <span className="font-medium text-slate-900">{issue.status}</span>
        </div>
      )}

      {busy && <p role="status" className="text-slate-600">Leyendo páginas…</p>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-700">{error}</p>}

      {pdf && (
        <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50/50 p-4">
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
            <span className="font-semibold text-slate-900">{pdf.name}</span>
            <span className="font-mono text-[11px] text-slate-500">{pdf.pages.length} páginas</span>
          </div>

          {invoice && extracted ? (
            <div className="space-y-3">
              <p className="text-slate-600">Compara cada campo con la OC y el PDF. Verifica la correspondencia por renglón de las cantidades.</p>
              <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                {extracted.map(f=>(
                  <li key={f.field} className="space-y-1 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold capitalize text-slate-900">{f.field}</span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${f.agrees ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                        {f.agrees ? 'Coincide' : 'Requiere revisión'}
                      </span>
                    </div>
                    <p className="text-slate-600">OC · <span className="font-mono text-slate-800">{f.baseline||'Sin dato'}</span></p>
                    {f.hits.length ? f.hits.map((h,i)=>(
                      <p key={i} className="text-slate-700">
                        <a href={url+'#page='+h.page} target="_blank" rel="noreferrer" className="font-semibold text-[#1b4fb6] hover:underline">p. {h.page}</a> · {h.quote}
                      </p>
                    )) : <p className="text-slate-500">Sin extracción segura.</p>}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="block font-medium text-slate-700">
                Referencia de aprobación del manual
                <input className={inputClass} value={approval} onChange={e=>{setApproval(e.target.value);setSearched('')}}/>
              </label>
              <form onSubmit={e=>{e.preventDefault();setSearched(question);setReview('')}} className="space-y-2.5">
                <label className="block font-medium text-slate-700">
                  {diagnostic?'Síntoma o término de diagnóstico':'Pregunta o términos del manual'}
                  <input className={inputClass} value={question} required onChange={e=>{setQuestion(e.target.value);setSearched('')}}/>
                </label>
                <button type="submit" disabled={!approval.trim()} className={primaryBtn}>
                  {diagnostic?'Buscar prueba en el manual':'Consultar manual'}
                </button>
              </form>
              {searched && (
                <div role="status" className="rounded-lg border border-slate-200 bg-white p-3.5">
                  {citation ? (
                    <div className="space-y-2">
                      <blockquote className="border-l-2 border-[#215acb] pl-3 text-slate-800">{citation.quote}</blockquote>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                        <a className="font-semibold text-[#1b4fb6] hover:underline" target="_blank" rel="noreferrer" href={url+'#page='+citation.page}>
                          {citation.name} · p. {citation.page}
                        </a>
                        <span>Aprobación declarada · {approval}</span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-slate-600">Sin pasaje que sustente una respuesta con esos términos.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {(invoice || searched) && (
            <div className="space-y-2.5 border-t border-slate-200 pt-3">
              <label className="block font-medium text-slate-700">
                {diagnostic?'Dictamen del supervisor y recomendaciones improcedentes':'Conclusión de la revisión'}
                <textarea
                  rows={3}
                  className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none"
                  value={review}
                  onChange={e=>setReview(e.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={!review.trim()}
                className={secondaryBtn}
                onClick={()=>downloadDecision('revision-documental.json',{
                  project,actor,at:new Date().toISOString(),target,mode,document:pdf.name,sha256:pdf.sha256,approval,
                  question:searched,citation: citation||null,fields:invoice?extracted:undefined,review
                })}
              >
                Descargar revisión con folio y huella
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
