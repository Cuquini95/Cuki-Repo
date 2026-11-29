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

  return (
    <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Programación del día</h3>
        {canApprove && (
          <button
            type="button"
            className="inline-flex min-h-8 items-center rounded-lg border border-[#b9d2ff] bg-[#eef4ff] px-3 py-1 text-xs font-semibold text-[#163f92] transition-colors hover:bg-[#dce8ff]"
            onClick={() => setEditing(!editing)}
          >
            {editing ? 'Ocultar programación' : report.rosterReady ? 'Revisar programación' : 'Registrar programación'}
          </button>
        )}
      </div>

      {!report.rosterReady && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900">
          Programación pendiente de conciliación. Registra el programa aprobado para esta fecha.
        </p>
      )}
      {report.rosterReady && (
        <p className="text-slate-600">
          <span className="font-mono font-semibold text-slate-900">{report.slots.length} turnos de equipo</span> · {report.schedule!.evidence} · {report.schedule!.approvedBy} ·{' '}
          <span className="font-mono">{new Date(report.schedule!.approvedAt).toLocaleString('es-PA',{timeZone:'America/Panama'})}</span>
        </p>
      )}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-red-700">{error}</p>}

      {editing && (
        <form
          className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-4"
          onSubmit={e => {
            e.preventDefault();
            const result=onSaveRoster(day,report.schedule?.id,selected,source);
            setError(result.error || '');
            if(result.ok) setEditing(false);
          }}
        >
          <label className="block font-medium text-slate-700">
            Folio del programa aprobado
            <input
              required
              value={source}
              onChange={e => setSource(e.target.value)}
              className="mt-1 block h-9 w-full max-w-md rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none"
            />
          </label>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {report.options.map(v => (
              <fieldset key={v.id} className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
                <legend className="float-left mr-3 font-mono font-semibold text-slate-900">{v.code}</legend>
                {report.shifts.map((s,shift) => {
                  const slot = {vehicleId:v.id,shift};
                  const key = tmfSlotKey(slot);
                  return (
                    <label key={key} className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-slate-300 text-[#215acb]"
                        aria-label={v.code+' '+s.label}
                        checked={selectedKeys.has(key)}
                        onChange={e => setSelected(e.target.checked ? [...selected,slot] : selected.filter(item => tmfSlotKey(item) !== key))}
                      />
                      {s.label}
                    </label>
                  );
                })}
              </fieldset>
            ))}
          </div>
          <button
            type="submit"
            className="inline-flex min-h-9 items-center rounded-lg bg-[#215acb] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6] disabled:cursor-not-allowed disabled:bg-slate-300"
            disabled={!selected.length || !source.trim()}
          >
            Guardar programación aprobada
          </button>
        </form>
      )}

      {report.missing.length > 0 && (
        <div className="space-y-2 pt-1">
          <h4 className="font-semibold text-slate-900">Equipos y turnos faltantes ({report.missing.length})</h4>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {report.missing.map(slot => (
              <li key={tmfSlotKey(slot)} className="px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-slate-800">
                    <span className="font-mono font-semibold text-slate-900">{slot.code}</span> · {slot.label}
                  </span>
                  {canApprove && slot.canExcept && (
                    <button
                      type="button"
                      className="font-semibold text-[#1b4fb6] hover:underline"
                      aria-label={'Justificar '+slot.code+' '+slot.label}
                      onClick={() => { setError(''); setExceptionSlot(tmfSlotKey(slot)); }}
                    >
                      Justificar
                    </button>
                  )}
                </div>
                {canApprove && exceptionSlot === tmfSlotKey(slot) && (
                  <TmfExceptionForm
                    key={exceptionSlot}
                    vehicleId={slot.vehicleId}
                    authorize={(reason,source,document) => {
                      const result=onExcept(day,report.schedule!.id,slot,reason,source,document);
                      if (result.ok) setExceptionSlot(undefined);
                      return result;
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.slots.filter(s => s.exception).length > 0 && (
        <div className="space-y-1.5 pt-1">
          {report.slots.filter(s => s.exception).map(s => (
            <p key={tmfSlotKey(s)} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700">
              <span className="font-semibold text-slate-900">Excepción</span> · <span className="font-mono font-semibold">{s.code}</span> · {s.label} · {s.exception!.reason} · {s.exception!.evidence} · {s.exception!.document.name} · {s.exception!.approvedBy} · {new Date(s.exception!.approvedAt).toLocaleString('es-PA',{timeZone:'America/Panama'})}
            </p>
          ))}
        </div>
      )}
    </section>
  );
}
