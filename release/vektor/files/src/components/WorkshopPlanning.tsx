import { useState, type FormEvent } from 'react';
import { useFleet } from '../store/FleetContext';
import type { WorkOrder } from '../types/fleet';
import { todayIso } from '../utils/reportDates';
import { failureObservation, technicianCapacity, workshopTechnician, type WorkshopCommand } from '../utils/workshopPlanning';

const field =
  'mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20';
const button =
  'inline-flex min-h-9 items-center justify-center rounded-lg bg-[#215acb] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6] disabled:cursor-not-allowed disabled:bg-slate-300';
const card = 'rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-xs';

export function TechnicianAgenda({ order, onOpen }: { order?: WorkOrder; onOpen: (id: string) => void }) {
  const { state, can, workshopCommand } = useFleet();
  const technicians = state.contacts.filter(workshopTechnician);
  const plan = order?.workshopPlan;
  const [technicianId, setTech] = useState(plan?.technicianId || technicians[0]?.id || '');
  const [date, setDate] = useState(plan?.date || order?.scheduledDate || todayIso(state.settings.timezone));
  const [hours, setHours] = useState(plan?.hours.toString() ?? '');
  const [shiftDraft, setShiftDraft] = useState('');
  const [message, setMessage] = useState('');
  const agenda = technicianCapacity(state, technicianId, date);
  const capacity = shiftDraft || agenda.shift?.hours.toString() || '';
  const editable = order && can('workorder:manage') && !['Cancelada','Completada'].includes(order.status);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!order || !capacity.trim() || !hours.trim()) return;
    const result = workshopCommand(order.id, {kind:'plan', plan:{technicianId,date,hours:Number(hours)},capacity:Number(capacity)});
    setMessage(result.ok ? 'Planificación guardada.' : result.error || 'Revisa las horas.');
    if (result.ok) setShiftDraft('');
  }
  return (
    <details className={card}>
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-900">
        <span>Agenda del técnico</span>
        {plan && (
          <span className="rounded-full bg-[#eef4ff] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#163f92]">
            {plan.date} · {plan.hours} h
          </span>
        )}
      </summary>
      <form onSubmit={submit} className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="block font-medium text-slate-700">
          Técnico
          <select className={field} value={technicianId} onChange={e=>{setTech(e.target.value);setShiftDraft('');setMessage('');}}>
            {technicians.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="block font-medium text-slate-700">
          Fecha de taller
          <input required className={field} type="date" value={date} onChange={e=>{setDate(e.target.value);setShiftDraft('');setMessage('');}} />
        </label>
        {editable && (
          <>
            <label className="block font-medium text-slate-700">
              Duración del turno (h)
              <input className={field} required type="number" min="0" max="24" step="0.01" value={capacity} onChange={e=>setShiftDraft(e.target.value)} />
            </label>
            <label className="block font-medium text-slate-700">
              Horas previstas para esta OT
              <input className={field} required type="number" min="0.01" max="24" step="0.01" value={hours} onChange={e=>setHours(e.target.value)} />
            </label>
            <div className="sm:col-span-2">
              <button type="submit" className={button}>Guardar planificación</button>
            </div>
          </>
        )}
      </form>
      {message && (
        <p className="mt-3 rounded-lg border border-[#b9d2ff] bg-[#eef4ff] px-3 py-2 text-xs text-[#163f92]" role="status">
          {message}
        </p>
      )}
      <div className={`mt-3 rounded-lg border px-3 py-2 font-medium ${agenda.available !== null && agenda.available < 0 ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
        <span className="font-mono tabular-nums">{agenda.booked} h</span> programadas ·{' '}
        {agenda.available === null
          ? 'Turno por definir'
          : agenda.available < 0
            ? 'Exceso de ' + Math.abs(agenda.available) + ' h'
            : agenda.available + ' h disponibles'}
      </div>
      {!!agenda.orders.length && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
          {agenda.orders.map(w=>(
            <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <button type="button" onClick={()=>onOpen(w.id)} className="font-mono font-semibold text-[#1b4fb6] hover:underline">
                  {w.code}
                </button>{' '}
                · <span className="text-slate-800">{w.summary}</span>
              </span>
              <span className="font-mono font-semibold tabular-nums text-slate-700">{w.workshopPlan!.hours} h</span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

export function FailureActionPanel({ order }: { order: WorkOrder }) {
  const { state, can, workshopCommand } = useFleet();
  const editable = can('workorder:manage');
  const [ids, setIds] = useState<string[]>([]);
  const [cause,setCause] = useState('');
  const [action,setAction] = useState('');
  const [owner,setOwner] = useState('');
  const today = todayIso(state.settings.timezone);
  const [date,setDate] = useState(today);
  const [evidence,setEvidence] = useState('');
  const [message,setMessage] = useState('');
  const saved = order.failureAction;
  const obs = failureObservation(state,order,today);
  const issues = state.issues.filter(i=>i.vehicleId === order.vehicleId);
  function save(e: FormEvent, command: WorkshopCommand) {
    e.preventDefault();
    const result = workshopCommand(order.id,command);
    setMessage(result.ok ? 'Registro guardado.' : result.error || 'Revisa los datos.');
    if (result.ok) {setIds([]);setEvidence('');}
  }
  const toggle = (id: string) => setIds(current=>current.includes(id) ? current.filter(i=>i!==id) : [...current,id]);
  return (
    <details className={card}>
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">
        Causa raíz y reincidencia a 30 días
      </summary>
      {!saved && (editable ? (
        <form className="mt-4 space-y-3" onSubmit={e=>save(e,{kind:'assign',assignment:{issueIds:ids,cause,action,ownerId:owner}})}>
          <fieldset className="rounded-lg border border-slate-200 bg-slate-50/50 p-3">
            <legend className="px-1 font-semibold text-slate-800">Fallas repetidas del equipo (mínimo tres)</legend>
            <div className="mt-1 max-h-44 divide-y divide-slate-200/70 overflow-y-auto rounded-md border border-slate-200 bg-white">
              {issues.length ? issues.map(i=>(
                <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-slate-800 hover:bg-slate-50" key={i.id}>
                  <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-[#215acb]" checked={ids.includes(i.id)} onChange={()=>toggle(i.id)} />
                  <span className="font-mono font-semibold text-slate-900">{i.code}</span>
                  <span className="font-mono text-slate-500">{i.reportedAt.slice(0,10)}</span>
                  <span className="truncate">{i.title}</span>
                </label>
              )) : <p className="p-3 text-slate-500">Sin fallas registradas.</p>}
            </div>
          </fieldset>
          <label className="block font-medium text-slate-700">
            Causa documentada
            <input className={field} required value={cause} onChange={e=>setCause(e.target.value)} />
          </label>
          <label className="block font-medium text-slate-700">
            Acción correctiva
            <input className={field} required value={action} onChange={e=>setAction(e.target.value)} />
          </label>
          <label className="block font-medium text-slate-700">
            Responsable
            <select aria-label="Responsable" className={field} required value={owner} onChange={e=>setOwner(e.target.value)}>
              <option value="">Seleccionar</option>
              {state.contacts.filter(c=>c.active).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button type="submit" className={button} disabled={ids.length < 3}>Asignar acción</button>
        </form>
      ) : (
        <p className="mt-3 text-slate-500">Sin acción registrada.</p>
      ))}
      {saved && (
        <div className="mt-4 space-y-3">
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-slate-700">
            <p><span className="font-semibold text-slate-900">Causa</span> · {saved.cause}</p>
            <p><span className="font-semibold text-slate-900">Acción</span> · {saved.action} · {state.contacts.find(c=>c.id===saved.ownerId)?.name || saved.ownerId}</p>
            <p className="text-[11px] text-slate-500">
              <span className="font-mono text-slate-700">{saved.issueIds.map(id=>issues.find(i=>i.id===id)?.code || id).join(', ')}</span> · Asignó {saved.assignedBy} · {saved.assignedAt}
            </p>
          </div>
          {!saved.implemented && editable && (
            <form className="space-y-3 rounded-lg border border-slate-200 p-3.5" onSubmit={e=>save(e,{kind:'implement',date,evidence})}>
              <label className="block font-medium text-slate-700">
                Fecha real de ejecución
                <input required type="date" max={today} className={field} value={date} onChange={e=>setDate(e.target.value)} />
              </label>
              <label className="block font-medium text-slate-700">
                Respaldo de la ejecución
                <input required className={field} value={evidence} onChange={e=>setEvidence(e.target.value)} />
              </label>
              <button type="submit" className={button}>Registrar ejecución</button>
            </form>
          )}
          {obs && saved.implemented && (
            <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3.5 text-slate-700">
              <p>Ejecución · <span className="font-mono">{saved.implemented.date}</span> · {saved.implemented.evidence} · {saved.implemented.by}</p>
              <p className="text-slate-600">Seguimiento hasta el <span className="font-mono">{obs.end}</span> inclusive · {obs.candidates.length} fallas del equipo en la ventana.</p>
              {obs.reviewed && saved.review ? (
                <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-900">
                  Reincidencias verificadas · {saved.review.repeatedIds.length} · {saved.review.repeatedIds.map(id=>issues.find(i=>i.id===id)?.code || id).join(', ')} · {saved.review.by} · {saved.review.at} · {saved.review.evidence}
                </p>
              ) : !obs.mature ? (
                <p className="rounded-md border border-[#b9d2ff] bg-[#eef4ff] px-3 py-2 text-[#163f92]">
                  Ventana de observación abierta.
                </p>
              ) : editable && (
                <form className="space-y-3 pt-1" onSubmit={e=>save(e,{kind:'verify',signature:obs.signature,repeatedIds:ids,evidence})}>
                  <fieldset className="space-y-1.5">
                    <legend className="font-semibold text-slate-800">Marcar las reincidencias confirmadas de la misma causa</legend>
                    {obs.candidates.map(i=>(
                      <label className="flex cursor-pointer items-center gap-2 py-1 text-slate-800" key={i.id}>
                        <input type="checkbox" className="h-4 w-4 rounded border-slate-300 text-[#215acb]" checked={ids.includes(i.id)} onChange={()=>toggle(i.id)} />
                        <span className="font-mono font-semibold">{i.code}</span> · {i.title}
                      </label>
                    ))}
                  </fieldset>
                  <label className="block font-medium text-slate-700">
                    Referencia de la revisión de 30 días
                    <input required className={field} value={evidence} onChange={e=>setEvidence(e.target.value)} />
                  </label>
                  <button type="submit" className={button}>Verificar {ids.length} reincidencia(s)</button>
                </form>
              )}
            </div>
          )}
        </div>
      )}
      {message && (
        <p className="mt-3 rounded-lg border border-[#b9d2ff] bg-[#eef4ff] px-3 py-2 text-xs text-[#163f92]" role="status">
          {message}
        </p>
      )}
    </details>
  );
}
