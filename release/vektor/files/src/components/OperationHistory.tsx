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
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Historial de cambios</h2>
          <p className="mt-0.5 text-xs text-slate-500">Consulta trazabilidad por folio exacto.</p>
        </div>
        <form className="flex items-center gap-2" onSubmit={e=>{e.preventDefault();setPage(0);setQuery(folio.trim());}}>
          <input
            aria-label="Folio exacto"
            placeholder="Folio exacto"
            value={folio}
            onChange={e=>setFolio(e.target.value)}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#215acb] focus:outline-none sm:w-52"
          />
          <button
            type="submit"
            className="inline-flex h-9 shrink-0 items-center rounded-lg bg-[#215acb] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6]"
          >
            Buscar
          </button>
        </form>
      </div>

      {status && <p role="status" className="text-xs text-slate-600">{status}</p>}

      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th scope="col" className="px-3.5 py-2 font-semibold">Folio</th>
                <th scope="col" className="px-3.5 py-2 font-semibold">Acción</th>
                <th scope="col" className="px-3.5 py-2 font-semibold">Usuario</th>
                <th scope="col" className="px-3.5 py-2 text-right font-semibold">Fecha</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.slice(0,25).map(r=>(
                <tr key={r.event_id} className="hover:bg-slate-50/70">
                  <td className="px-3.5 py-2 font-mono font-semibold text-[#1b4fb6]">{r.folio}</td>
                  <td className="px-3.5 py-2 text-slate-800">{r.action}</td>
                  <td className="px-3.5 py-2 text-slate-700">{r.actor_name}</td>
                  <td className="px-3.5 py-2 text-right font-mono tabular-nums text-slate-500">
                    {new Date(r.occurred_at).toLocaleString('es-PA')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(rows.length>25 || page>0) && (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={page===0}
            onClick={()=>setPage(p=>p-1)}
            className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Anterior
          </button>
          <button
            type="button"
            disabled={rows.length<26}
            onClick={()=>setPage(p=>p+1)}
            className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Siguiente
          </button>
        </div>
      )}
    </section>
  );
}
