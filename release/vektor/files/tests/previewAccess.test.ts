import test from 'node:test';
import assert from 'node:assert/strict';
import { previewRequestAllowed } from '../src/utils/previewAccess';

test('la vista previa admite lecturas y la sesión del proyecto y bloquea cambios de datos', () => {
  const origin = 'https://proyecto.example';
  const allowed = (path: string, method: string) => previewRequestAllowed(new URL(path, origin), method, origin);
  assert.equal(allowed('/rest/v1/vektor_pilot_fleet', 'GET'), true);
  assert.equal(allowed('/auth/v1/token?grant_type=password', 'POST'), true);
  assert.equal(allowed('/auth/v1/token?grant_type=refresh_token', 'POST'), true);
  assert.equal(allowed('/auth/v1/logout?scope=local', 'POST'), true);
  assert.equal(allowed('/auth/v1/signup', 'POST'), false);
  assert.equal(allowed('/rest/v1/vektor_pilot_fleet', 'PATCH'), false);
  assert.equal(allowed('/rest/v1/rpc/vektor_write_change', 'POST'), false);
  assert.equal(allowed('/functions/v1/shift-operations', 'POST'), false);
  assert.equal(allowed('https://otro.example/auth/v1/token?grant_type=password','POST'), false);
});
