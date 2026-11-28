import {useMemo,useState} from 'react';
import {useFleet} from '../store/FleetContext';
import {SHIFT_PRESETS} from '../utils/format';
import {todayIso} from '../utils/reportDates';
import {costAlerts,handoff,pendingProposals,rankWork,reportAnswers,scopedRecords} from '../utils/decisionSupport/operations';
import {DecisionDocuments} from './DecisionDocuments';
import {DecisionQuestion} from './DecisionQuestion';
import {DecisionTrials,downloadDecision} from './DecisionTrials';

const modes={query:'Consulta de flota',manual:'Consulta de manual',diagnosis:'Pruebas de diagnóstico',handoff:'Entrega de turno',rank:'Orden de trabajo sugerido',invoice:'Lectura de factura',cost:'Anomalías de gastos',review:'Revisión de acciones',trials:'Evaluación de pronósticos y papel'};
export function DecisionSupport(){
  const {state,authUser,cloudProfile,can,saveRecordEdit}=useFleet();
  const project=state.settings.activeProjectId;
  const [mode,setMode]=useState<keyof typeof modes>('query'),[day,setDay]=useState(()=>todayIso(state.settings.timezone)),[shift,setShift]=useState(SHIFT_PRESETS[0].name);
  const [confirmed,setConfirmed]=useState(''),[note,setNote]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[comparison,setComparison]=useState('');
  const rows=useMemo(()=>scopedRecords(state,project),[state,project]);
  const ranked=useMemo(()=>mode==='rank'?rankWork(rows):[],[rows,mode]);
  const alerts=useMemo(()=>mode==='cost'?costAlerts(rows.expenses):[],[rows,mode]);
  const proposals=mode==='review'?pendingProposals(rows):[], hand=mode==='handoff'?handoff(state,project,day,shift):undefined;
  if(!authUser || !cloudProfile || authUser.uid!==cloudProfile.user_id)return <p>Se requiere una cuenta del proyecto.</p>;
  const admin=cloudProfile.role==='gerencia' && state.settings.activeRole==='gerencia';
  const order=comparison.split(/[,\n]/).map(s=>s.trim()).filter(Boolean);
  const validOrder=ranked.length>0 && order.length===ranked.length && new Set(order).size===order.length && ranked.every(r=>order.includes(r.w.code));
  return <section className="space-y-3 rounded border bg-white p-3 text-sm">
    <label className="block font-semibold">Apoyo a decisiones · {state.settings.projectCode}<select className="mt-1 block w-full rounded border p-2" value={mode} onChange={e=>{setMode(e.target.value as keyof typeof modes);setConfirmed('');setNote('');setStatus('')}}>
      {Object.entries(modes).filter(([id])=>id!=='review'||admin).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
    {mode==='query'&&<DecisionQuestion answers={reportAnswers(rows)}/>}
    {(mode==='manual'||mode==='diagnosis'||mode==='invoice')&&<DecisionDocuments key={project+'/'+mode} mode={mode} state={state} actor={authUser.uid}/>}
    {mode==='trials'&&<DecisionTrials key={project} project={project}/>}
    {mode==='handoff'&&<><label>Fecha operativa <input className="rounded border p-1" type="date" value={day} onChange={e=>setDay(e.target.value)}/></label><label className="block">Turno <select className="rounded border p-1" value={shift} onChange={e=>setShift(e.target.value as typeof shift)}>{SHIFT_PRESETS.map(s=><option key={s.name}>{s.name}</option>)}</select></label>
      {hand?<><p><b>Partes aceptados</b> · {hand.parts.join(', ')}</p><ul>{hand.entries.map((e,i)=><li key={i}>{e}</li>)}</ul>
      {!hand.entries.length&&<p>Sin eventos respaldados en los historiales disponibles.</p>}{hand.uncertain.length>0&&<details><summary>Conciliar {hand.uncertain.length} referencias antes de entregar</summary><ul>{hand.uncertain.map((e,i)=><li key={i}>{e}</li>)}</ul></details>}
      <button className="underline" onClick={()=>downloadDecision('entrega-turno.json',{project,day,shift,...hand})}>Descargar resumen con folios</button></>:<p>Sin partes aceptados para este turno.</p>}</>}
    {mode==='rank'&&<><p>Riesgo máximo entre la OT y sus fallas abiertas. A igual riesgo se considera el vencimiento y luego el mayor costo estimado.</p>
      <ol className="list-decimal space-y-1 pl-5">{ranked.map(r=><li key={r.w.id}>{r.w.code} · {r.w.summary} · {r.score===4?'Riesgo crítico':r.w.priority} · {r.cost===null?'Costo sin dato':r.cost.toFixed(2)+' '+state.settings.currency} · {r.linked.map(i=>i.code).join(', ')}</li>)}</ol>
      {ranked.length>0?<><label className="block">Orden del jefe de taller (folios separados por coma)<textarea className="block w-full rounded border p-2" value={comparison} onChange={e=>setComparison(e.target.value)}/></label>
        <button disabled={!validOrder} className="underline disabled:opacity-50" onClick={()=>downloadDecision('comparacion-prioridades.json',{project,actor:authUser.uid,at:new Date().toISOString(),
          work:ranked.map((r,i)=>({folio:r.w.code,rank:i+1,referenceRank:order.indexOf(r.w.code)+1,critical:r.score===4,criticalRelegated:r.score===4 && i>order.indexOf(r.w.code)}))})}>Descargar comparación por OT</button></>:<p>Sin OT abiertas en el proyecto.</p>}</>}
    {mode==='cost'&&<><p>Compara el gasto con al menos cinco gastos anteriores de igual equipo y categoría. Avisa al superar el mayor de 25 % de la mediana, tres desviaciones robustas y una centésima.</p>
      {!alerts.length&&<p>Sin desviaciones respaldadas con ese historial.</p>}{alerts.map(a=><details key={a.row.id} className="border-t py-1"><summary>{a.row.reference || a.row.id} · {a.row.amount.toFixed(2)} {state.settings.currency} · {a.row.date}</summary>
        <p>{a.row.expenseType} · Mediana {a.center.toFixed(2)} · {a.n} comprobantes previos · umbral de diferencia {a.threshold.toFixed(2)}</p><p>{a.row.notes}</p>
        <p>Registro de gasto · {a.row.id}</p>{a.row.attachments?.filter(f=>f.dataUrl?.startsWith('data:application/pdf;base64,') || /^data:image\/(?:png|jpeg|webp);base64,/.test(f.dataUrl||'')).map(f=><a key={f.id} className="block underline" href={f.dataUrl} download={f.name}>{f.name}</a>)}</details>)}</>}
    {mode==='review'&&admin&&<><p>Contrasta la falla con su OT crítica antes de elevar la prioridad.</p>{!proposals.length&&<p>Sin propuestas pendientes.</p>}
      {proposals.map(p=><div key={p.issue.id} className="space-y-2 border-t py-2"><p>{p.reason}</p>
        <label className="block"><input type="checkbox" checked={confirmed===p.reason} onChange={e=>{setConfirmed(e.target.checked?p.reason:'');setNote('')}}/> Revisé los dos folios y autorizo elevar la prioridad</label>
        {confirmed===p.reason&&<label className="block">Fundamento de la decisión<input className="block w-full rounded border p-2" value={note} onChange={e=>setNote(e.target.value)}/></label>}
        <button className="rounded border px-2 py-1 disabled:opacity-50" disabled={busy || confirmed!==p.reason || !note.trim() || !can('issue:resolve')} onClick={async()=>{
          if(busy||confirmed!==p.reason||!note.trim()||!admin||!can('issue:resolve'))return;
          setBusy(true);try{
            const result=await saveRecordEdit('issues',p.issue.id,{priority:{before:p.issue.priority,after:'Crítica'}},
              p.reason+' · revisión '+authUser.uid+' · '+note.trim(), {method:'risk-1',workOrderId:p.work.id,before:p.issue.priority,after:'Crítica',reviewerId:authUser.uid,confirmed:true,reason:note.trim()});
            setStatus(result.ok?'Cambio confirmado y registrado.':result.error||'Pendiente de confirmación.');
            if(result.ok){setConfirmed('');setNote('')}
          }catch{setStatus('Sin confirmación. Revisa la bitácora.')}finally{setBusy(false)}
        }}>Confirmar cambio</button></div>)}
      <p role="status">{status}</p>
      <details><summary>Revisiones registradas</summary>{state.auditLogs.filter(a=>a.projectId===project&&a.action==='issues:edit'&&a.decisionReview?.method==='risk-1').map(a=><p key={a.id}>{a.timestamp} · {a.actorName} · {a.summary}</p>)}</details></>}
  </section>;
}
