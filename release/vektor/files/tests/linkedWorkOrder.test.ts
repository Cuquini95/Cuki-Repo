import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_FLEET_STATE } from '../src/data/seedData';
import type { Issue, WorkOrder } from '../src/types/fleet';
import { confirmedLinkedConversion, linkNewWorkOrder, openOrderForSource } from '../src/utils/linkedWorkOrder';

function fixture() {
  const base = structuredClone(INITIAL_FLEET_STATE);
  base.issues = [{ id: 'failure', vehicleId: 'asset', status: 'Abierta' } as Issue];
  base.workOrders = [];
  const order = (id: string): WorkOrder => ({
    id, code: 'OT-QA-01', vehicleId: 'asset', status: 'Abierta', priority: 'Media',
    failureCategory: 'Hidráulico', progress: 0, description: 'Diagnóstico de ensayo',
    createdAt: '2026-11-28', scheduledDate: '2026-11-28', odometerKm: 0,
    laborItems: [], partItems: [], discountAmount: 0, taxPercent: 0,
    linkedIssueIds: ['failure'], linkedReminderIds: [], summary: 'Fuga',
    statusLog: [{ id: 'log-' + id, field: 'estado', oldValue: 'Nueva', newValue: 'Abierta', changedBy: id, timestamp: '2026-11-28 09:00', role: 'Taller' }],
  });
  const local = linkNewWorkOrder(base, order('local'));
  const remote = linkNewWorkOrder(base, order('server'));
  return { base, local, remote };
}

test('two sessions converting the same failure adopt the persisted work order and its audit entry', () => {
  const { base, local, remote } = fixture();
  assert.strictEqual(confirmedLinkedConversion(base, local, remote), remote);
  assert.equal(openOrderForSource(remote, local.workOrders[0])?.id, 'server');
  remote.issues[0] = { ...remote.issues[0], workOrderId: 'different' };
  assert.equal(confirmedLinkedConversion(base, local, remote), undefined);
});

test('conversion cannot discard an additional local instruction or a conflicting order priority', () => {
  const { base, local, remote } = fixture();
  const edited = { ...local, issues: [{ ...local.issues[0], description: 'Conservar este diagnóstico' }] };
  assert.equal(confirmedLinkedConversion(base, edited, remote), undefined);
  const important = { ...remote, workOrders: [{ ...remote.workOrders[0], priority: 'Alta' as const }] };
  assert.equal(confirmedLinkedConversion(base, local, important), undefined);
});

test('similar manual jobs and closed source orders remain distinct', () => {
  const { base, local, remote } = fixture();
  const manual = { ...local.workOrders[0], linkedIssueIds: [] };
  assert.equal(openOrderForSource(remote, manual), undefined);
  assert.equal(confirmedLinkedConversion(base, linkNewWorkOrder(base, manual), remote), undefined);
  remote.workOrders[0].status = 'Completada';
  assert.equal(openOrderForSource(remote, local.workOrders[0]), undefined);
});
