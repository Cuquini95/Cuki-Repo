import type { FleetState, TmfDailyRoster, TmfEvidenceDocument, TmfSlot, TmfSlotException } from '../types/fleet';
import { VALORIZACION_TMF_EQUIPMENT } from '../data/valorizacionConfig';
import { tmfShiftIndex } from './tmfShiftEstimate';
import { linkedTmfShiftReadings } from './tmfShiftMeters';
import { isCalendarDate } from './reportDates';
import { SHIFT_PRESETS } from './format';

export const tmfSlotKey = ({vehicleId, shift}: TmfSlot) => JSON.stringify([vehicleId, shift]);
export const shiftLabel = (shift: number) => SHIFT_PRESETS[shift].shortLabel.replace('Turno ', '');

export function tmfRosterOptions(state: FleetState) {
  const project = state.settings.activeProjectId;
  const contracts = state.valuationEquipment?.length ? state.valuationEquipment : VALORIZACION_TMF_EQUIPMENT;
  const ids = new Set(contracts.map(c => c.vehicleId));
  ids.add('veh-dz212');
  return state.vehicles.filter(v => (!v.projectId || v.projectId === project) && ids.has(v.id))
    .map(({id, code}) => ({id, code})).sort((a,b) => a.code.localeCompare(b.code));
}

function validSlots(slots: TmfSlot[], ids: Set<string>) {
  return Array.isArray(slots) && slots.length > 0 && slots.every(s => s && ids.has(s.vehicleId) &&
    Number.isInteger(s.shift) && s.shift >= 0 && s.shift < SHIFT_PRESETS.length) &&
    new Set(slots.map(tmfSlotKey)).size === slots.length;
}

export function approvedTmfRoster(state: FleetState, day: string) {
  const roster = state.tmfDailyRosters?.find(r => r.projectId === state.settings.activeProjectId && r.date === day);
  if (!roster) return {roster, valid:false};
  const ids = new Set(tmfRosterOptions(state).map(v => v.id));
  return {roster, valid: !!(roster.id && roster.approvedBy?.trim() && Number.isFinite(Date.parse(roster.approvedAt)) &&
    roster.evidence?.trim() && validSlots(roster.slots, ids))};
}

function authorize(state: FleetState, day: string, at: string) {
  if (state.settings.activeProjectId !== 'tmf-panama' || !['gerencia','coordinador','supervisor'].includes(state.settings.activeRole) ||
    !state.settings.activeUserName?.trim()) throw Error('Se requiere autorización de supervisión TMF.');
  if (!isCalendarDate(day) || !Number.isFinite(Date.parse(at))) throw Error('Fecha de aprobación inválida.');
}

export function saveTmfRoster(state: FleetState, day: string, expectedId: string | undefined, slots: TmfSlot[], source: string, at: string): FleetState {
  authorize(state, day, at);
  const evidence = source.trim();
  const {roster, valid} = approvedTmfRoster(state, day);
  if (!evidence || !validSlots(slots, new Set(tmfRosterOptions(state).map(v => v.id)))) {
    throw Error('Selecciona los equipos y turnos y escribe el folio de la programación aprobada.');
  }
  const ordered = [...slots].sort((a,b) => a.vehicleId.localeCompare(b.vehicleId) || a.shift - b.shift);
  if (valid && roster?.evidence === evidence && JSON.stringify(roster.slots.map(tmfSlotKey)) === JSON.stringify(ordered.map(tmfSlotKey))) return state;
  if (roster?.id !== expectedId) throw Error('La programación cambió. Revisa la versión vigente.');
  const revision: TmfDailyRoster = {id:crypto.randomUUID(), projectId:state.settings.activeProjectId, date:day,
    slots:ordered, evidence, approvedBy:state.settings.activeUserName, approvedAt:at};
  return {...state, tmfDailyRosters:[revision, ...(state.tmfDailyRosters || [])]};
}

export function validSlotException(exception: TmfSlotException) {
  return !!(exception.document?.id && exception.document.projectId === exception.projectId &&
    exception.document.vehicleId === exception.vehicleId && exception.document.name?.trim() &&
    /^[a-f0-9]{64}$/.test(exception.document.sha256) && exception.approvedBy?.trim() && exception.reason?.trim() && exception.evidence?.trim() &&
    Number.isFinite(Date.parse(exception.approvedAt)));
}

export function saveTmfException(state: FleetState, day: string, rosterId: string, slot: TmfSlot, reason: string, source: string, document: TmfEvidenceDocument, at: string): FleetState {
  authorize(state, day, at);
  const {roster,valid} = approvedTmfRoster(state, day);
  if (!valid || roster?.id !== rosterId || !roster.slots.some(s => tmfSlotKey(s) === tmfSlotKey(slot))) {
    throw Error('La programación cambió. Revisa el equipo y turno.');
  }
  const entry: TmfSlotException = {vehicleId:slot.vehicleId, shift:slot.shift, projectId:roster.projectId, date:day, rosterId,
    document, reason:reason.trim(), evidence:source.trim(), approvedBy:state.settings.activeUserName, approvedAt:at};
  if (!validSlotException(entry)) throw Error('Completa el motivo, el folio y el documento de respaldo del equipo.');
  const existing = state.tmfSlotExceptions?.find(e => e.projectId === entry.projectId && e.date === day &&
    e.rosterId === rosterId && tmfSlotKey(e) === tmfSlotKey(slot));
  if (existing) {
    if (existing.reason === entry.reason && existing.evidence === entry.evidence && existing.document?.id === document.id && existing.document.sha256 === document.sha256) return state;
    throw Error('Ya existe una excepción para este turno.');
  }
  const outstanding = state.shiftDispatches.some(p => p.date === day && (!p.projectId || p.projectId === roster.projectId) &&
    p.vehicleId === slot.vehicleId && tmfShiftIndex(p.shift) === slot.shift && !linkedTmfShiftReadings(state,p).some(r => r.voided));
  if (outstanding) throw Error('El turno ya tiene un parte. Revisa sus lecturas y su estado.');
  return {...state, tmfSlotExceptions:[entry,...(state.tmfSlotExceptions || [])]};
}
