import type { FleetState, WorkOrder } from '../types/fleet';
import { sameValue } from './independentChanges';

type Source = Pick<WorkOrder, 'vehicleId' | 'linkedIssueIds' | 'linkedReminderIds'>;

export function openOrderForSource(state: FleetState, source: Source): WorkOrder | undefined {
  if (source.linkedIssueIds.length + source.linkedReminderIds.length !== 1) return;
  const [issueId] = source.linkedIssueIds;
  const [reminderId] = source.linkedReminderIds;
  return state.workOrders.find(order => order.vehicleId === source.vehicleId &&
    order.status !== 'Completada' && order.status !== 'Cancelada' &&
    (issueId ? order.linkedIssueIds?.includes(issueId) : order.linkedReminderIds?.includes(reminderId)));
}

export function linkNewWorkOrder(state: FleetState, order: WorkOrder): FleetState {
  return {
    ...state,
    workOrders: [order, ...state.workOrders],
    issues: state.issues.map(issue => order.linkedIssueIds.includes(issue.id)
      ? { ...issue, status: 'En atención', workOrderId: order.id } : issue),
    serviceReminders: state.serviceReminders.map(reminder => order.linkedReminderIds.includes(reminder.id)
      ? { ...reminder, linkedWorkOrderId: order.id } : reminder),
    vehicles: state.vehicles.map(vehicle => vehicle.id === order.vehicleId &&
      (vehicle.status === 'Activo' || vehicle.status === 'Fuera de servicio')
      ? { ...vehicle, status: 'En taller' } : vehicle),
  };
}

// Accept the other session's receipt only for the same conversion, never for a similar manual order.
export function confirmedLinkedConversion(base: FleetState, local: FleetState, remote: FleetState): FleetState | undefined {
  if (local.workOrders.length !== base.workOrders.length + 1 ||
      base.settings.activeProjectId !== remote.settings.activeProjectId) return;
  const requested = local.workOrders[0];
  const saved = openOrderForSource(remote, requested);
  if (!saved || openOrderForSource(base, requested) || requested.statusLog.length !== 1 ||
      requested.statusLog[0].field !== 'estado' || requested.statusLog[0].oldValue !== 'Nueva' ||
      saved.statusLog?.length !== 1 || saved.statusLog[0].field !== 'estado' ||
      saved.statusLog[0].oldValue !== 'Nueva') return;
  if (!sameValue(requested, { ...saved, id: requested.id, code: requested.code, statusLog: requested.statusLog })) return;
  const [issueId] = requested.linkedIssueIds;
  const [reminderId] = requested.linkedReminderIds;
  const linked = issueId
    ? remote.issues.some(issue => issue.id === issueId && issue.vehicleId === requested.vehicleId && issue.workOrderId === saved.id)
    : remote.serviceReminders.some(rem => rem.id === reminderId && rem.vehicleId === requested.vehicleId && rem.linkedWorkOrderId === saved.id);
  if (!linked || !sameValue(local, linkNewWorkOrder(base, requested))) return;
  return remote;
}
