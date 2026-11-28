import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_FLEET_STATE } from '../src/data/seedData';
import type { Contact, Issue, Vehicle, WorkOrder } from '../src/types/fleet';
import { applyWorkshopCommand, failureObservation, technicianCapacity } from '../src/utils/workshopPlanning';
import { replacementModel } from '../src/utils/replacementModel';
import { computeVehicleCostReport, expenseRegistrationError } from '../src/utils/vehicleCosts';

function baseline() {
  const s=structuredClone(INITIAL_FLEET_STATE);
  s.vehicles=[{id:'a',code:'QA-A',projectId:s.settings.activeProjectId} as Vehicle];
  s.contacts=[{id:'t',active:true,role:'Mecánico'} as Contact];
  s.workOrders=['1','2'].map(id=>({id,code:'OT-'+id,vehicleId:'a',status:'Abierta',laborItems:[],partItems:[],statusLog:[]} as unknown as WorkOrder));
  s.issues=['01','02','03','20'].map(day=>({id:day,vehicleId:'a',reportedAt:'2026-10-'+day,title:'Misma avería'} as Issue));
  s.settings.activeUserName='QA';
  return s;
}
test('034 programa dos OT de 5 horas, muestra 2 horas de exceso y conserva las líneas reales de mano de obra',()=>{
  let s=baseline();
  const plan={technicianId:'t',date:'2026-11-01',hours:5};
  for(const id of ['1','2'])s=applyWorkshopCommand(s,id,{kind:'plan',plan,capacity:8});
  assert.equal(technicianCapacity(s,'t',plan.date).available,-2);
  assert.equal(technicianCapacity(s,'t','2026-11-02').available,null);
  assert.deepEqual(s.workOrders[0].laborItems,[]);
  assert.equal(applyWorkshopCommand(s,'1',{kind:'plan',plan,capacity:8}),s);
  s=applyWorkshopCommand(s,'2',{kind:'plan',plan:{...plan,date:'2026-11-02'},capacity:0});
  assert.equal(technicianCapacity(s,'t',plan.date).available,3);
  assert.equal(technicianCapacity(s,'t','2026-11-02').available,-5);
});
test('040 exige tres fallas, mide días completos y vuelve a abrir la revisión ante una falla registrada tardíamente',()=>{
  const at=new Date('2026-11-15T12:00:00Z');
  let s=baseline();
  const assignment={cause:'Análisis',action:'Correctivo',issueIds:['01','02','03'],ownerId:'t'};
  assert.throws(()=>applyWorkshopCommand(s,'1',{kind:'assign',assignment:{...assignment,issueIds:['01','01','03']}},at));
  s=applyWorkshopCommand(s,'1',{kind:'assign',assignment},at);
  s=applyWorkshopCommand(s,'1',{kind:'implement',date:'2026-10-05',evidence:'Parte de prueba 5'},at);
  const obs=failureObservation(s,s.workOrders[0],'2026-11-04')!;
  assert.equal(obs.mature,false);assert.deepEqual(obs.candidates.map(i=>i.id),['20']);
  const verify={kind:'verify',signature:obs.signature,repeatedIds:['20'],evidence:'Revisión de expediente QA'} as const;
  const verifyCommand={...verify,repeatedIds:[...verify.repeatedIds]};
  assert.throws(()=>applyWorkshopCommand(s,'1',verifyCommand,new Date('2026-11-04T18:00:00Z')));
  s=applyWorkshopCommand(s,'1',verifyCommand,at);
  assert.ok(failureObservation(s,s.workOrders[0],'2026-11-15')?.reviewed);
  s.issues.push({...s.issues[3],id:'21'});
  assert.equal(failureObservation(s,s.workOrders[0],'2026-11-15')?.reviewed,false);
  assert.throws(()=>applyWorkshopCommand(s,'1',verifyCommand,at));
});
test('063 vincula un servicio y su comprobante por 100 sin duplicar el costo y detecta un segundo vínculo',()=>{
  const s=baseline();
  s.workOrders=[];
  const service={id:'srv-X',code:'SERV-X',totalCost:100,vehicleId:'a',date:'2026-11-01'} as typeof s.serviceEntries[number];
  s.serviceEntries=[service];
  const expense={id:'g-1',reference:'OC-X',vehicleId:'a',serviceEntryId:'srv-X',date:'2026-11-02',amount:100,expenseType:'Otros',frequency:'Único'} as const;
  assert.equal(expenseRegistrationError(s,expense),undefined);
  assert.match(expenseRegistrationError(s,{...expense,amount:120})!,/importe/);
  s.expenses=[expense];const r=computeVehicleCostReport('a',s);
  assert.equal(r.recordedCount,1);assert.equal(r.totalOperatingCost,100);
  assert.match(expenseRegistrationError(s,{...expense,reference:'otra'})!,/ya tiene/);
  assert.match(expenseRegistrationError(s,{...expense,amount:120})!,/conciliar/);
});
test('070 concilia inversión, operación, deuda, residual y VAN en los 37 periodos de cada alternativa',()=>{
  const common={usePerMonth:100,annualDiscountPct:0,annualLoanPct:0,termMonths:48};
  const option={investment:20000,saleToday:6000,principal:12000,fixedMonthly:160,variableCost:4.5,residual:1500};
  const r=replacementModel(common,option);
  assert.equal(r.rows.length,37);
  assert.equal(r.rows[0].equity,-2000);assert.equal(r.rows[35].balance,3250);
  assert.equal(r.rows[36].repayment,3250);assert.equal(r.rows[36].balance,0);
  const expected=6000-20000-36*610+1500;
  assert.equal(r.totalCash,expected);assert.equal(r.projectNpv,expected);assert.equal(r.equityNpv,expected);
  const financed=replacementModel({...common,annualLoanPct:12,annualDiscountPct:9},option);
  assert.equal(financed.rows.reduce((sum,row)=>Math.round((sum+row.repayment)*100)/100,0),12000);
  assert.ok(financed.equityNpv!==financed.projectNpv);
  assert.throws(()=>replacementModel({...common,usePerMonth:NaN},option));
});
