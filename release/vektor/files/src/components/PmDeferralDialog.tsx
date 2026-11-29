import {useState} from 'react';
import {Modal} from './Modal';
import {useFleet} from '../store/FleetContext';
import {addCalendarDays, todayIso} from '../utils/reportDates';

export function PmDeferralDialog({id, onClose}: {id: string; onClose: () => void}) {
  const {state, snoozeServiceReminder} = useFleet();
  const [error, setError] = useState('');
  return (
    <Modal open={true} onClose={onClose} title="Posponer preventivo">
      <form
        className="space-y-4 text-xs"
        onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const result = snoozeServiceReminder(id, String(data.get('until') || ''), String(data.get('reason') || ''));
          if (result.ok) onClose(); else setError(result.error || 'Revisa la prórroga.');
        }}
      >
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-slate-700">
          <span className="font-semibold text-slate-900">{state.serviceReminders.find(r => r.id === id)?.serviceTask}</span> · {state.settings.activeUserName}
        </p>
        <label className="block font-medium text-slate-700">
          Fecha de reactivación
          <input
            name="until"
            required
            type="date"
            className="mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20"
            min={addCalendarDays(todayIso(state.settings.timezone), 1)}
            defaultValue={addCalendarDays(todayIso(state.settings.timezone), 14)}
          />
        </label>
        <label className="block font-medium text-slate-700">
          Motivo
          <textarea
            name="reason"
            required
            rows={3}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20"
          />
        </label>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-red-700">{error}</p>}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="inline-flex min-h-9 items-center rounded-lg bg-[#215acb] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6]"
          >
            Guardar prórroga
          </button>
        </div>
      </form>
    </Modal>
  );
}
