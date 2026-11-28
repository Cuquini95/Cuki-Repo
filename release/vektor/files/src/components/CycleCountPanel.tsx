import { useState } from 'react';
import { useFleet } from '../store/FleetContext';
import { getPartWarehouseStocks } from '../utils/format';
import { uid } from '../utils/recordIds';
import type { CountAction } from '../utils/cycleCount';

export function CycleCountPanel({close}:{close:()=>void}) {
  const {state,authUser,cycleCount,syncNowToCloud,can} = useFleet();
  const warehouses = [...new Set(state.parts.flatMap(p => Object.keys(getPartWarehouseStocks(p))))];
  const rounds = (state.cycleCounts ?? []).filter(r=>r.projectId===state.settings.activeProjectId);
  const [id,setId] = useState('');
  const [warehouse,setWarehouse] = useState(warehouses[0] ?? '');
  const [selected,setSelected] = useState<string[]>([]);
  const [values,setValues] = useState<Record<string,string>>({});
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const round = rounds.find(r=>r.id===id);
  const parts = state.parts.filter(p=>warehouse in getPartWarehouseStocks(p));
  const lines = round?.lines.filter(l => round.status!=='Reconteo' || l.expected!==l.counted) ?? [];
  async function submit(action:CountAction) {
    if (busy) return;
    setMessage('');
    const result=cycleCount(action);
    if (!result.ok) {setMessage(result.error ?? 'No se pudo guardar la ronda.');return;}
    setId(action.id); setValues({}); setBusy(true);
    try { if (!(await syncNowToCloud('Ronda guardada')).ok) setMessage('Guardado pendiente. Revisa el aviso de sincronización.'); }
    finally {setBusy(false);}
  }
  return <section className="mx-auto max-w-3xl space-y-4 rounded-lg bg-white p-4">
    <button type="button" onClick={close}>Volver a repuestos</button>
    <h2 className="text-xl font-bold">Conteo cíclico</h2>
    <label className="block">Ronda <select value={id} onChange={e=>{setId(e.target.value);setValues({});setMessage('');}}>
      <option value="">Nueva ronda</option>{rounds.map(r=><option key={r.id} value={r.id}>{r.id} · {r.warehouse} · {r.status}</option>)}</select></label>
    {!round ? <><label className="block">Bodega <select value={warehouse} onChange={e=>{setWarehouse(e.target.value);setSelected([]);}}>{warehouses.map(w=><option key={w}>{w}</option>)}</select></label>
      <fieldset className="space-y-1"><legend>Seleccionar piezas</legend>
        <button type="button" onClick={()=>setSelected(parts.map(p=>p.id))}>Seleccionar todas ({parts.length})</button>
        {parts.map(p=><label key={p.id} className="block"><input type="checkbox" checked={selected.includes(p.id)} onChange={e=>setSelected(e.target.checked ? [...selected,p.id] : selected.filter(k=>k!==p.id))}/> {p.sku} · {p.name}</label>)}
      </fieldset><button disabled={busy || !selected.length} onClick={()=>submit({type:'open',id:uid('CC'),warehouse,partIds:selected})}>Iniciar conteo ciego</button>
    </> : <><p>{round.warehouse} · {round.status}</p>
      {['Conteo','Reconteo'].includes(round.status) ? <form className="space-y-2" onSubmit={e=>{e.preventDefault();void submit({id,type:round.status==='Reconteo'?'recount':'count',values:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,Number(v)]))});}}>
        {lines.map(l=><label key={l.partId} className="flex justify-between gap-2">{state.parts.find(p=>p.id===l.partId)?.sku}
          <input type="number" required min="0" step="any" className="w-20 rounded border" value={values[l.partId] ?? ''} onChange={e=>setValues({...values,[l.partId]:e.target.value})}/></label>)}
        <button disabled={busy}>{round.status==='Reconteo'?'Confirmar reconteo':'Entregar conteo'}</button></form> :
        <><p>{round.lines.length} piezas · {round.lines.filter(l=>l.expected!==l.counted).length} diferencias</p>
          {round.lines.filter(l=>l.expected!==l.counted).map(l=><p key={l.partId}>{state.parts.find(p=>p.id===l.partId)?.sku} · Libro {l.expected} · Conteo {l.counted} · Reconteo {l.recounted}</p>)}
          {round.status==='Por aprobar' && (can('purchasing:approve') && ![round.countedBy,round.recountedBy].includes(authUser?.uid) ?
            <button disabled={busy} onClick={()=>submit({id,type:'approve'})}>Aprobar y contabilizar</button> : <p>Se requiere otra cuenta de Gerencia para aprobar.</p>)}
          {round.approvedName && <p>{round.approvedName} · {round.approvedAt}</p>}</>}
    </>}
    {message && <p role="alert">{message}</p>}
  </section>;
}
