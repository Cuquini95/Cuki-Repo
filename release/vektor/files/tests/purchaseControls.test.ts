import assert from 'node:assert/strict';
import test from 'node:test';
import type { PurchaseOrder } from '../src/types/fleet';
import { approvalProblem, payMatchedPurchase, recordPurchaseInvoice, type InvoiceInput } from '../src/utils/purchaseControls';
import { applyCycleCount } from '../src/utils/cycleCount';
import { INITIAL_FLEET_STATE } from '../src/data/seedData';

const actor = {id:'qa-2',name:'Firma QA',mayApprove:true};
const requester = {id:'qa-1',name:'Solicitante QA',mayApprove:true};
const at='2026-11-28T15:30:00Z';
const po: PurchaseOrder = {id:'OC',code:'OC-1',requestedBy:requester.name,requestedById:requester.id,createdAt:'2026-11-28',
  neededBy:'2026-11-29',vendorId:'v',status:'Recibida parcial',taxPercent:7,items:[{id:'a',quantity:5,receivedQty:2,description:'Filtro QA',unitCost:10}]};
const invoice: InvoiceInput = {folio:'F-1',dueDate:'2026-11-30',amount:21.40,tax:1.40,currency:'USD',lines:[{itemId:'a',invoicedQty:2,invoicedUnitCost:10}]};

test('la identidad del solicitante impide la autoaprobación incluso tras cambiar de nombre',()=>{
 const draft:PurchaseOrder={...po,status:'Requisición'};
 assert.match(approvalProblem(draft,{...requester,name:'Nombre nuevo'})!,/distinta/);
 assert.equal(approvalProblem(draft,actor),undefined);
 assert.match(approvalProblem({...draft,requestedById:undefined},{...actor,name:' SOLICITANTE qa '})!,/distinta/);
});

test('la conciliación desvía precio, cantidades, moneda y falta de recepción antes de pago',()=>{
 const cases:[PurchaseOrder,InvoiceInput,RegExp][]=[
  [po,{...invoice,lines:[{...invoice.lines[0],invoicedUnitCost:11}]},/precio superior/],
  [po,{...invoice,lines:[{...invoice.lines[0],invoicedQty:3}]},/cantidad superior/],
  [{...po,items:[{...po.items[0],receivedQty:0}]},invoice,/sin recepción/],
  [po,{...invoice,currency:'MXN'},/moneda/],
 ];
 for (const [order,input,pattern] of cases) {
  const reviewed=recordPurchaseInvoice(order,input,'USD',actor,at);
  assert.equal(reviewed.invoiceReconciled,false);
  assert.ok(reviewed.invoiceChecks![0].issues.some(issue=>pattern.test(issue)));
  assert.throws(()=>payMatchedPurchase(reviewed,'P-1',invoice.amount,'USD',actor,at));
 }
});

test('el cotejo y pago repetidos conservan el comprobante. Una corrección mantiene el primer dictamen',()=>{
 const flagged=recordPurchaseInvoice(po,{...invoice,amount:1000},'USD',actor,at);
 const checked=recordPurchaseInvoice(flagged,invoice,'USD',actor,at);
 assert.equal(checked.invoiceChecks!.length,2);
 assert.equal(recordPurchaseInvoice(checked,invoice,'USD',actor,at),checked);
 assert.throws(()=>payMatchedPurchase(checked,'P-1',10,'USD',actor,at));
 const paid=payMatchedPurchase(checked,'P-1',21.40,'USD',actor,at);
 assert.equal(payMatchedPurchase(paid,'P-1',21.40,'USD',actor,at),paid);
 assert.equal(paid.paymentById,actor.id);
});

test('el conteo exige reconteo y aprobación independiente y comprueba otra vez el saldo antes de contabilizar',()=>{
 const parts=Array.from({length:20},(_,i)=>({id:'p'+i,sku:'SKU-'+i,name:'Pieza',category:'QA',manufacturer:'QA',unitCost:10,
  quantityOnHand:5,warehouseStocks:{QA:5},location:'QA',reorderPoint:0}));
 const state={...INITIAL_FLEET_STATE,parts,stockMovements:[],workOrders:[]};
 const values=Object.fromEntries(parts.map((p,i)=>[p.id,i===1?4:i===2?6:5]));
 const opened=applyCycleCount(state,{id:'CC-1',type:'open',partIds:parts.map(p=>p.id),warehouse:'QA'},requester,at);
 const counted=applyCycleCount(opened,{id:'CC-1',type:'count',values},requester,at);
 assert.throws(()=>applyCycleCount(counted,{id:'CC-1',type:'approve'},actor,at));
 const recounted=applyCycleCount(counted,{id:'CC-1',type:'recount',values:{p1:4,p2:6}},requester,at);
 assert.throws(()=>applyCycleCount(recounted,{id:'CC-1',type:'approve'},requester,at),/otra cuenta/);
 assert.throws(()=>applyCycleCount({...recounted,parts:[{...parts[0],warehouseStocks:{QA:7}},...parts.slice(1)]},{id:'CC-1',type:'approve'},actor,at),/Cambió el saldo/);
 const posted=applyCycleCount(recounted,{id:'CC-1',type:'approve'},actor,at);
 assert.deepEqual(posted.stockMovements.map(m=>m.delta),[-1,1]);
 assert.equal(applyCycleCount(posted,{id:'CC-1',type:'approve'},actor,at),posted);
});
