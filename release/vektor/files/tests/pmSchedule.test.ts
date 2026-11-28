import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_FLEET_STATE } from '../src/data/seedData';
import type { Vehicle } from '../src/types/fleet';
import { computeServiceReminderStatus, pmDueLabel, pmIntervalLabel } from '../src/utils/format';
import { createPmSchedule, nextPmDate, type ServiceReminderInput } from '../src/utils/pmSchedule';
import { applyRecordEdit } from '../src/utils/recordEditing';
import { remindersForRoute } from '../src/utils/fleetCohorts';

const plan: ServiceReminderInput = {
  vehicleId: 'dz212', serviceTask: 'Cambio de aceite', intervalHrs: 250,
  intervalKm: 0, intervalMonths: 0, soonThresholdHrs: 40, soonThresholdKm: 1000, soonThresholdDays: 14,
  lastCompletedDate: '', lastCompletedHrs: 1000, lastCompletedKm: 0,
};
const vehicle = { id: 'dz212', horometerHrs: 1100, odometerKm: 0, meterMissing: { odometerKm: true } } as Vehicle;

test('PM por horas usa el último servicio del activo y omite límites inactivos', () => {
  const reminder = createPmSchedule('r', plan);
  assert.equal(reminder.nextDueHrs, 1250);
  assert.equal(reminder.nextDueDate, '');
  assert.equal(reminder.nextDueKm, 0);
  assert.equal(computeServiceReminderStatus(reminder, vehicle).remainingHrs, 150);
  assert.equal(pmDueLabel(reminder).replace(/\D/g, ''), '1250');
  assert.equal(pmIntervalLabel(reminder), '250 h');
});

test('PM por medidor requiere lectura de servicio explícita, acepta cero y exige un intervalo', () => {
  assert.throws(() => createPmSchedule('r', { ...plan, lastCompletedHrs: undefined }), /horómetro/);
  assert.throws(() => createPmSchedule('r', { ...plan, lastCompletedKm: NaN, intervalKm: 25 }), /odómetro/);
  assert.throws(() => createPmSchedule('r', { ...plan, intervalHrs: 0 }), /al menos un intervalo/);
  assert.throws(() => createPmSchedule('r', { ...plan, intervalMonths: 1.5 }), /enteros/);
  assert.equal(createPmSchedule('r', { ...plan, lastCompletedHrs: 0 }).nextDueHrs, 250);
});

test('PM mensual cuenta meses civiles y respeta el último día de febrero', () => {
  assert.equal(nextPmDate('2024-01-31', 1), '2024-02-29');
  assert.equal(nextPmDate('2025-01-31', 1), '2025-02-28');
  assert.equal(nextPmDate('2025-12-05', 1), '2026-01-05');
  assert.throws(() => nextPmDate('', 3), /fecha/);
});

test('PM sin calendario ignora la fecha copiada por versiones anteriores y conserva vencimientos distintos', () => {
  const reminder = { ...createPmSchedule('r', plan), lastCompletedDate: '2020-01-01', nextDueDate: '2020-01-01' };
  assert.equal(computeServiceReminderStatus(reminder, vehicle).status, 'Al día');
  assert.equal(computeServiceReminderStatus({ ...reminder, nextDueDate: '2020-01-02' }, vehicle).status, 'Vencido');
});

test('PM con lecturas faltantes distingue cero medido y conserva los próximos o vencidos comprobados', () => {
  const reminder = createPmSchedule('r', { ...plan, intervalKm: 5000 });
  const state = { ...INITIAL_FLEET_STATE, vehicles: [vehicle], serviceReminders: [reminder] };
  assert.equal(computeServiceReminderStatus(reminder, vehicle).status, 'Sin lectura');
  assert.equal(computeServiceReminderStatus(reminder, vehicle).remainingKm, undefined);
  assert.equal(computeServiceReminderStatus(reminder, { ...vehicle, meterMissing: { odometerKm: false } }).remainingKm, 5000);
  assert.equal(computeServiceReminderStatus(reminder, { ...vehicle, horometerHrs: 1230 }).status, 'Próximo');
  assert.equal(computeServiceReminderStatus(reminder, { ...vehicle, horometerHrs: 1250 }).status, 'Vencido');
  assert.deepEqual(remindersForRoute(state, { section: 'reminders', initialFilter: 'Sin lectura' }).service, [reminder]);
});

test('corregir la base de horas o desactivar meses recalcula sólo el límite editado', () => {
  const reminder = createPmSchedule('r', { ...plan, intervalMonths: 3, lastCompletedDate: '2025-01-31' });
  const state = { ...INITIAL_FLEET_STATE, serviceReminders: [reminder] };
  const corrected = applyRecordEdit(state, 'serviceReminders', 'r', { lastCompletedHrs: { before:1000, after:'980' } }, '').state;
  assert.equal(corrected.serviceReminders[0].nextDueHrs, 1230);
  assert.equal(corrected.serviceReminders[0].nextDueDate, '2025-04-30');
  const hourly = applyRecordEdit(corrected, 'serviceReminders', 'r', { intervalMonths: { before:3, after:'0' } }, '').state;
  assert.equal(hourly.serviceReminders[0].nextDueDate, '');
  assert.equal(hourly.serviceReminders[0].nextDueHrs, 1230);
});
