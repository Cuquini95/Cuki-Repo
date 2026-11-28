import type { FleetState, ServiceReminder } from '../types/fleet';
import { computeServiceReminderStatus } from './format';
import { createPmSchedule, observedMeter } from './pmSchedule';
import { isCalendarDate, todayIso } from './reportDates';

export function deferServiceReminder(state: FleetState, id: string, until: string, reason: string, actorId: string, recordedAt: string) {
  const reminder = state.serviceReminders.find(row => row.id === id);
  const vehicle = state.vehicles.find(row => row.id === reminder?.vehicleId);
  if (!reminder || !vehicle || (vehicle.projectId && vehicle.projectId !== state.settings.activeProjectId)) throw Error('Recordatorio fuera del proyecto.');
  const day = todayIso(state.settings.timezone, new Date(recordedAt));
  if (!isCalendarDate(until) || until <= day) throw Error('Indica una fecha de reactivación posterior a hoy.');
  if (!reason.trim() || !actorId || !state.settings.activeUserName.trim()) throw Error('La prórroga requiere motivo y responsable identificado.');
  const last = reminder.deferrals?.at(-1);
  if (reminder.snoozedUntil === until && last?.reason === reason.trim() && last.actorId === actorId) return state;
  if (reminder.snoozedUntil && reminder.snoozedUntil > day) throw Error('Este preventivo ya tiene una prórroga vigente.');
  const original = computeServiceReminderStatus(reminder, vehicle, day);
  const overdue = (remaining?: number) => remaining != null && Number.isFinite(remaining) && remaining <= 0 ? -remaining || 0 : undefined;
  const entry = {until, recordedAt, actorId, actorName: state.settings.activeUserName, reason: reason.trim(),
    originalStatus: original.status, overdueHrs: overdue(original.remainingHrs),
    overdueKm: overdue(original.remainingKm), overdueDays: overdue(original.remainingDays)};
  return {...state, serviceReminders: state.serviceReminders.map(row => row.id === id
    ? {...row, snoozedUntil: until, deferrals: [...(row.deferrals ?? []), entry]} : row)};
}

export function applyPmProgram(state: FleetState, programId: string, vehicleId: string, day: string, assignment?: ServiceReminder['programAssignment']) {
  const program = state.servicePrograms.find(row => row.id === programId);
  const vehicle = state.vehicles.find(row => row.id === vehicleId);
  if (!program || !vehicle || (vehicle.projectId && vehicle.projectId !== state.settings.activeProjectId)) throw Error('Programa o equipo inválido.');
  if (new Set(program.tasks.map(task => task.id)).size !== program.tasks.length || program.tasks.some(task => !task.id)) throw Error('Revisa las claves de las tareas del programa.');
  const assigned = program.assignedVehicleIds.includes(vehicleId);
  const reminders = [...state.serviceReminders];
  let created = 0;
  let updated = false;
  for (const task of program.tasks) {
    const identity = { serviceProgramId: program.id, serviceProgramTaskId: task.id };
    if (reminders.some(r => r.vehicleId === vehicleId && r.serviceProgramId === program.id && r.serviceProgramTaskId === task.id)) continue;
    // Legacy assignments stored only the task text and intervals. Never adopt a manual reminder on first assignment.
    const matches = assigned ? reminders.filter(r => !r.serviceProgramId && r.vehicleId === vehicleId && r.serviceTask === task.taskName &&
      r.pmLevel === task.pmLevel && r.intervalKm === task.intervalKm && (r.intervalHrs || 0) === task.intervalHrs && r.intervalMonths === task.intervalMonths) : [];
    const similar = (p: typeof program) => p.tasks.filter(t => t.taskName === task.taskName && t.pmLevel === task.pmLevel &&
      t.intervalKm === task.intervalKm && t.intervalHrs === task.intervalHrs && t.intervalMonths === task.intervalMonths);
    const possibleOwners = matches.length ? state.servicePrograms.filter(p => p.assignedVehicleIds.includes(vehicleId)).flatMap(similar) : [];
    if (matches.length > 1 || possibleOwners.length > 1) throw Error('Existen varias tareas históricas para ' + task.taskName + '. Concilia sus folios antes de aplicar el programa.');
    if (matches.length === 1) {
      const i = reminders.indexOf(matches[0]);
      reminders[i] = {...matches[0], ...identity};
      updated = true;
      continue;
    }
    const id = 'sr-program:' + [vehicleId, program.id, task.id].map(encodeURIComponent).join(':');
    const baselineHrs = observedMeter(vehicle, 'horometerHrs');
    const baselineKm = observedMeter(vehicle, 'odometerKm');
    if (task.intervalKm > 0 && baselineKm == null) throw Error('Falta la lectura inicial de kilómetros del equipo.');
    const row: ServiceReminder = createPmSchedule(id, {...identity, programAssignment: assignment, vehicleId, serviceTask: task.taskName,
      pmLevel: task.pmLevel, intervalKm: task.intervalKm, intervalHrs: task.intervalHrs || undefined,
      intervalMonths: task.intervalMonths, lastCompletedDate: day, lastCompletedKm: baselineKm ?? 0,
      lastCompletedHrs: baselineHrs, soonThresholdKm: 800, soonThresholdHrs: 40, soonThresholdDays: 15});
    reminders.unshift(row);
    created++;
  }
  if (assigned && !created && !updated) return {state, created};
  return {created, state: {...state, serviceReminders: reminders, servicePrograms: assigned ? state.servicePrograms :
    state.servicePrograms.map(p => p.id === program.id ? {...p, assignedVehicleIds: [...p.assignedVehicleIds, vehicleId]} : p)}};
}
