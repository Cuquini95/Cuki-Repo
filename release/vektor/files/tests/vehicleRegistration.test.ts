import assert from 'node:assert/strict';
import test from 'node:test';
import { vehicleRegistration } from '../src/utils/vehicleRegistration';

test('un equipo sin placa ni serie conserva ambos campos vacíos', () => {
  assert.deepEqual(vehicleRegistration({ licensePlate: ' ', vin: '' }), { licensePlate: '', vin: '' });
});

test('una importación parcial conserva los identificadores existentes y admite una serie informada después', () => {
  const existing = { licensePlate: 'PA-12345', vin: '' };
  const completed = vehicleRegistration({ licensePlate: '', vin: ' CAT-0198 ' }, existing);
  assert.deepEqual(completed, { licensePlate: 'PA-12345', vin: 'CAT-0198' });
  assert.deepEqual(vehicleRegistration({ licensePlate: '', vin: '' }, completed), completed);
});
