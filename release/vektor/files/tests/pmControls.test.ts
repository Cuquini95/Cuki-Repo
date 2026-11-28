import assert from 'node:assert/strict';
import test from 'node:test';
import {INITIAL_FLEET_STATE} from '../src/data/seedData';
import {applyPmProgram, deferServiceReminder} from '../src/utils/pmControls';
import {computeServiceReminderStatus} from '../src/utils/format';
import type {ServiceProgram, Vehicle} from '../src/types/fleet';

function fixture() {
  const state = structuredClone(INITIAL_FLEET_STATE);
  state.settings.activeUserName = 'Responsable QA';
  state.vehicles = [{id:'v',projectId:state.settings.activeProjectId,horometerHrs:1125,odometerKm:0}] as Vehicle[];
  state.servicePrograms = [{id:'program',name:'Programa de ensayo',description:'Prueba por activo',applicableTypes:['Excavadora'],assignedVehicleIds:[],tasks: ['Filtro','Aceite','Banda'].map((taskName,i) =>
    ({id:'task-'+i,taskName,estimatedCostUsd:0,intervalHrs:250,intervalKm:0,intervalMonths:0,pmLevel:'PM1 · 250h'}))}] as ServiceProgram[];
  return state;
}

test('tres tareas identificables sobreviven al reintento, recarga y aplicación de otra tarea con igual nombre', () => {
  const s = fixture();
  const first = applyPmProgram(s,'program','v','2026-11-28');
  assert.equal(first.created,3);
  assert.equal(new Set(first.state.serviceReminders.map(r=>r.id)).size,3);
  const loaded = JSON.parse(JSON.stringify(first.state));
  assert.equal(applyPmProgram(loaded,'program','v','2026-11-29').state,loaded);
  loaded.servicePrograms[0].tasks.push({...loaded.servicePrograms[0].tasks[0],id:'fourth'});
  const last = applyPmProgram(loaded,'program','v','2026-11-29');
  assert.equal(last.created,1);
  assert.equal(last.state.serviceReminders.length,4);
});

test('la tarea histórica conserva su folio, fechas y OT; duplicados preexistentes requieren conciliación', () => {
  const s = applyPmProgram(fixture(),'program','v','2026-11-28').state;
  const old = {...s.serviceReminders[0],id:'legacy',linkedWorkOrderId:'OT-antigua',serviceProgramId:undefined,serviceProgramTaskId:undefined};
  s.serviceReminders[0] = old;
  const upgraded = applyPmProgram(s,'program','v','2026-11-29');
  assert.deepEqual(upgraded.state.serviceReminders[0], {...old, serviceProgramId:'program',serviceProgramTaskId:'task-2'});
  assert.equal(upgraded.created,0);
  s.serviceReminders.push({...old,id:'legacy-2'});
  assert.throws(()=>applyPmProgram(s,'program','v','2026-11-29'),/históricas/);
});

test('prórroga guarda responsable, motivo y atraso original. El día de reactivación reaparece el mismo PM vencido',()=>{
  const s = applyPmProgram(fixture(),'program','v','2026-11-28').state;
  s.vehicles[0].horometerHrs = 1400;
  const id=s.serviceReminders[0].id;
  const next=deferServiceReminder(s,id,'2026-12-03','Repuesto pendiente','qa','2026-11-28T15:00:00Z');
  const reloaded=JSON.parse(JSON.stringify(next));
  const r=reloaded.serviceReminders[0];
  assert.deepEqual(r.deferrals,[{until:'2026-12-03',recordedAt:'2026-11-28T15:00:00Z',actorId:'qa',actorName:'Responsable QA',reason:'Repuesto pendiente',originalStatus:'Vencido',overdueHrs:25}]);
  assert.equal(computeServiceReminderStatus(r,s.vehicles[0],'2026-12-02').status,'Pospuesto');
  assert.equal(computeServiceReminderStatus(r,s.vehicles[0],'2026-12-03').status,'Vencido');
  assert.equal(deferServiceReminder(reloaded,id,'2026-12-03','Repuesto pendiente','qa','2026-11-28T16:00:00Z'),reloaded);
  assert.throws(()=>deferServiceReminder(s,id,'2026-12-03',' ','qa','2026-11-28T15:00:00Z'),/motivo/);
  assert.throws(()=>deferServiceReminder(s,id,'2026-11-28','Pendiente','qa','2026-11-28T15:00:00Z'),/posterior/);
});
