import {useMemo,useState} from 'react';
import {useFleet} from '../store/FleetContext';
import {SHIFT_PRESETS} from '../utils/format';
import {todayIso} from '../utils/reportDates';
import {costAlerts,handoff,pendingProposals,rankWork,reportAnswers,scopedRecords} from '../utils/decisionSupport/operations';
import {DecisionDocuments} from './DecisionDocuments';
import {DecisionQuestion} from './DecisionQuestion';
import {DecisionTrials,downloadDecision} from './DecisionTrials';

const modes={query:'Consulta de flota',manual:'Consulta de manual',diagnosis:'Pruebas de diagnóstico',handoff:'Entrega de turno',rank:'Orden de trabajo sugerido',invoice:'Lectura de factura',cost:'Anomalías de gastos',review:'Revisión de acciones',trials:'Evaluación de pronósticos y papel'};
const fieldClass = 'mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20';
const primaryBtn = 'inline-flex min-h-9 items-center justify-center rounded-lg bg-[#215acb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6] disabled:cursor-not-allowed disabled:bg-slate-300';
const secondaryBtn = 'inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

export function DecisionSupport(){
  const {state,authUser,cloudProfile,can,saveRecordEdit}=useFleet();
  const project=state.settings.activeProjectId;
  const [mode,setMode]=useState<keyof typeof modes>('query'),[day,setDay]=useState(()=>todayIso(state.settings.timezone)),[shift,setShift]=useState(SHIFT_PRESETS[0].name);
  const [confirmed,setConfirmed]=useState(''),[note,setNote]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[comparison,setComparison]=useState('');
  const rows=useMemo(()=>scopedRecords(state,project),[state,project]);
  const ranked=useMemo(()=>mode==='rank'?rankWork(rows):[],[rows,mode]);
  const alerts=useMemo(()=>mode==='cost'?costAlerts(rows.expenses):[],[rows,mode]);
  const proposals=mode==='review'?pendingProposals(rows):[], hand=mode==='handoff'?handoff(state,project,day,shift):undefined;
  if(!authUser || !cloudProfile || authUser.uid!==cloudProfile.user_id)return <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700">Se requiere una cuenta del proyecto.</p>;
  const admin=cloudProfile.role==='gerencia' && state.settings.activeRole==='gerencia';
  const visibleModes = (Object.entries(modes) as [keyof typeof modes, string][]).filter(([id])=>id!=='review'||admin);
  const order=comparison.split(/[,\n]/).map(s=>s.trim()).filter(Boolean);
  const validOrder=ranked.length>0 && order.length===ranked.length && new Set(order).size===order.length && ranked.every(r=>order.includes(r.w.code));

  const switchMode = (next: keyof typeof modes) => {
    setMode(next);
    setConfirmed('');
    setNote('');
    setStatus('');
  };

  const moveOrderItem = (code: string, delta: -1 | 1) => {
    const base = validOrder ? [...order] : ranked.map(r => r.w.code);
    const idx = base.indexOf(code);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= base.length) return;
    [base[idx], base[nextIdx]] = [base[nextIdx], base[idx]];
    setComparison(base.join(', '));
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-xs sm:p-5">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold tracking-tight text-slate-900">Apoyo a decisiones</h2>
          <p className="mt-0.5 text-xs text-slate-500">Proyecto activo · {state.settings.projectCode}</p>
        </div>
        <label className="block text-xs font-medium text-slate-600 sm:hidden">
          Módulo de consulta
          <select className={fieldClass} value={mode} onChange={e=>switchMode(e.target.value as keyof typeof modes)}>
            {visibleModes.map(([id,name])=><option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </div>

      <div role="group" aria-label="Modos de apoyo a decisiones" className="hidden flex-wrap gap-1.5 sm:flex">
        {visibleModes.map(([id,name])=>{
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={()=>switchMode(id)}
              className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#215acb] text-white shadow-xs'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:border-[#b9d2ff] hover:bg-[#eef4ff] hover:text-[#163f92]'
              }`}
            >
              {name}
            </button>
          );
        })}
      </div>

      <div className="space-y-4 pt-1">
        {mode==='query'&&<DecisionQuestion answers={reportAnswers(rows)}/>}
        {(mode==='manual'||mode==='diagnosis'||mode==='invoice')&&<DecisionDocuments key={project+'/'+mode} mode={mode} state={state} actor={authUser.uid}/>}
        {mode==='trials'&&<DecisionTrials key={project} project={project}/>}

        {mode==='handoff'&&(
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Fecha operativa
                <input className={fieldClass} type="date" value={day} onChange={e=>setDay(e.target.value)}/>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                Turno
                <select className={fieldClass} value={shift} onChange={e=>setShift(e.target.value as typeof shift)}>
                  {SHIFT_PRESETS.map(s=><option key={s.name}>{s.name}</option>)}
                </select>
              </label>
            </div>
            {hand ? (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-xs">
                <p className="text-slate-800">
                  <span className="font-semibold text-slate-900">Partes aceptados</span> · <span className="font-mono">{hand.parts.join(', ')}</span>
                </p>
                {hand.entries.length > 0 ? (
                  <ul className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
                    {hand.entries.map((e,i)=><li key={i} className="px-3 py-2 text-slate-800">{e}</li>)}
                  </ul>
                ) : (
                  <p className="text-slate-500">Sin eventos respaldados en los historiales disponibles.</p>
                )}
                {hand.uncertain.length>0 && (
                  <details className="rounded-md border border-amber-200 bg-amber-50/70 p-3">
                    <summary className="cursor-pointer font-semibold text-amber-900">
                      Conciliar {hand.uncertain.length} referencias antes de entregar
                    </summary>
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-900">
                      {hand.uncertain.map((e,i)=><li key={i}>{e}</li>)}
                    </ul>
                  </details>
                )}
                <button type="button" className={secondaryBtn} onClick={()=>downloadDecision('entrega-turno.json',{project,day,shift,...hand})}>
                  Descargar resumen con folios
                </button>
              </div>
            ) : (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                Sin partes aceptados para este turno.
              </p>
            )}
          </div>
        )}

        {mode==='rank'&&(
          <div className="space-y-4">
            <p className="text-xs text-slate-600">
              Riesgo máximo entre la OT y sus fallas abiertas. A igual riesgo se considera el vencimiento y luego el mayor costo estimado.
            </p>
            {ranked.length>0 ? (
              <>
                <ol className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-xs">
                  {ranked.map((r, idx)=>(
                    <li key={r.w.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#eef4ff] font-mono text-[11px] font-bold text-[#163f92]">
                            {idx + 1}
                          </span>
                          <span className="font-mono font-semibold text-[#1b4fb6]">{r.w.code}</span>
                          <span className="font-medium text-slate-900">{r.w.summary}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          <span className={r.score===4 ? 'font-semibold text-red-700' : 'font-medium text-slate-700'}>
                            {r.score===4 ? 'Riesgo crítico' : r.w.priority}
                          </span>
                          {' · '}
                          <span className="font-mono tabular-nums">
                            {r.cost===null ? 'Costo sin dato' : `${r.cost.toFixed(2)} ${state.settings.currency}`}
                          </span>
                          {r.linked.length > 0 && ` · ${r.linked.map(i=>i.code).join(', ')}`}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          aria-label={`Subir ${r.w.code}`}
                          onClick={()=>moveOrderItem(r.w.code, -1)}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={`Bajar ${r.w.code}`}
                          onClick={()=>moveOrderItem(r.w.code, 1)}
                          className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                        >
                          ↓
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="wo-rank-comparison" className="text-xs font-medium text-slate-700">
                      Orden del jefe de taller (folios separados por coma)
                    </label>
                    <button
                      type="button"
                      className="text-xs font-medium text-[#1b4fb6] hover:underline"
                      onClick={()=>setComparison(ranked.map(r=>r.w.code).join(', '))}
                    >
                      Cargar orden sugerido
                    </button>
                  </div>
                  <textarea
                    id="wo-rank-comparison"
                    rows={2}
                    className="block w-full rounded-lg border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-900 focus:border-[#215acb] focus:outline-none"
                    value={comparison}
                    onChange={e=>setComparison(e.target.value)}
                  />
                  <button
                    type="button"
                    disabled={!validOrder}
                    className={primaryBtn}
                    onClick={()=>downloadDecision('comparacion-prioridades.json',{
                      project,
                      actor:authUser.uid,
                      at:new Date().toISOString(),
                      work:ranked.map((r,i)=>({
                        folio:r.w.code,
                        rank:i+1,
                        referenceRank:order.indexOf(r.w.code)+1,
                        critical:r.score===4,
                        criticalRelegated:r.score===4 && i>order.indexOf(r.w.code),
                      })),
                    })}
                  >
                    Descargar comparación por OT
                  </button>
                </div>
              </>
            ) : (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                Sin OT abiertas en el proyecto.
              </p>
            )}
          </div>
        )}

        {mode==='cost'&&(
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              Compara el gasto con al menos cinco gastos anteriores de igual equipo y categoría. Avisa al superar el mayor de 25 % de la mediana, tres desviaciones robustas y una centésima.
            </p>
            {!alerts.length ? (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                Sin desviaciones respaldadas con ese historial.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
                {alerts.map(a=>(
                  <details key={a.row.id} className="group p-3.5 text-xs">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold text-slate-900">
                      <span>{a.row.reference || a.row.id}</span>
                      <span className="font-mono tabular-nums text-amber-800">
                        {a.row.amount.toFixed(2)} {state.settings.currency} · {a.row.date}
                      </span>
                    </summary>
                    <div className="mt-2.5 space-y-1.5 border-t border-slate-100 pt-2.5 text-slate-600">
                      <p>
                        {a.row.expenseType} · Mediana <span className="font-mono text-slate-900">{a.center.toFixed(2)}</span> · {a.n} comprobantes previos · umbral de diferencia <span className="font-mono text-slate-900">{a.threshold.toFixed(2)}</span>
                      </p>
                      {a.row.notes && <p className="text-slate-700">{a.row.notes}</p>}
                      <p className="font-mono text-[11px] text-slate-500">Registro de gasto · {a.row.id}</p>
                      {a.row.attachments?.filter(f=>f.dataUrl?.startsWith('data:application/pdf;base64,') || /^data:image\/(?:png|jpeg|webp);base64,/.test(f.dataUrl||'')).map(f=>(
                        <a key={f.id} className="inline-block font-medium text-[#1b4fb6] hover:underline" href={f.dataUrl} download={f.name}>
                          {f.name}
                        </a>
                      ))}
                    </div>
                  </details>
                ))}
              </div>
            )}
          </div>
        )}

        {mode==='review'&&admin&&(
          <div className="space-y-4">
            <p className="text-xs text-slate-600">Contrasta la falla con su OT crítica antes de elevar la prioridad.</p>
            {!proposals.length && (
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                Sin propuestas pendientes.
              </p>
            )}
            {proposals.map(p=>(
              <div key={p.issue.id} className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-4 text-xs">
                <p className="font-medium text-slate-900">{p.reason}</p>
                <label className="flex cursor-pointer items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300 text-[#215acb]"
                    checked={confirmed===p.reason}
                    onChange={e=>{setConfirmed(e.target.checked?p.reason:'');setNote('')}}
                  />
                  Revisé los dos folios y autorizo elevar la prioridad
                </label>
                {confirmed===p.reason && (
                  <label className="block font-medium text-slate-700">
                    Fundamento de la decisión
                    <input className={fieldClass} value={note} onChange={e=>setNote(e.target.value)}/>
                  </label>
                )}
                <button
                  type="button"
                  className={primaryBtn}
                  disabled={busy || confirmed!==p.reason || !note.trim() || !can('issue:resolve')}
                  onClick={async()=>{
                    if(busy||confirmed!==p.reason||!note.trim()||!admin||!can('issue:resolve'))return;
                    setBusy(true);
                    try{
                      const result=await saveRecordEdit('issues',p.issue.id,{priority:{before:p.issue.priority,after:'Crítica'}},
                        p.reason+' · revisión '+authUser.uid+' · '+note.trim(), {method:'risk-1',workOrderId:p.work.id,before:p.issue.priority,after:'Crítica',reviewerId:authUser.uid,confirmed:true,reason:note.trim()});
                      setStatus(result.ok?'Cambio confirmado y registrado.':result.error||'Pendiente de confirmación.');
                      if(result.ok){setConfirmed('');setNote('')}
                    }catch{setStatus('Sin confirmación. Revisa la bitácora.')}finally{setBusy(false)}
                  }}
                >
                  Confirmar cambio
                </button>
              </div>
            ))}
            {status && <p role="status" className="rounded-lg border border-[#b9d2ff] bg-[#eef4ff] px-3.5 py-2 text-xs text-[#163f92]">{status}</p>}
            <details className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
              <summary className="cursor-pointer font-semibold text-slate-900">Revisiones registradas</summary>
              <div className="mt-2 divide-y divide-slate-100">
                {state.auditLogs.filter(a=>a.projectId===project&&a.action==='issues:edit'&&a.decisionReview?.method==='risk-1').map(a=>(
                  <p key={a.id} className="py-1.5 text-slate-600">
                    <span className="font-mono text-slate-500">{a.timestamp}</span> · <span className="font-medium text-slate-900">{a.actorName}</span> · {a.summary}
                  </p>
                ))}
              </div>
            </details>
          </div>
        )}
      </div>
    </section>
  );
}
