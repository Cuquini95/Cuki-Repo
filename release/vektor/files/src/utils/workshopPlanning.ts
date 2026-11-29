import type { Contact, FailureAction, FleetState, WorkOrder, WorkshopPlan } from '../types/fleet';
import { addCalendarDays, isCalendarDate, reportDay, todayIso } from './reportDates';
import { uid } from './recordIds';

type Assignment = Pick<FailureAction, 'issueIds' | 'cause' | 'action' | 'ownerId'>;
export type WorkshopCommand =
  | { kind: 'plan'; plan: WorkshopPlan; capacity: number }
  | { kind: 'assign'; assignment: Assignment }
  | { kind: 'implement'; date: string; evidence: string }
  | { kind: 'verify'; repeatedIds: string[]; signature: string; evidence: string };

export function technicianCapacity(state: FleetState, technicianId: string, date: string) {
  const projectId = state.settings.activeProjectId;
  const technician = state.contacts.find(c => c.id === technicianId);
  const shift = technician?.workshopCapacity?.find(c => c.projectId === projectId && c.date === date);
  const assetIds = new Set(state.vehicles.filter(v => !v.projectId || v.projectId === projectId).map(v => v.id));
  const orders = state.workOrders.filter(w => assetIds.has(w.vehicleId) && (!w.projectId || w.projectId === projectId)
    && w.status !== 'Cancelada' && w.workshopPlan?.technicianId === technicianId && w.workshopPlan.date === date);
  const booked = Number(orders.reduce((t,w) => t + w.workshopPlan!.hours, 0).toFixed(2));
  return { orders, booked, shift, available: shift ? Number((shift.hours - booked).toFixed(2)) : null };
}

export function failureObservation(state: FleetState, order: WorkOrder, asOf: string) {
  const action = order.failureAction;
  if (!action?.implemented) return;
  const start = action.implemented.date;
  const end = addCalendarDays(start, 30);
  // The first full observation day follows implementation. The last day must fully elapse.
  const candidates = state.issues.filter(i => {
    const day = reportDay(i.reportedAt, state.settings.timezone);
    return i.vehicleId === order.vehicleId && !action.issueIds.includes(i.id) && day > start && day <= end && day <= asOf;
  }).sort((a,b) => a.id.localeCompare(b.id));
  const signature = JSON.stringify(candidates.map(i => [i.id,i.reportedAt,i.title,i.category,i.description]));
  const reviewed = action.review?.candidateSignature === signature && asOf > end;
  return { start, end, candidates, signature, mature: asOf > end, reviewed };
}

export const workshopTechnician = (c: Contact) => c.active && (c.role === 'Mecánico' || c.role === 'Jefe de Taller');

export function applyWorkshopCommand(state: FleetState, orderId: string, command: WorkshopCommand, now = new Date()): FleetState {
  const projectId = state.settings.activeProjectId;
  const at = now.toISOString();
  const today = todayIso(state.settings.timezone, now);
  const actor = state.settings.activeUserName;
  const order = state.workOrders.find(w => w.id === orderId && (!w.projectId || w.projectId === projectId));
  if (!order || !state.vehicles.some(v => v.id === order.vehicleId && (!v.projectId || v.projectId === projectId)))
    throw new Error('La OT no pertenece al proyecto activo.');
  const action = order.failureAction;
  let contacts = state.contacts;
  let change: Partial<WorkOrder>;
  let label: string;
  if (command.kind === 'plan') {
    const { plan, capacity } = command;
    if (['Cancelada','Completada'].includes(order.status)) throw new Error('La OT está cerrada.');
    if (!isCalendarDate(plan.date) || !Number.isFinite(plan.hours) || plan.hours <= 0 || plan.hours > 24 ||
      !Number.isFinite(capacity) || capacity < 0 || capacity > 24) throw new Error('Revisa la fecha y las horas del trabajo y del turno.');
    if (!contacts.some(c => c.id === plan.technicianId && workshopTechnician(c))) throw new Error('Selecciona un técnico activo.');
    const oldShift = technicianCapacity(state, plan.technicianId, plan.date).shift;
    if (oldShift?.hours !== capacity) {
      contacts = contacts.map(c => c.id !== plan.technicianId ? c : { ...c, workshopCapacity: [
        ...(c.workshopCapacity || []).filter(s => s.projectId !== projectId || s.date !== plan.date),
        { projectId, date: plan.date, hours: capacity, recordedBy: actor, recordedAt: at },
      ] });
    } else if (order.workshopPlan?.date === plan.date && order.workshopPlan.technicianId === plan.technicianId && order.workshopPlan.hours === plan.hours) return state;
    change = { workshopPlan: plan, scheduledDate: plan.date };
    label = 'Planificación · ' + plan.date + ' · ' + plan.technicianId + ' · ' + plan.hours + ' h de ' + capacity + ' h';
  } else if (command.kind === 'assign') {
    if (action) throw new Error('La OT ya tiene una acción asignada.');
    const a = command.assignment;
    const issueIds = [...new Set(a.issueIds)].sort();
    if (issueIds.length < 3 || !issueIds.every(id => state.issues.some(i => i.id === id && i.vehicleId === order.vehicleId &&
      !!reportDay(i.reportedAt, state.settings.timezone) && reportDay(i.reportedAt, state.settings.timezone) <= today)))
      throw new Error('Selecciona al menos tres fallas fechadas del mismo equipo.');
    if (!a.cause.trim() || !a.action.trim() || !contacts.some(c => c.active && c.id === a.ownerId))
      throw new Error('Documenta la causa, la acción y el responsable.');
    change = { failureAction: { issueIds, cause: a.cause.trim(), action: a.action.trim(), ownerId: a.ownerId, assignedBy: actor, assignedAt: at } };
    label = 'Acción de causa raíz asignada';
  } else if (command.kind === 'implement') {
    if (!action || action.implemented) throw new Error('La acción debe estar asignada y pendiente de ejecución.');
    const latestIssue = state.issues.filter(i => action.issueIds.includes(i.id)).map(i => reportDay(i.reportedAt, state.settings.timezone)).sort().at(-1);
    if (!isCalendarDate(command.date) || command.date > today || !latestIssue || command.date < latestIssue || !command.evidence.trim())
      throw new Error('Verifica la fecha de ejecución frente a las fallas y agrega la referencia de evidencia.');
    change = { failureAction: { ...action, implemented: { date: command.date, evidence: command.evidence.trim(), by: actor, recordedAt: at } } };
    label = 'Ejecución documentada · ' + command.date;
  } else {
    const obs = failureObservation(state, order, today);
    if (!action || !obs?.mature || obs.reviewed || obs.signature !== command.signature || !command.evidence.trim() ||
      !command.repeatedIds.every(id => obs.candidates.some(i => i.id === id))) throw new Error('Actualiza las fallas y verifica la ventana completa y su respaldo.');
    change = { failureAction: { ...action, review: { at, by: actor, evidence: command.evidence.trim(),
      repeatedIds: [...new Set(command.repeatedIds)].sort(), candidateSignature: obs.signature } } };
    label = 'Verificación de reincidencia a 30 días · ' + change.failureAction!.review!.repeatedIds.length + ' casos · ' + command.evidence.trim();
  }
  const log = { id: uid('log'), timestamp: at, field: 'Taller', oldValue: '', newValue: label, changedBy: actor, role: state.settings.activeRole };
  return { ...state, contacts, workOrders: state.workOrders.map(w => w.id === order.id ? { ...w, ...change, statusLog: [log, ...w.statusLog] } : w) };
}
