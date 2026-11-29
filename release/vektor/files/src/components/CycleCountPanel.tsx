import { useState } from 'react';
import { useFleet } from '../store/FleetContext';
import { getPartWarehouseStocks } from '../utils/format';
import { uid } from '../utils/recordIds';
import type { CountAction } from '../utils/cycleCount';

const inputClass =
  'mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20';
const primaryBtn =
  'inline-flex min-h-10 items-center justify-center rounded-lg bg-[#215acb] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6] disabled:cursor-not-allowed disabled:bg-slate-300';
const secondaryBtn =
  'inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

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
  const diffs = round ? round.lines.filter(l=>l.expected!==l.counted) : [];
  return (
    <section className="mx-auto max-w-3xl space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <button
            type="button"
            onClick={close}
            className="text-xs font-medium text-[#1b4fb6] hover:underline"
          >
            ← Volver a repuestos
          </button>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">Conteo cíclico</h2>
        </div>
        {round && (
          <span className="inline-flex items-center rounded-full bg-[#eef4ff] px-3 py-1 text-xs font-semibold text-[#163f92]">
            {round.warehouse} · {round.status}
          </span>
        )}
      </div>

      <label className="block text-xs font-medium text-slate-700">
        Ronda
        <select
          className={inputClass}
          value={id}
          onChange={e=>{setId(e.target.value);setValues({});setMessage('');}}
        >
          <option value="">Nueva ronda</option>
          {rounds.map(r=><option key={r.id} value={r.id}>{r.id} · {r.warehouse} · {r.status}</option>)}
        </select>
      </label>

      {!round ? (
        <div className="space-y-4">
          <label className="block text-xs font-medium text-slate-700">
            Bodega
            <select
              className={inputClass}
              value={warehouse}
              onChange={e=>{setWarehouse(e.target.value);setSelected([]);}}
            >
              {warehouses.map(w=><option key={w}>{w}</option>)}
            </select>
          </label>
          <fieldset className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/50 p-4">
            <legend className="px-1 text-xs font-semibold text-slate-800">Seleccionar piezas</legend>
            <div className="flex justify-end">
              <button
                type="button"
                className={secondaryBtn}
                onClick={()=>setSelected(parts.map(p=>p.id))}
              >
                Seleccionar todas ({parts.length})
              </button>
            </div>
            <div className="max-h-64 divide-y divide-slate-200/80 overflow-y-auto rounded-md border border-slate-200 bg-white">
              {parts.map(p=>(
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center gap-2.5 px-3 py-2.5 text-xs text-slate-800 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 text-[#215acb]"
                    checked={selected.includes(p.id)}
                    onChange={e=>setSelected(e.target.checked ? [...selected,p.id] : selected.filter(k=>k!==p.id))}
                  />
                  <span className="font-mono font-semibold text-slate-900">{p.sku}</span>
                  <span className="text-slate-600">· {p.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="button"
            className={primaryBtn}
            disabled={busy || !selected.length}
            onClick={()=>submit({type:'open',id:uid('CC'),warehouse,partIds:selected})}
          >
            Iniciar conteo ciego
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {['Conteo','Reconteo'].includes(round.status) ? (
            <form
              className="space-y-3"
              onSubmit={e=>{
                e.preventDefault();
                void submit({
                  id,
                  type:round.status==='Reconteo'?'recount':'count',
                  values:Object.fromEntries(Object.entries(values).map(([k,v])=>[k,Number(v)])),
                });
              }}
            >
              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {lines.map(l=>{
                  const part = state.parts.find(p=>p.id===l.partId);
                  return (
                    <label
                      key={l.partId}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                    >
                      <span className="min-w-0">
                        <span className="font-mono font-semibold text-slate-900">{part?.sku ?? l.partId}</span>
                        {part?.name && <span className="ml-1.5 text-slate-600">{part.name}</span>}
                      </span>
                      <input
                        type="number"
                        required
                        min="0"
                        step="any"
                        className="h-9 w-24 rounded-md border border-slate-300 bg-white px-2.5 text-right font-mono text-xs text-slate-900 focus:border-[#215acb] focus:outline-none"
                        value={values[l.partId] ?? ''}
                        onChange={e=>setValues({...values,[l.partId]:e.target.value})}
                      />
                    </label>
                  );
                })}
              </div>
              <button type="submit" className={primaryBtn} disabled={busy}>
                {round.status==='Reconteo'?'Confirmar reconteo':'Entregar conteo'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
                <div>
                  <div className="text-slate-500">Piezas contadas</div>
                  <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-slate-900">{round.lines.length}</div>
                </div>
                <div>
                  <div className="text-slate-500">Diferencias detectadas</div>
                  <div className={`mt-0.5 font-mono text-lg font-semibold tabular-nums ${diffs.length > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                    {diffs.length}
                  </div>
                </div>
              </div>

              {diffs.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th scope="col" className="px-3.5 py-2 font-semibold">SKU</th>
                        <th scope="col" className="px-3.5 py-2 text-right font-semibold">Libro</th>
                        <th scope="col" className="px-3.5 py-2 text-right font-semibold">Conteo</th>
                        <th scope="col" className="px-3.5 py-2 text-right font-semibold">Reconteo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {diffs.map(l=>(
                        <tr key={l.partId}>
                          <td className="px-3.5 py-2 font-semibold text-slate-900">{state.parts.find(p=>p.id===l.partId)?.sku}</td>
                          <td className="px-3.5 py-2 text-right text-slate-700">{l.expected}</td>
                          <td className="px-3.5 py-2 text-right text-amber-800">{l.counted}</td>
                          <td className="px-3.5 py-2 text-right text-slate-900">{l.recounted ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {round.status==='Por aprobar' && (
                can('purchasing:approve') && ![round.countedBy,round.recountedBy].includes(authUser?.uid) ? (
                  <button type="button" className={primaryBtn} disabled={busy} onClick={()=>submit({id,type:'approve'})}>
                    Aprobar y contabilizar
                  </button>
                ) : (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    Se requiere otra cuenta de Gerencia para aprobar.
                  </p>
                )
              )}
              {round.approvedName && (
                <p className="text-xs text-slate-600">
                  Aprobado por <span className="font-semibold text-slate-900">{round.approvedName}</span> · <span className="font-mono">{round.approvedAt}</span>
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {message && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {message}
        </p>
      )}
    </section>
  );
}
