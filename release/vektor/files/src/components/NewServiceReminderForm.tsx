import { useState, type FormEvent } from 'react';
import type { Vehicle } from '../types/fleet';
import type { ServiceReminderInput } from '../utils/pmSchedule';
import { observedMeter } from '../utils/pmSchedule';
import { formatHours, formatDistance, todayIso } from '../utils/format';

const inputClass =
  'mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-normal text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20';

export function NewServiceReminderForm({ vehicles, timezone, onSave, onCreated }: {
  vehicles: Vehicle[];
  timezone: string;
  onSave: (plan: ServiceReminderInput) => { ok: boolean; error?: string };
  onCreated: () => void;
}) {
  const [assetId, setAssetId] = useState(vehicles[0]?.id || '');
  const [hours, setHours] = useState('');
  const [km, setKm] = useState('');
  const [months, setMonths] = useState('');
  const [error, setError] = useState('');
  const vehicle = vehicles.find(v => v.id === assetId);
  const currentHours = observedMeter(vehicle, 'horometerHrs');
  const currentKm = observedMeter(vehicle, 'odometerKm');

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const result = onSave({
      vehicleId: assetId,
      serviceTask: String(data.get('task') ?? '').trim(),
      intervalHrs: Number(hours) || undefined, intervalKm: Number(km), intervalMonths: Number(months),
      lastCompletedHrs: Number(hours) > 0 ? Number(data.get('baselineHours')) : undefined,
      lastCompletedKm: Number(km) > 0 ? Number(data.get('baselineKm')) : 0,
      lastCompletedDate: String(data.get('lastDate') || ''),
      soonThresholdHrs: 40, soonThresholdKm: 1000, soonThresholdDays: 14,
    });
    if (result.ok) onCreated();
    else setError(result.error || 'No se pudo guardar el recordatorio.');
  }

  return (
    <form id="create-service-rem-form" onSubmit={submit} onChange={() => setError('')} className="space-y-4 text-xs">
      <label className="block font-medium text-slate-700">
        Activo
        <select required value={assetId} onChange={e => setAssetId(e.target.value)} className={inputClass}>
          {vehicles.map(v => <option key={v.id} value={v.id}>{v.code} · {v.name}</option>)}
        </select>
      </label>
      <label className="block font-medium text-slate-700">
        Tarea de servicio
        <input name="task" required className={inputClass} placeholder="Cambio de aceite y filtros" />
      </label>
      <fieldset className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
        <legend className="px-1 font-semibold text-slate-900">Intervalos de servicio</legend>
        <p className="mb-2.5 text-slate-600">Completa los que apliquen. Vence al alcanzar el primero.</p>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <label className="block font-medium text-slate-700">
            Intervalo (h)
            <input type="number" min="0" step="0.1" value={hours} onChange={e => setHours(e.target.value)} className={`${inputClass} font-mono`}/>
          </label>
          <label className="block font-medium text-slate-700">
            Intervalo (km)
            <input type="number" min="0" step="0.1" value={km} onChange={e => setKm(e.target.value)} className={`${inputClass} font-mono`}/>
          </label>
          <label className="block font-medium text-slate-700">
            Intervalo (meses)
            <input type="number" min="0" step="1" value={months} onChange={e => setMonths(e.target.value)} className={`${inputClass} font-mono`}/>
          </label>
        </div>
      </fieldset>
      <fieldset key={assetId} className="grid gap-3 rounded-lg border border-slate-200 bg-white p-3.5 sm:grid-cols-2">
        <legend className="px-1 font-semibold text-slate-900">Último servicio · {vehicle?.code}</legend>
        {Number(hours) > 0 && (
          <label className="block font-medium text-slate-700">
            Horómetro del último servicio (h)
            <input name="baselineHours" type="number" required min="0" step="0.1" className={`${inputClass} font-mono`} />
            {currentHours !== undefined && <span className="mt-1 block font-mono text-[11px] text-slate-500">Lectura actual · {formatHours(currentHours)}</span>}
          </label>
        )}
        {Number(km) > 0 && (
          <label className="block font-medium text-slate-700">
            Odómetro del último servicio (km)
            <input name="baselineKm" type="number" required min="0" step="0.1" className={`${inputClass} font-mono`} />
            {currentKm !== undefined && <span className="mt-1 block font-mono text-[11px] text-slate-500">Lectura actual · {formatDistance(currentKm)}</span>}
          </label>
        )}
        <label className="block font-medium text-slate-700">
          Fecha del último servicio{Number(months) > 0 ? ' *' : ' (opcional)'}
          <input name="lastDate" type="date" required={Number(months) > 0} max={todayIso(timezone)} className={`${inputClass} font-mono`}/>
        </label>
      </fieldset>
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-red-700">{error}</p>}
    </form>
  );
}
