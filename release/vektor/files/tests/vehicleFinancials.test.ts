import test from 'node:test';
import assert from 'node:assert/strict';
import { formatVehicleAmount, vehicleLifecycle, vehicleMoneyColumns, vehicleMoneyInput } from '../src/utils/vehicleFinancials';

test('blank acquisitions and residuals are unknown; explicit zero and fractions are retained', () => {
  assert.deepEqual(vehicleMoneyInput({}, 'USD'), { ok: true, values: {} });
  assert.deepEqual(vehicleMoneyInput({ purchaseCost: ' ', estimatedResaleValue: '' }, 'USD'), { ok: true, values: {} });
  assert.deepEqual(vehicleMoneyInput({ purchaseCost: '0', estimatedResaleValue: '0.00' }, 'MXN'),
    { ok: true, values: { purchaseCost: 0, estimatedResaleValue: 0 } });
  assert.deepEqual(vehicleMoneyInput({ purchaseCost: 'US$ 1,234.56', estimatedResaleValue: '234,10' }, 'USD'),
    { ok: true, values: { purchaseCost: 1234.56, estimatedResaleValue: 234.1 } });
  assert.deepEqual(vehicleMoneyInput({ purchaseCost: '1.234,56 MXN' }, 'MXN'),
    { ok: true, values: { purchaseCost: 1234.56 } });
});

test('invalid and mismatched money blocks the entire import row including otherwise valid amounts', () => {
  for (const raw of ['-1', 'abc', '10px', 'abc12', '10.01.2', '1,2,3', 'NaN', 'Infinity', '1e2', '$', 'USD', '99.999', '999999999999999999', 'MXN 50']) {
    assert.equal(vehicleMoneyInput({ purchaseCost: '100', estimatedResaleValue: raw }, 'USD').ok, false, raw);
  }
  assert.equal(vehicleMoneyInput({ purchaseCost: '100' }, 'USD', { purchaseCost: 'adquisicion mxn' }).ok, false);
});

test('recognized import headings keep acquisition, resale and other costs distinct', () => {
  assert.deepEqual(vehicleMoneyColumns(['codigo', 'valor residual estimado', 'costo operativo', 'costo de adquisicion usd']),
    { purchaseCost: 3, estimatedResaleValue: 1 });
  assert.deepEqual(vehicleMoneyColumns(['codigo', 'costo de mantenimiento', 'valor residual']),
    { purchaseCost: -1, estimatedResaleValue: 2 });
  assert.deepEqual(vehicleMoneyColumns(['codigo']), { purchaseCost: -1, estimatedResaleValue: -1 });
});

test('merging a partial import leaves previously recorded amounts untouched and supports zero overrides', () => {
  const prev = { purchaseCost: 120000, estimatedResaleValue: 35000 };
  const blank = vehicleMoneyInput({ purchaseCost: '' }, 'USD');
  assert.ok(blank.ok);
  assert.deepEqual({ ...prev, ...blank.values }, prev);
  const update = vehicleMoneyInput({ estimatedResaleValue: '0' }, 'USD');
  assert.ok(update.ok);
  assert.deepEqual({ ...prev, ...update.values }, { purchaseCost: 120000, estimatedResaleValue: 0 });
});

const vehicle = { year: 2025, horometerHrs: 100, purchaseCost: 1000 };
const record = { category: 'maintenanceCost' as const, day: '2025-10-10', amount: 190, label: 'Taller', sourceKey: 'service:1' };
const report = { entries: [record], maintenanceCost: 190, recordedCount: 1, totalOperatingCost: 190, undatedRecords: 0 };
const empty = { entries: [], maintenanceCost: 0, recordedCount: 0, totalOperatingCost: 0, undatedRecords: 0 };

test('lifecycle with missing or zero acquisition cost withholds ratio, residual model and recommendation', () => {
  for (const purchaseCost of [undefined, 0, -5, NaN]) {
    const result = vehicleLifecycle({ ...vehicle, purchaseCost, horometerHrs: 12000 }, report, 2026, 5, 20);
    assert.equal(result.maintRatioPct, undefined);
    assert.equal(result.estimatedResidual, undefined);
    assert.equal(result.recommendation, 'Datos insuficientes');
    assert.equal(result.operatingCost, 190);
  }
  assert.equal(formatVehicleAmount(undefined, 'USD'), 'Sin dato');
  assert.equal(formatVehicleAmount(null, 'USD'), 'Sin dato');
  assert.match(formatVehicleAmount(0, 'MXN'), /0[.,]00/);
});

test('no spending evidence, fuel alone, or records missing dates or amounts cannot support a maintenance recommendation', () => {
  const noSpend = vehicleLifecycle(vehicle, empty, 2026, 5, 20);
  assert.equal(noSpend.operatingCost, undefined);
  assert.equal(noSpend.recommendation, 'Datos insuficientes');
  const fuel = { ...report, entries: [{ ...record, category: 'fuelCost' as const }], maintenanceCost: 0 };
  assert.equal(vehicleLifecycle(vehicle, fuel, 2026, 5, 20).maintRatioPct, undefined);
  assert.equal(vehicleLifecycle(vehicle, { ...report, undatedRecords: 1 }, 2026, 5, 20).recommendation, 'Datos insuficientes');
  const explicitZero = { ...report, entries: [{ ...record, amount: 0 }], totalOperatingCost: 0, maintenanceCost: 0 };
  const result = vehicleLifecycle(vehicle, explicitZero, 2026, 5, 20);
  assert.equal(result.maintRatioPct, 0);
  assert.equal(result.operatingCost, 0);
  assert.equal(result.recommendation, 'Mantener');
});

test('known purchase costs model residuals using a recorded life-end value (including zero) or the chosen scenario', () => {
  assert.equal(vehicleLifecycle(vehicle, report, 2026, 5, 20).estimatedResidual, 840);
  assert.equal(vehicleLifecycle({ ...vehicle, estimatedResaleValue: 0 }, report, 2026, 5, 20).estimatedResidual, 800);
  const current = vehicleLifecycle({ ...vehicle, estimatedResaleValue: 100 }, report, 2026, 5, 20);
  assert.equal(current.estimatedResidual, 820);
  assert.equal(current.maintRatioPct, 19);
  assert.equal(current.recommendation, 'Evaluar renovación');
  const end = vehicleLifecycle({ ...vehicle, estimatedResaleValue: 100 }, report, 2035, 5, 20);
  assert.equal(end.estimatedResidual, 100);
  assert.equal(end.recommendation, 'Reemplazar pronto');
});
