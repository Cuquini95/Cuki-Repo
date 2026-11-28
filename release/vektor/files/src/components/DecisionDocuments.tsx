import {useEffect,useRef,useState} from 'react';
import type {FleetState} from '../types/fleet';
import {citedPassage,invoiceFields,normalizeTerms,readLocalPdf,type LocalPdf} from '../utils/decisionSupport/documents';
import {scopedRecords} from '../utils/decisionSupport/operations';
import {downloadDecision} from './DecisionTrials';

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
  return <div className="space-y-3">
    <label className="block">{invoice?'Orden de compra':diagnostic?'Falla registrada':'Equipo del manual'}<select aria-label={invoice?'Orden de compra':diagnostic?'Falla registrada':'Equipo del manual'} className="block w-full rounded border p-2" value={target} onChange={e=>{resetSource();setQuestion('');setTarget(e.target.value)}}><option value="">Seleccionar</option>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
    {issue&&<p>{issue.code} · {issue.description} · {issue.status}</p>}
    <label className="block">{invoice?'PDF de factura o remisión':'PDF de la edición aprobada para este equipo'}<input aria-label="Documento PDF" className="mt-1 block max-w-full" type="file" disabled={!target} accept="application/pdf,.pdf" onChange={e=>{const f=e.target.files?.[0];e.target.value='';void load(f)}}/></label>
    {busy&&<p role="status">Leyendo páginas…</p>}{error&&<p role="alert">{error}</p>}
    {pdf&&<><p>{pdf.name} · {pdf.pages.length} páginas</p>{invoice&&extracted?
      <><p>Compara cada campo con la OC y el PDF. Verifica la correspondencia por renglón de las cantidades.</p><ul>{extracted.map(f=><li key={f.field} className="border-t py-2"><b>{f.field} · {f.agrees?'Coincide':'Requiere revisión'}</b><p>OC · {f.baseline||'Sin dato'}</p>{f.hits.length?f.hits.map((h,i)=><p key={i}><a href={url+'#page='+h.page} target="_blank" rel="noreferrer" className="underline">p. {h.page}</a> · {h.quote}</p>):<p>Sin extracción segura.</p>}</li>)}</ul></> :
      <><label className="block">Referencia de aprobación del manual<input className="block w-full rounded border p-2" value={approval} onChange={e=>{setApproval(e.target.value);setSearched('')}}/></label>
      <form onSubmit={e=>{e.preventDefault();setSearched(question);setReview('')}} className="space-y-2"><label className="block">{diagnostic?'Síntoma o término de diagnóstico':'Pregunta o términos del manual'}<input className="block w-full rounded border p-2" value={question} required onChange={e=>{setQuestion(e.target.value);setSearched('')}}/></label>
      <button disabled={!approval.trim()} className="rounded border px-3 py-1 disabled:opacity-50">{diagnostic?'Buscar prueba en el manual':'Consultar manual'}</button></form>
      {searched&&<div role="status">{citation?<><blockquote className="border-l-2 pl-2">{citation.quote}</blockquote><a className="underline" target="_blank" rel="noreferrer" href={url+'#page='+citation.page}>{citation.name} · p. {citation.page}</a><p>Aprobación declarada · {approval}</p></>:'Sin pasaje que sustente una respuesta con esos términos.'}</div>}</>}
      {(invoice||searched)&&<><label className="block">{diagnostic?'Dictamen del supervisor y recomendaciones improcedentes':'Conclusión de la revisión'}<textarea className="block w-full rounded border p-2" value={review} onChange={e=>setReview(e.target.value)}/></label>
      <button disabled={!review.trim()} className="underline disabled:opacity-50" onClick={()=>downloadDecision('revision-documental.json',{
        project,actor,at:new Date().toISOString(),target,mode,document:pdf.name,sha256:pdf.sha256,approval,
        question:searched,citation: citation||null,fields:invoice?extracted:undefined,review
      })}>Descargar revisión con folio y huella</button></>}
    </>}
  </div>;
}
