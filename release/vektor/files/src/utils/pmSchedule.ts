import type { ServiceReminder, Vehicle } from '../types/fleet';
import { isCalendarDate } from './reportDates';

export type ServiceReminderInput = Omit<ServiceReminder, 'id' | 'nextDueDate' | 'nextDueKm' | 'nextDueHrs'>;
type Intervals = Pick<ServiceReminder, 'intervalHrs' | 'intervalKm' | 'intervalMonths'>;

export function validatePmIntervals(plan: Intervals) {
  const intervals = [plan.intervalHrs ?? 0, plan.intervalKm, plan.intervalMonths];
  if (intervals.some(n => !Number.isFinite(n) || n < 0) || !Number.isInteger(plan.intervalMonths))
    throw Error('Revisa los intervalos. Los meses deben ser enteros.');
  if (!intervals.some(n => n > 0)) throw Error('Indica al menos un intervalo de horas, kilómetros o meses.');
}

export function nextPmMeter(baseline: number | undefined, interval: number | undefined, label: string) {
  if (!interval) return undefined;
  if (baseline == null || !Number.isFinite(baseline) || baseline < 0)
    throw Error('Indica el ' + label + ' del último servicio.');
  return Math.round((baseline + interval) * 1000) / 1000;
}

export function nextPmDate(date: string, months: number) {
  if (!months) return '';
  if (!isCalendarDate(date)) throw Error('Indica la fecha del último servicio.');
  // A service on January 31 falls on the last day of February.
  const due = new Date(date + 'T12:00:00Z');
  const day = due.getUTCDate();
  due.setUTCDate(1);
  due.setUTCMonth(due.getUTCMonth() + months + 1, 0);
  due.setUTCDate(Math.min(day, due.getUTCDate()));
  return due.toISOString().slice(0, 10);
}

export function createPmSchedule(id: string, plan: ServiceReminderInput): ServiceReminder {
  validatePmIntervals(plan);
  return {
    ...plan, id,
    nextDueHrs: nextPmMeter(plan.lastCompletedHrs, plan.intervalHrs, 'horómetro'),
    nextDueKm: nextPmMeter(plan.lastCompletedKm, plan.intervalKm, 'odómetro') ?? 0,
    nextDueDate: nextPmDate(plan.lastCompletedDate, plan.intervalMonths),
  };
}

export function serviceDueDate(rem: ServiceReminder) {
  // Older zero-month schedules copied lastCompletedDate into nextDueDate.
  return rem.intervalMonths === 0 && rem.nextDueDate === rem.lastCompletedDate ? '' : rem.nextDueDate;
}

export function observedMeter(vehicle: Vehicle | undefined, key: 'horometerHrs' | 'odometerKm') {
  const value = vehicle?.[key];
  if (value == null || !Number.isFinite(value) || value < 0 || vehicle?.meterMissing?.[key]) return undefined;
  return value > 0 || vehicle?.meterMissing?.[key] === false ? value : undefined;
}
