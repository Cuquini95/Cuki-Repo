import React, {useEffect, useState} from 'react';
import {PILOT_PROJECT_ID, requireClient} from '../services/supabasePilot';

type Row = {event_id:number;occurred_at:string;actor_name:string;action:string;folio:string;collection:string};
export function OperationHistory() {
  const [folio,setFolio]=useState(''), [query,setQuery]=useState(''), [page,setPage]=useState(0);
  const [rows,setRows]=useState<Row[]>([]), [status,setStatus]=useState('Cargando…');
  useEffect(()=>{
    let current=true;
    async function load() {
      setStatus('Cargando…');
      let lookup=requireClient().from('vektor_operation_history').select('event_id,occurred_at,actor_name,action,folio,collection')
        .eq('project_id',PILOT_PROJECT_ID).order('event_id',{ascending:false});
      if(query) lookup=lookup.eq('folio',query);
      const {data,error}=await lookup.range(page*25,page*25+25);
      if(current){setRows(error?[]:data??[]);setStatus(error?'No se pudo consultar el historial.':(data?.length?'':'Sin movimientos.'));}
    }
    void load().catch(()=>{if(current){setStatus('Historial sin conexión.');setRows([]);}});
    return ()=>{current=false;};
  },[query,page]);
  return <section className="rounded border bg-white p-3 space-y-2"><h2 className="font-semibold">Historial de cambios</h2>
    <form className="flex gap-2" onSubmit={e=>{e.preventDefault();setPage(0);setQuery(folio.trim());}}>
      <input aria-label="Folio exacto" placeholder="Folio exacto" value={folio} onChange={e=>setFolio(e.target.value)} className="border rounded px-2"/>
      <button className="rounded border px-2">Buscar</button></form>
    {status && <p role="status">{status}</p>}
    <ul className="divide-y">{rows.slice(0,25).map(r=><li key={r.event_id} className="py-1 text-xs"><strong>{r.folio}</strong> · {r.action} · {r.actor_name} · {new Date(r.occurred_at).toLocaleString('es-PA')}</li>)}</ul>
    {(rows.length>25 || page>0) && <div className="flex gap-3"><button disabled={page===0} onClick={()=>setPage(p=>p-1)}>Anterior</button><button disabled={rows.length<26} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>}</section>;
}
