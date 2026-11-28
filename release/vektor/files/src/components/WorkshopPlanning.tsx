import { useState, type FormEvent } from 'react';
import { useFleet } from '../store/FleetContext';
import type { WorkOrder } from '../types/fleet';
import { todayIso } from '../utils/reportDates';
import { failureObservation, technicianCapacity, workshopTechnician, type WorkshopCommand } from '../utils/workshopPlanning';

const field = 'mt-1 block w-full rounded border border-slate-300 bg-white p-2';
const button = 'mt-2 rounded bg-brand-600 px-3 py-2 text-white disabled:bg-slate-300';
const card = 'rounded-lg border border-slate-200 bg-white p-4 text-sm';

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
  return <details className={card}>
    <summary className="cursor-pointer font-semibold">Agenda del técnico{plan ? ' · ' + plan.date + ' · ' + plan.hours + ' h' : ''}</summary>
    <form onSubmit={submit} className="mt-3 grid gap-3 sm:grid-cols-2">
      <label>Técnico<select className={field} value={technicianId} onChange={e=>{setTech(e.target.value);setShiftDraft('');setMessage('');}}>
        {technicians.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label>Fecha de taller<input required className={field} type="date" value={date} onChange={e=>{setDate(e.target.value);setShiftDraft('');setMessage('');}} /></label>
      {editable && <>
        <label>Duración del turno (h)<input className={field} required type="number" min="0" max="24" step="0.01" value={capacity} onChange={e=>setShiftDraft(e.target.value)} /></label>
        <label>Horas previstas para esta OT<input className={field} required type="number" min="0.01" max="24" step="0.01" value={hours} onChange={e=>setHours(e.target.value)} /></label>
        <button className={button}>Guardar planificación</button>
      </>}
    </form>
    <p className="mt-3" role="status">{message}</p>
    <p className={agenda.available !== null && agenda.available < 0 ? 'font-semibold text-amber-800' : ''}>
      {agenda.booked} h programadas · {agenda.available === null ? 'Turno por definir' :
        agenda.available < 0 ? 'Exceso de ' + Math.abs(agenda.available) + ' h' : agenda.available + ' h disponibles'}
    </p>
    {!!agenda.orders.length && <ul className="mt-2">{agenda.orders.map(w=><li key={w.id}><button type="button" onClick={()=>onOpen(w.id)} className="text-brand-700 underline">
      {w.code}</button> · {w.summary} · {w.workshopPlan!.hours} h</li>)}</ul>}
  </details>;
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
  return <details className={card}>
    <summary className="cursor-pointer font-semibold">Causa raíz y reincidencia a 30 días</summary>
    {!saved && (editable ? <form className="mt-3 space-y-3" onSubmit={e=>save(e,{kind:'assign',assignment:{issueIds:ids,cause,action,ownerId:owner}})}>
      <fieldset><legend className="font-medium">Fallas repetidas del equipo (mínimo tres)</legend>
        <div className="max-h-44 overflow-y-auto">{issues.length ? issues.map(i=><label className="block py-1" key={i.id}>
          <input type="checkbox" checked={ids.includes(i.id)} onChange={()=>toggle(i.id)} /> {i.code} · {i.reportedAt.slice(0,10)} · {i.title}
        </label>) : <p>Sin fallas registradas.</p>}</div></fieldset>
      <label className="block">Causa documentada<input className={field} required value={cause} onChange={e=>setCause(e.target.value)} /></label>
      <label className="block">Acción correctiva<input className={field} required value={action} onChange={e=>setAction(e.target.value)} /></label>
      <label className="block">Responsable<select aria-label="Responsable" className={field} required value={owner} onChange={e=>setOwner(e.target.value)}>
        <option value="">Seleccionar</option>{state.contacts.filter(c=>c.active).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <button className={button} disabled={ids.length < 3}>Asignar acción</button>
    </form> : <p>Sin acción registrada.</p>)}
    {saved && <div className="mt-3 space-y-2">
      <p><b>Causa</b> · {saved.cause}</p>
      <p><b>Acción</b> · {saved.action} · {state.contacts.find(c=>c.id===saved.ownerId)?.name || saved.ownerId}</p>
      <p>{saved.issueIds.map(id=>issues.find(i=>i.id===id)?.code || id).join(', ')} · Asignó {saved.assignedBy} · {saved.assignedAt}</p>
      {!saved.implemented && editable && <form className="space-y-2" onSubmit={e=>save(e,{kind:'implement',date,evidence})}>
        <label className="block">Fecha real de ejecución<input required type="date" max={today} className={field} value={date} onChange={e=>setDate(e.target.value)} /></label>
        <label className="block">Respaldo de la ejecución<input required className={field} value={evidence} onChange={e=>setEvidence(e.target.value)} /></label>
        <button className={button}>Registrar ejecución</button></form>}
      {obs && saved.implemented && <>
        <p>Ejecución · {saved.implemented.date} · {saved.implemented.evidence} · {saved.implemented.by}</p>
        <p>Seguimiento hasta el {obs.end} inclusive · {obs.candidates.length} fallas del equipo en la ventana.</p>
        {obs.reviewed && saved.review ? <p>Reincidencias verificadas · {saved.review.repeatedIds.length} · {saved.review.repeatedIds.map(id=>issues.find(i=>i.id===id)?.code || id).join(', ')} · {saved.review.by} · {saved.review.at} · {saved.review.evidence}</p> :
          !obs.mature ? <p>Ventana de observación abierta.</p> : editable && <form onSubmit={e=>save(e,{kind:'verify',signature:obs.signature,repeatedIds:ids,evidence})}>
            <fieldset><legend>Marcar las reincidencias confirmadas de la misma causa</legend>
              {obs.candidates.map(i=><label className="block" key={i.id}><input type="checkbox" checked={ids.includes(i.id)} onChange={()=>toggle(i.id)} /> {i.code} · {i.title}</label>)}</fieldset>
            <label className="block">Referencia de la revisión de 30 días<input required className={field} value={evidence} onChange={e=>setEvidence(e.target.value)} /></label>
            <button className={button}>Verificar {ids.length} reincidencia(s)</button></form>}
      </>}
    </div>}
    <p className="mt-2" role="status">{message}</p>
  </details>;
}
