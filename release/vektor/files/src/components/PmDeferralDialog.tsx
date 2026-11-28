import {useState} from 'react';
import {Modal} from './Modal';
import {useFleet} from '../store/FleetContext';
import {addCalendarDays, todayIso} from '../utils/reportDates';

export function PmDeferralDialog({id, onClose}: {id: string; onClose: () => void}) {
  const {state, snoozeServiceReminder} = useFleet();
  const [error, setError] = useState('');
  return (
      <Modal open={true} onClose={onClose} title="Posponer preventivo">
        <form className="space-y-3 text-sm" onSubmit={e => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const result = snoozeServiceReminder(id, String(data.get('until') || ''), String(data.get('reason') || ''));
          if (result.ok) onClose(); else setError(result.error || 'Revisa la prórroga.');
        }}>
          <p>{state.serviceReminders.find(r => r.id === id)?.serviceTask} · {state.settings.activeUserName}</p>
          <label className="block">Fecha de reactivación<input name="until" required type="date" className="ml-2 rounded border p-1"
            min={addCalendarDays(todayIso(state.settings.timezone), 1)} defaultValue={addCalendarDays(todayIso(state.settings.timezone), 14)}/></label>
          <label className="block">Motivo<textarea name="reason" required className="block w-full rounded border p-2"/></label>
          {error && <p role="alert">{error}</p>}
          <button className="rounded bg-brand-600 px-3 py-2 text-white">Guardar prórroga</button>
        </form>
      </Modal>

  );
}
