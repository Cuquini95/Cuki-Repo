import { useState } from 'react';
import type { Vehicle } from '../types/fleet';
import { exportRowsToCsv, formatCurrency } from '../utils/format';
import { replacementModel, type ReplacementAssumptions, type ReplacementOption } from '../utils/replacementModel';

const commonFields = {usePerMonth:'Utilización mensual',annualDiscountPct:'Descuento efectivo anual (%)',annualLoanPct:'Interés nominal anual (%)',termMonths:'Plazo del crédito (meses)'};
const optionFields = {investment:'Inversión inicial o reparación',saleToday:'Venta neta del activo actual al inicio',principal:'Crédito desembolsado al inicio',variableCost:'Costo variable por unidad de uso',fixedMonthly:'Costo fijo mensual',residual:'Venta residual neta al mes 36'};
const emptyCommon = {usePerMonth:'',annualDiscountPct:'',annualLoanPct:'',termMonths:''};
const emptyOption = {investment:'',saleToday:'',principal:'',variableCost:'',fixedMonthly:'',residual:''};
function parse<T extends Record<string,string>>(values:T) {
  return Object.fromEntries(Object.entries(values).map(([key,value])=>[key,value.trim() ? Number(value) : NaN])) as Record<keyof T,number>;
}
const headers = ['Alternativa','Mes','Inversión','Ventas','Crédito','Operación','Interés','Capital amortizado','Saldo de deuda','Flujo sin deuda','Flujo de caja'];
function AnalysisForm({ currency, vehicle, project }: { currency: 'USD'|'MXN'; vehicle: Vehicle; project:string }) {
  const [common,setCommon] = useState(emptyCommon);
  const [keep,setKeep] = useState({...emptyOption,saleToday:'0'});
  const [replace,setReplace] = useState(emptyOption);
  const [unit,setUnit] = useState(vehicle.meterMode === 'odometro' ? 'km' : 'h');
  const [source,setSource] = useState('');
  const [error,setError] = useState('');
  const [shown,setShown] = useState(false);
  const commonInput: ReplacementAssumptions = parse(common);
  const inputs: ReplacementOption[] = [parse(keep),parse(replace)];
  const results = shown ? inputs.map(input=>replacementModel(commonInput,input)) : undefined;
  const fmt = (amount:number)=>formatCurrency(amount,currency);
  const alternatives = ['Conservar','Reemplazar'];
  const invalidate = () => {setShown(false);setError('');};
  const numeric = (label:string,value:string,onChange:(v:string)=>void,step:string='any',disabled=false)=>
    <label key={label} className="block">{label}<input className="mt-1 block w-full rounded border p-2" type="number" min="0" step={step} required value={value}
      disabled={disabled} onChange={e=>{invalidate();onChange(e.target.value);}} /></label>;
  const cashRows = results?.flatMap((result,i)=>result.rows.map(r=>[alternatives[i],r.month,r.investment,r.sale,r.loan,r.operating,r.interest,r.repayment,r.balance,r.project,r.equity]));
  return <div className="space-y-4">
    <p>Horizonte de 36 meses en {currency}. Ambas alternativas cubren la misma utilización. El modelo compara egresos antes de impuestos e ingresos comunes. El saldo del préstamo se liquida al vender en el mes 36.</p>
    <form className="space-y-4" onSubmit={e=>{e.preventDefault();try {inputs.forEach(input=>replacementModel(commonInput,input));setShown(true);setError('');}
      catch(e){setError(e instanceof Error ? e.message : 'Revisa los supuestos.');}}}>
      <label className="block">Fuente y fecha de los supuestos<input className="mt-1 w-full rounded border p-2" required value={source} onChange={e=>{invalidate();setSource(e.target.value);}} /></label>
      <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="font-semibold">Supuestos comunes</legend>
        <label>Unidad de uso<select className="mt-1 block rounded border p-2" value={unit} onChange={e=>{invalidate();setUnit(e.target.value);}}>
          <option value="h">Horas</option><option value="km">Kilómetros</option></select></label>
        {(Object.keys(commonFields) as (keyof typeof commonFields)[]).map(k=>numeric(commonFields[k],common[k],v=>setCommon({...common,[k]:v}),k==='termMonths' ? '1':'any'))}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">{[keep,replace].map((option,i)=><fieldset key={i} className="space-y-2 rounded border p-3"><legend className="px-1 font-semibold">{alternatives[i]}</legend>
        {(Object.keys(optionFields) as (keyof typeof optionFields)[]).map(k=>numeric(optionFields[k],option[k],v=>(i===0 ? setKeep:setReplace)({...option,[k]:v}),k==='variableCost' ? 'any':'0.01',i===0 && k==='saleToday'))}
      </fieldset>)}</div>
      <button className="rounded bg-brand-600 px-3 py-2 text-white">Comparar flujos</button>
      {error && <p role="alert">{error}</p>}
    </form>
    {results && cashRows && <>
      <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr><th>Alternativa</th><th>VAN sin deuda</th><th>VAN de caja</th><th>Flujo neto de caja</th><th>Interés pagado</th></tr></thead>
        <tbody>{results.map((r,i)=><tr key={i}><th>{alternatives[i]}</th>{[r.projectNpv,r.equityNpv,r.totalCash,r.totalInterest].map((v,j)=><td key={j}>{fmt(v)}</td>)}</tr>)}</tbody></table></div>
      <p>Diferencia de VAN de caja al reemplazar · {fmt(results[1].equityNpv-results[0].equityNpv)}</p>
      <button className="rounded border px-3 py-2" onClick={()=>{
        const metadata = ['Proyecto','Activo','Moneda','Unidad','Fuente',...Object.values(commonFields),...Object.values(optionFields)];
        exportRowsToCsv('reemplazo_' + vehicle.code + '_36m.csv',[...metadata,...headers],cashRows.map(row=>[
          project,vehicle.code,currency,unit,source,...Object.values(common),...Object.values(row[0]===alternatives[0]?keep:replace),...row]));
      }}>Exportar supuestos y flujos</button>
      <details><summary className="cursor-pointer">Detalle mensual de caja</summary><div className="overflow-x-auto"><table className="w-full text-right">
        <thead><tr>{headers.map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{cashRows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j} className="p-1">{typeof v==='number' && j>1 ? fmt(v):v}</td>)}</tr>)}</tbody>
      </table></div></details>
    </>}
  </div>;
}
export function ReplacementAnalysis({vehicles,currency,project}:{vehicles:Vehicle[];currency:'USD'|'MXN';project:string}) {
  const [selected,setSelected]=useState('');
  const vehicle=vehicles.find(v=>v.id===selected) || vehicles[0];
  return <section className="space-y-3 rounded-lg border bg-white p-4 text-sm"><h2 className="font-semibold">Conservar o reemplazar · 36 meses</h2>
    <label className="block">Activo<select className="ml-2 rounded border p-2" value={vehicle?.id || ''} onChange={e=>setSelected(e.target.value)}>{vehicles.map(v=><option key={v.id} value={v.id}>{v.code} · {v.name}</option>)}</select></label>
    {vehicle ? <AnalysisForm key={project+'-'+vehicle.id} project={project} vehicle={vehicle} currency={currency}/> : <p>Sin activos en el filtro seleccionado.</p>}
  </section>;
}
