import { useState } from 'react';
import type { TmfDay } from '../utils/dailyValuation';
import type { TmfEvidenceDocument, TmfSlot } from '../types/fleet';
import type { ActionResult } from '../store/operationalActions';
import { TmfExceptionForm } from './TmfExceptionForm';
import { tmfSlotKey } from '../utils/tmfDailyRoster';

export interface CoverageActions {
  onSaveRoster: (day: string, expected: string | undefined, slots: TmfSlot[], evidence: string) => ActionResult;
  onExcept: (day: string, rosterId: string, slot: TmfSlot, reason: string, evidence: string, document: TmfEvidenceDocument) => ActionResult;
}

export function TmfRosterCoverage({day,report,canApprove,onSaveRoster,onExcept}: CoverageActions & {
  day: string; report: TmfDay; canApprove: boolean;
}) {
  const [error,setError] = useState('');
  const [editing,setEditing] = useState(false);
  const [selected,setSelected] = useState<TmfSlot[]>(report.rosterReady ? report.schedule!.slots : []);
  const [source,setSource] = useState(report.schedule?.evidence || '');
  const [exceptionSlot,setExceptionSlot] = useState<string>();
  const selectedKeys = new Set(selected.map(tmfSlotKey));

  return <section className="space-y-2 rounded border border-slate-200 p-3 text-sm">
    <h3 className="font-semibold">Programación del día</h3>
    {!report.rosterReady && <p className="text-amber-800">Programación pendiente de conciliación. Registra el programa aprobado para esta fecha.</p>}
    {report.rosterReady && <p>{report.slots.length} turnos de equipo · {report.schedule!.evidence} · {report.schedule!.approvedBy} · {new Date(report.schedule!.approvedAt).toLocaleString('es-PA',{timeZone:'America/Panama'})}</p>}
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {canApprove && <button type="button" className="font-semibold text-brand-800 underline" onClick={() => setEditing(!editing)}>
      {editing ? 'Ocultar programación' : report.rosterReady ? 'Revisar programación' : 'Registrar programación'}</button>}
    {editing && <form className="space-y-2" onSubmit={e => {
      e.preventDefault();
      const result=onSaveRoster(day,report.schedule?.id,selected,source);
      setError(result.error || '');
      if(result.ok) setEditing(false);
    }}>
      <label className="block">Folio del programa aprobado <input required value={source} onChange={e => setSource(e.target.value)} className="rounded border px-2 py-1"/></label>
      {report.options.map(v => <fieldset key={v.id} className="flex flex-wrap gap-2 border-b py-1">
        <legend className="font-medium">{v.code}</legend>
        {report.shifts.map((s,shift) => {
          const slot = {vehicleId:v.id,shift};
          const key = tmfSlotKey(slot);
          return <label key={key}><input type="checkbox" aria-label={v.code+' '+s.label} checked={selectedKeys.has(key)}
            onChange={e => setSelected(e.target.checked ? [...selected,slot] : selected.filter(item => tmfSlotKey(item) !== key))}/> {s.label}</label>;
        })}
      </fieldset>)}
      <button className="rounded border px-3 py-1" disabled={!selected.length || !source.trim()}>Guardar programación aprobada</button>
    </form>}
    {report.missing.length > 0 && <div><h4 className="font-semibold">Equipos y turnos faltantes ({report.missing.length})</h4>
      <ul>{report.missing.map(slot => <li key={tmfSlotKey(slot)} className="py-1">
        <span>{slot.code} · {slot.label}</span>
        {canApprove && slot.canExcept && <button type="button" className="ml-3 text-brand-800 underline"
          aria-label={'Justificar '+slot.code+' '+slot.label} onClick={() => { setError(''); setExceptionSlot(tmfSlotKey(slot)); }}>Justificar</button>}
        {canApprove && exceptionSlot === tmfSlotKey(slot) && <TmfExceptionForm key={exceptionSlot} vehicleId={slot.vehicleId}
          authorize={(reason,source,document) => {
            const result=onExcept(day,report.schedule!.id,slot,reason,source,document);
            if (result.ok) setExceptionSlot(undefined);
            return result;
          }}/>}
      </li>)}</ul></div>}
    {report.slots.filter(s => s.exception).map(s => <p key={tmfSlotKey(s)}>Excepción · {s.code} · {s.label} · {s.exception!.reason} · {s.exception!.evidence} · {s.exception!.document.name} · {s.exception!.approvedBy} · {new Date(s.exception!.approvedAt).toLocaleString('es-PA',{timeZone:'America/Panama'})}</p>)}
  </section>;
}
