import type { DeskQueue } from '../../services/shiftDesk';
import type { FleetState, WorkOrder } from '../../types/fleet';
import { computeWorkOrderTotals } from '../costAmounts';
import { SHIFT_PRESETS } from '../format';
import { addCalendarDays, isCalendarDate, projectInstant } from '../reportDates';
import { normalizeTerms } from './documents';

export interface Answer { question:string; answer:string; sources:string[] }
const answer = (question:string,value:string|number,sources:string[]):Answer => ({question,answer:String(value),sources:[...new Set(sources)]});
export function ask(answers:Answer[],query:string) {
  return answers.find(a=>normalizeTerms(a.question)===normalizeTerms(query));
}
// These questions operate strictly on the projection already returned for the signed-in shift account.
export function deskAnswers(q:DeskQueue): Answer[] {
  if(q.role==='taller'){
    const codes=q.work.map(w=>w.code);
    return [answer('¿Cuántas OT abiertas hay en mi mesa?',q.work.length,codes),
      answer('¿Cuántos equipos tienen OT abiertas?',new Set(q.work.map(w=>w.vehicle)).size,codes),
      answer('¿Cuántas OT tienen fallas vinculadas?',q.work.filter(w=>w.faults.length).length,q.work.filter(w=>w.faults.length).map(w=>w.code)),
      answer('¿Cuántas OT tienen reservas?',q.work.filter(w=>w.reservations?.length).length,q.work.filter(w=>w.reservations?.length).map(w=>w.code))];
  }
  if(q.role==='almacen'){
    const codes=q.purchases.map(p=>p.code);
    return [answer('¿Cuántas OC tienen recepción pendiente?',new Set(codes).size,codes),
      answer('¿Cuántos renglones de compra están pendientes?',q.purchases.length,codes),
      answer('¿Cuántos renglones están vinculados a una OT?',q.purchases.filter(p=>p.wo).length,q.purchases.filter(p=>p.wo).map(p=>p.code))];
  }
  if(q.role==='despacho'){
    const blocked=q.releases.filter(v=>v.block);
    return [answer('¿Cuántos equipos están bloqueados?',blocked.length,blocked.map(v=>v.code)),
      answer('¿Cuántos equipos figuran para revisión?',q.releases.length,q.releases.map(v=>v.code)),
      answer('¿Cuántos partes esperan aceptación?',q.parts.length,q.parts.map(p=>p.code)),
      answer('¿Cuántos equipos tienen partes pendientes?',new Set(q.parts.map(p=>p.vehicle)).size,q.parts.map(p=>p.code))];
  }
  if(q.role==='costos' && q.close){
    const rows=q.close.parts, included=rows.filter(p=>p.amount!==null);
    return [answer('¿Cuál es el importe de la valorización diaria?',q.close.amount.toFixed(2)+' USD',included.map(p=>p.folio)),
      answer('¿Cuántos partes están en la valorización?',rows.length,rows.map(p=>p.folio)),
      answer('¿Cuántos partes están incluidos en el importe?',included.length,included.map(p=>p.folio)),
      answer('¿Cuál es el estado del cierre?',q.close.status,rows.map(p=>p.folio))];
  }
  return [];
}
export function scopedRecords(state:FleetState,project:string) {
  // Legacy untagged records belong to the original Panamá snapshot only.
  const owns=(r:{projectId?:string})=>(r.projectId || 'tmf-panama')===project;
  const vehicles=state.vehicles.filter(owns);
  const ids=new Set(vehicles.map(v=>v.id));
  return {vehicles,work:state.workOrders.filter(w=>owns(w)&&ids.has(w.vehicleId)),
    issues:state.issues.filter(i=>ids.has(i.vehicleId)),expenses:state.expenses.filter(e=>ids.has(e.vehicleId)),
    shifts:state.shiftDispatches.filter(s=>owns(s)&&ids.has(s.vehicleId))};
}
const openWork=(w:WorkOrder)=>w.status!=='Completada' && w.status!=='Cancelada';
const openIssue=(i:{status:string})=>i.status==='Abierta'||i.status==='En atención';
export function rankWork(rows:ReturnType<typeof scopedRecords>){
  const weights={'Crítica':4,'Alta':3,'Media':2,'Baja':1,'Sin clasificar':0};
  return rows.work.filter(openWork).map(w=>{
    const linked=rows.issues.filter(i=>i.vehicleId===w.vehicleId && w.linkedIssueIds.includes(i.id) && openIssue(i));
    const score=Math.max(weights[w.priority],...linked.map(i=>weights[i.priority]));
    const cost=w.laborItems.length || w.partItems.length ? computeWorkOrderTotals(w).total : null;
    return {w,linked,score,cost};
  }).sort((a,b)=>b.score-a.score || (a.w.scheduledDate||'9999').localeCompare(b.w.scheduledDate||'9999') ||
    (b.cost??-1)-(a.cost??-1) || a.w.code.localeCompare(b.w.code));
}
export function pendingProposals(rows:ReturnType<typeof scopedRecords>) {
  return rows.issues.flatMap(i=>{
    if(!openIssue(i)||i.priority==='Crítica')return [];
    const critical=rows.work.find(w=>openWork(w) && w.priority==='Crítica' && w.vehicleId===i.vehicleId && w.linkedIssueIds.includes(i.id));
    return critical ? [{issue:i, work:critical, reason:'Regla riesgo-1 · '+critical.code+' crítica vinculada a '+i.code+' · elevar '+i.priority+' a Crítica'}] : [];
  });
}
export function handoff(state:FleetState,project:string,day:string,shift:string) {
  const rows=scopedRecords(state,project);
  const preset=SHIFT_PRESETS.find(s=>s.name===shift);
  if(!preset || !isCalendarDate(day))return;
  const time=(s:string|undefined)=>projectInstant(s,state.settings.timezone);
  const from=time(day+'T'+preset.startTime);
  const end=time((preset.crossesMidnight?addCalendarDays(day,1):day)+'T'+preset.endTime);
  const parts=rows.shifts.filter(s=>s.date===day && s.shift===shift && s.status==='Aceptado');
  if(!parts.length)return;
  const entries:string[]=[],uncertain:string[]=[];
  for(const w of rows.work){
    // Date-only timestamps cannot establish ordering within the operational day.
    const created=time(w.createdAt);
    if(!Number.isFinite(created)){uncertain.push(w.code+' · fecha de alta sin verificar');continue}
    if(created>=end)continue;
    if(w.createdAt.length===10 && w.createdAt===day)uncertain.push(w.code+' · alta sin hora');
    const transitions=w.statusLog.filter(l=>normalizeTerms(l.field)==='estado')
      .map(l=>({...l,t:time(l.timestamp)})).sort((a,b)=>a.t-b.t);
    const next=transitions.find(l=>l.t>=end);
    const prev=transitions.filter(l=>l.t<end).at(-1);
    const status=prev?.newValue || next?.oldValue;
    const released=w.releaseVerification;
    if(released && time(released.releasedAt)>=from && time(released.releasedAt)<end)entries.push(w.code+' · liberada por '+released.releasedBy+' · '+released.releasedAt);
    if(!status){uncertain.push(w.code+' · sin historial de estado para el corte');continue}
    if(!['Abierta','En progreso','Esperando repuestos'].includes(status))continue;
    if(status==='Esperando repuestos')entries.push(w.code+' · esperando repuestos al corte');
    const priorityLogs=w.statusLog.filter(l=>normalizeTerms(l.field)==='prioridad').map(l=>({...l,t:time(l.timestamp)})).sort((a,b)=>a.t-b.t);
    const after=priorityLogs.find(l=>l.t>=end);
    const before=priorityLogs.filter(l=>l.t<end).at(-1);
    const then=before?.newValue||after?.oldValue;
    if(then==='Crítica')entries.push(w.code+' · OT crítica al corte');
    else if(!then)uncertain.push(w.code+' · prioridad histórica sin confirmar'+(w.priority==='Crítica'?' (hoy crítica)':''));
  }
  return {parts:parts.map(s=>s.code),entries,uncertain};
}
export function costAlerts(rows:ReturnType<typeof scopedRecords>['expenses']){
  const median=(v:number[])=>{const s=[...v].sort((a,b)=>a-b);const m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2};
  const alerts=[];
  for(const row of rows){
    if(!isCalendarDate(row.date.slice(0,10)) || !Number.isFinite(row.amount))continue;
    const peers=rows.filter(p=>p.vehicleId===row.vehicleId && p.expenseType===row.expenseType && p.date.slice(0,10)<row.date.slice(0,10) &&
      isCalendarDate(p.date.slice(0,10)) && Number.isFinite(p.amount));
    if(peers.length<5)continue;
    const center=median(peers.map(p=>p.amount));
    const mad=median(peers.map(p=>Math.abs(p.amount-center)));
    const threshold=Math.max(3*1.4826*mad,Math.abs(center)*0.25,0.01);
    if(Math.abs(row.amount-center)>threshold)alerts.push({row,center,threshold,n:peers.length});
  }
  return alerts;
}
export function reportAnswers(rows:ReturnType<typeof scopedRecords>):Answer[]{
  const open=rows.work.filter(openWork), critical=rows.issues.filter(i=>openIssue(i)&&i.priority==='Crítica');
  return [answer('¿Cuántos equipos hay en el proyecto?',rows.vehicles.length,rows.vehicles.map(v=>v.code)),
    answer('¿Cuántas OT abiertas hay?',open.length,open.map(w=>w.code)),
    answer('¿Cuántas fallas críticas están abiertas?',critical.length,critical.map(i=>i.code)),
    answer('¿Cuántas OT esperan repuestos?',open.filter(w=>w.status==='Esperando repuestos').length,open.filter(w=>w.status==='Esperando repuestos').map(w=>w.code))];
}
