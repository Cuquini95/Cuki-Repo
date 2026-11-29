import type { TmfDailyRoster } from '../src/types/fleet';
import { SHIFT_PRESETS } from '../src/utils/format';

export function scheduledDay(date: string, ...vehicleIds: string[]): TmfDailyRoster {
  return {id:'roster-'+date, date, projectId:'tmf-panama', evidence:'PROG-QA', approvedBy:'Supervisión QA',
    approvedAt:date+'T07:00:00Z', slots:vehicleIds.flatMap(vehicleId => SHIFT_PRESETS.map((_,shift) => ({vehicleId,shift})))};
}
