import test from 'node:test';
import assert from 'node:assert/strict';
import {INITIAL_FLEET_STATE} from '../src/data/seedData';
import {citedPassage,invoiceFields} from '../src/utils/decisionSupport/documents';
import {freezeForecast,evaluateForecast} from '../src/utils/decisionSupport/forecasts';
import {costAlerts,pendingProposals,rankWork,scopedRecords,deskAnswers,ask,handoff} from '../src/utils/decisionSupport/operations';
import {paperMetrics} from '../src/utils/decisionSupport/trials';
import {SHIFT_PRESETS} from '../src/utils/format';
import type {DeskQueue} from '../src/services/shiftDesk';
import type {ExpenseEntry,FleetState,Issue,ShiftDispatch,Vehicle,WorkOrder} from '../src/types/fleet';

const fleet=():FleetState=>{
  const s=structuredClone(INITIAL_FLEET_STATE);
  s.vehicles=[{id:'v',code:'EQ1',projectId:'tmf-panama'},{id:'foreign',code:'EQ1',projectId:'mx-norte'}] as Vehicle[];
  s.workOrders=Array.from({length:20},(_,i)=>({id:'w'+i,code:'OT'+i,vehicleId:'v',projectId:'tmf-panama',priority:i<5?'Crítica':'Alta',scheduledDate:'2026-06-01',
    summary:'Trabajo de prueba',status:'Abierta',createdAt:'2026-05-01',linkedIssueIds:['i'+i],partItems:[],laborItems:[],statusLog:[]} as unknown as WorkOrder));
  s.issues=Array.from({length:5},(_,i)=>({id:'i'+i,code:'F'+i,vehicleId:'v',status:'Abierta',priority:'Media'} as Issue));
  s.issues.push({id:'iX',vehicleId:'foreign',status:'Abierta',priority:'Crítica'} as Issue);
  return s;
};
test('092/093: citas literales con página y abstención fuera del equipo, aprobación o texto',()=>{
  const manual={name:'Ensayo',sha256:'0'.repeat(64),vehicleId:'v',approval:'Referencia de ensayo',pages:Array.from({length:20},(_,i)=>({page:i+1,text:'Para sensor'+i+' mida el valor registrado. Si difiere, documente el resultado.'}))};
  for(let i=0;i<20;i++)assert.equal(citedPassage(manual,'¿Sensor'+i+'?', 'v')?.page,i+1);
  for(let i=0;i<5;i++)assert.equal(citedPassage(manual,'presión externa '+i,'v'),undefined);
  assert.equal(citedPassage(manual,'sensor2','v',true)?.page,3);
  assert.equal(citedPassage(manual,'sensor2','otro'),undefined);
  assert.equal(citedPassage({...manual,approval:''},'sensor2','v'),undefined);
});
test('091: discrepancias humanas quedan separadas, omisiones y falsos aceptados conservan denominadores',()=>{
  const sample={pageId:'A',sha256:'0'.repeat(64),readerA:'a',readerB:'b',correctionSeconds:4,cells:[
    {key:'1',detected:'Pasa',humanA:'Pasa',humanB:'Pasa'},{key:'2',detected:'Pasa',humanA:'Falla',humanB:'Falla'},
    {key:'3',detected:null,humanA:'Falla',humanB:'Falla'},{key:'4',detected:'Pasa',humanA:'Pasa',humanB:'Falla'}]} as Parameters<typeof paperMetrics>[0][number];
  assert.deepEqual(paperMetrics([sample]),{pages:1,agreed:3,disputed:1,correctAccepted:1,falseAccepted:1,omissions:1,precision:0.5,correctionSeconds:4,secondsPerPage:4});
  assert.throws(()=>paperMetrics([sample,sample]));assert.throws(()=>paperMetrics([{...sample,readerB:'a'}]));
});
test('020/095: método congelado, prueba temporal, métricas y políticas de inventario sobre el mismo trimestre',()=>{
  const episode=(id:string,at:string,closed:string,fail:boolean)=>({id,asset:id,at,closed,meter:100,observedThrough:155,condition:fail?10:1,intervalRemaining:fail?60:10,failureMeter:fail?130:null});
  const stock=Array.from({length:30},(_,i)=>({sku:'sku'+i,opening:1,reorderPoint:0,lot:2,leadDays:1,unitCost:10,history:[2,2]}));
  const t={project:'p',currency:'USD',cutoff:'2026-03-31',trainingStart:'2026-03-01',demandHistoryStart:'2026-03-30',horizonHours:50,
    condition:[episode('1','2026-03-01','2026-03-10',true),episode('2','2026-03-01','2026-03-10',false)],stock};
  const frozen=freezeForecast(t,'p');assert.equal(frozen.threshold,10);assert.equal(frozen.stock[0].forecastPoint,4);
  const h={project:'p',from:'2026-04-01',through:'2026-06-30',condition:[episode('3','2026-04-01','2026-04-10',true),episode('4','2026-04-01','2026-04-10',false)],stock:stock.map(s=>({sku:s.sku,demand:Array(91).fill(2)}))};
  const results=evaluateForecast(frozen,h);assert.equal(results.condition?.condition.precision,1);assert.equal(results.condition?.condition.recall,1);
  assert.equal(results.condition?.condition.meanLeadHours,30);assert.equal(results.condition?.interval.fp,1);
  assert.equal(results.skuCount,30);assert.ok(results.forecastPolicy.missing<results.reorderPolicy.missing);
  assert.throws(()=>evaluateForecast(frozen,{...h,from:'2026-03-31'}));assert.throws(()=>evaluateForecast(frozen,{...h,stock:[h.stock[0]]}));
  assert.throws(()=>evaluateForecast(frozen,{...h,condition:[{...h.condition[0],id:'1'}]}));
});
test('094: partes aceptados y último estado conocido del turno; sin extrapolar un evento posterior',()=>{
  const s=fleet(),shift=SHIFT_PRESETS[0].name;
  s.shiftDispatches=[{id:'p',code:'P1',date:'2026-06-01',shift,status:'Aceptado',vehicleId:'v'} as ShiftDispatch];
  const w=s.workOrders[0];w.statusLog=[{field:'estado',timestamp:'2026-06-02T10:00',oldValue:'Esperando repuestos',newValue:'Completada'},
    {field:'prioridad',timestamp:'2026-06-01T12:00',oldValue:'Alta',newValue:'Crítica'}] as WorkOrder['statusLog'];
  w.releaseVerification={releasedBy:'rol-prueba',releasedAt:'2026-06-01T12:00'} as WorkOrder['releaseVerification'];
  const report=handoff(s,'tmf-panama','2026-06-01',shift)!;
  assert.deepEqual(report.parts,['P1']);assert.equal(report.entries.length,3);assert.ok(report.uncertain.length>=19);
  assert.equal(handoff(s,'mx-norte','2026-06-01',shift),undefined);
});
test('096/100: 20 OT en prioridad, cinco propuestas vinculadas. La consulta conserva el estado de origen',()=>{
  const state=fleet(),before=JSON.stringify(state),rows=scopedRecords(state,'tmf-panama');
  assert.equal(rows.issues.length,5);assert.equal(rankWork(rows).length,20);assert.deepEqual(rankWork(rows).slice(0,5).map(w=>w.score),Array(5).fill(4));
  assert.equal(pendingProposals(rows).length,5);assert.equal(JSON.stringify(state),before);
});
test('097: conserva folios de origen, abstiene campo ausente y marca proveedores contradictorios',()=>{
  const fields=invoiceFields({sha256:'x',name:'prueba',pages:[{page:1,text:'Proveedor: Ejemplo A\nFolio: T-1\nCantidad: 2\nCantidad: 3'},{page:2,text:'Proveedor: Ejemplo B'}]});
  assert.equal(fields[0].review,true);assert.equal(fields[0].hits[1].page,2);assert.equal(fields[1].hits[0].value,'T-1');
  assert.deepEqual(fields[2].hits.map(x=>x.value),['2','3']);assert.equal(fields[3].review,true);
});
test('098: 5 desvíos conocidos en 50 gastos, cotejo exacto de folios, sin falsas alarmas',()=>{
  const planted=[11,20,29,38,47],base=new Date('2026-01-01');
  const rows=Array.from({length:50},(_,i)=>({id:'e'+i,vehicleId:'v',expenseType:'Otros',frequency:'Único',date:new Date(+base+i*86400000).toISOString().slice(0,10),reference:'DOC-'+i,amount:planted.includes(i)?200:100} as ExpenseEntry));
  assert.deepEqual(costAlerts(rows).map(a=>a.row.reference),planted.map(i=>'DOC-'+i));
});
test('099: 15 preguntas distintas sobre las cuatro proyecciones autorizadas; montos y cruces restringidos',()=>{
  const projections={taller:{work:[{code:'OT-A',vehicle:'EQ1',faults:['F1'],reservations:['R1']}]},
    almacen:{purchases:[{code:'OC-A',wo:'OT-A'},{code:'OC-A'}]},despacho:{releases:[{code:'EQ1',block:'F1'}],parts:[{code:'PT1',vehicle:'EQ1'}]},
    costos:{close:{amount:15,status:'Abierto',parts:[{folio:'PT2',amount:15},{folio:'PT3',amount:null}]}}};
  const expected={taller:['1','1','1','1'],almacen:['1','2','1'],despacho:['1','1','1','1'],costos:['15.00 USD','2','1','Abierto']};
  let n=0;
  for(const key of Object.keys(projections) as (keyof typeof projections)[]){
    const answers=deskAnswers({role:key,...projections[key]} as unknown as DeskQueue); assert.deepEqual(answers.map(a=>ask(answers,a.question)?.answer),expected[key]);
    assert.equal(ask(answers,'autoriza la compra'),undefined);if(key!=='costos')assert.equal(ask(answers,'¿Cuál es el importe de la valorización diaria?'),undefined);
    n+=answers.length;
  }assert.equal(n,15);
});
