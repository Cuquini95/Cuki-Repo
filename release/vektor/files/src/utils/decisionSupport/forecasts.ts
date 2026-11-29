import {addCalendarDays, isCalendarDate} from '../reportDates';

export const METHOD = 'vektor-condicion-demanda-v1';
interface ConditionEpisode {id:string; asset:string; at:string; closed:string; meter:number; condition:number; intervalRemaining:number; observedThrough:number; failureMeter:number|null}
interface StockBase {sku:string; opening:number; reorderPoint:number; lot:number; leadDays:number; unitCost:number; history:number[]}
interface StockTruth {sku:string; demand:number[]}
export interface Training {project:string; cutoff:string; horizonHours:number; trainingStart:string; demandHistoryStart:string; condition:ConditionEpisode[]; stock:StockBase[]; currency:string}
export interface Holdout {project:string; from:string; through:string; condition:ConditionEpisode[]; stock:StockTruth[]}
const finite = (v:unknown)=>typeof v==='number' && Number.isFinite(v);
const nonnegative = (v:unknown)=>finite(v) && Number(v)>=0;
function expect(ok:unknown, message:string): asserts ok {if(!ok) throw Error(message)}
const days = (a:string,b:string)=>Math.round((Date.parse(b)-Date.parse(a))/86400000)+1;
const unique = (a:string[])=>new Set(a).size===a.length && a.every(s=>typeof s==='string' && !!s.trim());
function verifyEpisodes(rows:ConditionEpisode[],from:string,to:string,horizon:number) {
  expect(Array.isArray(rows) && unique(rows.map(r=>r.id)), 'Episodios inválidos o duplicados.');
  const lastEnd=new Map<string,string>(), lastMeter=new Map<string,number>();
  for(const r of [...rows].sort((a,b)=>a.at.localeCompare(b.at))){
    expect(typeof r.asset==='string' && r.asset.trim() && isCalendarDate(r.at) && isCalendarDate(r.closed) &&
      r.at>=from && r.closed>=r.at && r.closed<=to && r.at>(lastEnd.get(r.asset)||'') &&
      nonnegative(r.meter) && r.meter>=(lastMeter.get(r.asset)??0) && finite(r.condition) && finite(r.intervalRemaining) &&
      nonnegative(r.observedThrough) && r.observedThrough>=r.meter &&
      (r.failureMeter===null || (finite(r.failureMeter) && r.failureMeter>r.meter && r.failureMeter<=r.observedThrough)) &&
      (r.observedThrough>=r.meter+horizon || r.failureMeter!==null),
      'Revisa cobertura, fechas, lecturas o solapamiento del episodio '+r.id);
    lastEnd.set(r.asset,r.closed); lastMeter.set(r.asset,r.observedThrough);
  }
}
function conditionMetrics(rows:ConditionEpisode[],horizon:number,signal:(r:ConditionEpisode)=>boolean) {
  let tp=0,fp=0,fn=0,tn=0;
  const leadHours:{episode:string;hours:number}[]=[];
  for(const r of rows){
    const failure=r.failureMeter!==null && r.failureMeter-r.meter<=horizon;
    if(signal(r)){if(failure){tp++;leadHours.push({episode:r.id,hours:r.failureMeter!-r.meter})}else fp++}
    else if(failure) fn++;else tn++;
  }
  return {n:rows.length,tp,fp,fn,tn,precision:tp+fp?tp/(tp+fp):null,recall:tp+fn?tp/(tp+fn):null,
    meanLeadHours:tp?leadHours.reduce((s,i)=>s+i.hours,0)/tp:null,leadHours};
}
export function freezeForecast(input:Training, project:string) {
  expect(input && input.project===project && isCalendarDate(input.cutoff) && isCalendarDate(input.trainingStart) &&
    input.trainingStart<=input.cutoff && nonnegative(input.horizonHours) && input.horizonHours>0,
    'Verifica proyecto, corte, inicio y horizonte.');
  expect(Array.isArray(input.condition) && Array.isArray(input.stock) && (input.condition.length || input.stock.length),'Faltan datos de entrenamiento.');
  verifyEpisodes(input.condition,input.trainingStart,input.cutoff,input.horizonHours);
  let threshold:number|null=null, best=-1;
  if(input.condition.length){
    const all=conditionMetrics(input.condition,input.horizonHours,()=>true);
    expect(all.tp>0 && all.fp>0,'El entrenamiento requiere episodios con y sin falla.');
    for(const value of [...new Set(input.condition.map(r=>r.condition))].sort((a,b)=>b-a)){
      const {tp,fp,fn}=conditionMetrics(input.condition,input.horizonHours,r=>r.condition>=value);
      const f1=2*tp/(2*tp+fp+fn);
      if(f1>best){best=f1;threshold=value}
    }
  }
  expect(unique(input.stock.map(s=>s.sku)),'SKU duplicado o vacío.');
  if(input.stock.length) expect(isCalendarDate(input.demandHistoryStart) && input.demandHistoryStart<=input.cutoff && /^[A-Z]{3}$/.test(input.currency),'Verifica fechas y moneda del inventario.');
  const stock=input.stock.map(s=>{
    expect([s.opening,s.reorderPoint,s.unitCost].every(nonnegative) && Number.isInteger(s.leadDays) && s.leadDays>=0 &&
      finite(s.lot) && s.lot>0 && Array.isArray(s.history) && s.history.every(nonnegative) &&
      s.history.length===days(input.demandHistoryStart,input.cutoff),'Serie diaria o política inválida para '+s.sku);
    const meanDaily=s.history.reduce((sum,n)=>sum+n,0)/s.history.length;
    const {history,...policy}=s;
    return {...policy,meanDaily,forecastPoint:Math.ceil(meanDaily*(s.leadDays+1))};
  });
  const lastObservation=Object.fromEntries(input.condition.map(r=>[r.asset,Math.max(...input.condition.filter(x=>x.asset===r.asset).map(x=>x.observedThrough))]));
  return {method:METHOD,project,cutoff:input.cutoff,threshold,horizonHours:input.horizonHours,stock,currency:input.currency,
    trainingIds:input.condition.map(r=>r.id),lastObservation};
}
type Frozen = ReturnType<typeof freezeForecast>;
function simulate(s:Frozen['stock'][number],demand:number[],point:number) {
  let onHand=s.opening, missing=0, closingCapital=0, missingDays=0, ordered=0, pending=0;
  const due=new Map<number,number>();
  for(let d=0;d<demand.length;d++){
    const arrived=due.get(d)??0;onHand+=arrived;pending-=arrived;
    if(onHand+pending<=point){
      const qty=s.lot*(Math.floor((point-onHand-pending)/s.lot)+1);ordered+=qty;
      if(s.leadDays===0) onHand+=qty;
      else {due.set(d+s.leadDays,(due.get(d+s.leadDays)??0)+qty);pending+=qty}
    }
    const gap=Math.max(0,demand[d]-onHand);missing+=gap;if(gap)missingDays++;
    onHand=Math.max(0,onHand-demand[d]);closingCapital+=onHand*s.unitCost;
  }
  return {missing,missingDays,ordered,meanCapital:closingCapital/demand.length};
}
export function evaluateForecast(frozen:Frozen,h:Holdout) {
  expect(h && h.project===frozen.project && isCalendarDate(h.from) && isCalendarDate(h.through) &&
    h.from===addCalendarDays(frozen.cutoff,1) && h.through>=h.from,'El período reservado debe empezar después del corte.');
  expect(Array.isArray(h.condition)&&Array.isArray(h.stock),'Faltan series reservadas.');
  verifyEpisodes(h.condition,h.from,h.through,frozen.horizonHours);
  expect(!h.condition.some(r=>frozen.trainingIds.includes(r.id) || r.meter<(frozen.lastObservation[r.asset]??0)),'Episodio reutilizado o lectura regresiva.');
  expect(frozen.threshold===null ? !h.condition.length : h.condition.length,'Falta la cohorte reservada correspondiente al modelo de condición.');
  const span=days(h.from,h.through);
  if(frozen.stock.length) {
    const start=new Date(h.from+'T00:00:00Z'), end=new Date(start);
    end.setUTCMonth(start.getUTCMonth()+3,0);
    expect(start.getUTCDate()===1 && start.getUTCMonth()%3===0 && end.toISOString().slice(0,10)===h.through,'Se requiere un trimestre calendario completo.');
  }
  expect(unique(h.stock.map(s=>s.sku)) && h.stock.length===frozen.stock.length,'La cohorte de SKU debe coincidir.');
  const bySku=new Map(h.stock.map(s=>[s.sku,s.demand]));
  const stock=frozen.stock.map(s=>{
    const demand=bySku.get(s.sku);
    expect(demand && demand.length===span && demand.every(nonnegative),'Faltan días o SKU en el trimestre reservado.');
    const actual=demand.reduce((sum,v)=>sum+v,0),forecast=s.meanDaily*span;
    return {sku:s.sku,actual,forecast,absoluteError:Math.abs(actual-forecast),forecastPolicy:simulate(s,demand,s.forecastPoint),reorderPolicy:simulate(s,demand,s.reorderPoint)};
  });
  const total=(policy:'forecastPolicy'|'reorderPolicy')=>stock.reduce((r,s)=>({missing:r.missing+s[policy].missing,meanCapital:r.meanCapital+s[policy].meanCapital}),{missing:0,meanCapital:0});
  return {method:frozen.method,project:frozen.project,from:h.from,through:h.through,condition:frozen.threshold===null?null:{
    condition:conditionMetrics(h.condition,frozen.horizonHours,r=>r.condition>=frozen.threshold!),
    interval:conditionMetrics(h.condition,frozen.horizonHours,r=>r.intervalRemaining<=frozen.horizonHours)},
    skuCount:stock.length,currency:frozen.currency,forecastPolicy:total('forecastPolicy'),reorderPolicy:total('reorderPolicy'),stock};
}
