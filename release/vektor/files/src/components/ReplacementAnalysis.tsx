import { useState } from 'react';
import type { Vehicle } from '../types/fleet';
import { exportRowsToCsv, formatCurrency } from '../utils/format';
import { replacementModel, type ReplacementAssumptions, type ReplacementOption } from '../utils/replacementModel';

const commonFields = {usePerMonth:'Utilización mensual',annualDiscountPct:'Descuento efectivo anual (%)',annualLoanPct:'Interés nominal anual (%)',termMonths:'Plazo del crédito (meses)'};
const optionFields = {investment:'Inversión inicial o reparación',saleToday:'Venta neta del activo actual al inicio',principal:'Crédito desembolsado al inicio',variableCost:'Costo variable por unidad de uso',fixedMonthly:'Costo fijo mensual',residual:'Venta residual neta al mes 36'};
const emptyCommon = {usePerMonth:'',annualDiscountPct:'',annualLoanPct:'',termMonths:''};
const emptyOption = {investment:'',saleToday:'',principal:'',variableCost:'',fixedMonthly:'',residual:''};
const inputClass =
  'mt-1 block h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-[#215acb] focus:outline-none focus:ring-2 focus:ring-[#215acb]/20 disabled:bg-slate-100 disabled:text-slate-500';
const primaryBtn =
  'inline-flex min-h-10 items-center justify-center rounded-lg bg-[#215acb] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1b4fb6] disabled:cursor-not-allowed disabled:bg-slate-300';
const secondaryBtn =
  'inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50';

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
  const numeric = (label:string,value:string,onChange:(v:string)=>void,step:string='any',disabled=false)=>(
    <label key={label} className="block text-xs font-medium text-slate-700">
      {label}
      <input
        className={`${inputClass} font-mono`}
        type="number"
        min="0"
        step={step}
        required
        value={value}
        disabled={disabled}
        onChange={e=>{invalidate();onChange(e.target.value);}}
      />
    </label>
  );
  const cashRows = results?.flatMap((result,i)=>result.rows.map(r=>[alternatives[i],r.month,r.investment,r.sale,r.loan,r.operating,r.interest,r.repayment,r.balance,r.project,r.equity]));
  return (
    <div className="space-y-5 text-xs">
      <p className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 leading-relaxed text-slate-600">
        Horizonte de 36 meses en <span className="font-semibold text-slate-900">{currency}</span>. Ambas alternativas cubren la misma utilización. El modelo compara egresos antes de impuestos e ingresos comunes. El saldo del préstamo se liquida al vender en el mes 36.
      </p>
      <form
        className="space-y-4"
        onSubmit={e=>{
          e.preventDefault();
          try {inputs.forEach(input=>replacementModel(commonInput,input));setShown(true);setError('');}
          catch(e){setError(e instanceof Error ? e.message : 'Revisa los supuestos.');}
        }}
      >
        <label className="block font-medium text-slate-700">
          Fuente y fecha de los supuestos
          <input className={inputClass} required value={source} onChange={e=>{invalidate();setSource(e.target.value);}} />
        </label>
        <fieldset className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/40 p-4 sm:grid-cols-3">
          <legend className="px-1 text-xs font-semibold text-slate-900">Supuestos comunes</legend>
          <label className="block font-medium text-slate-700">
            Unidad de uso
            <select className={inputClass} value={unit} onChange={e=>{invalidate();setUnit(e.target.value);}}>
              <option value="h">Horas</option>
              <option value="km">Kilómetros</option>
            </select>
          </label>
          {(Object.keys(commonFields) as (keyof typeof commonFields)[]).map(k=>numeric(commonFields[k],common[k],v=>setCommon({...common,[k]:v}),k==='termMonths' ? '1':'any'))}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          {[keep,replace].map((option,i)=>(
            <fieldset key={i} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
              <legend className="px-1.5 text-xs font-semibold text-[#163f92]">{alternatives[i]}</legend>
              {(Object.keys(optionFields) as (keyof typeof optionFields)[]).map(k=>numeric(optionFields[k],option[k],v=>(i===0 ? setKeep:setReplace)({...option,[k]:v}),k==='variableCost' ? 'any':'0.01',i===0 && k==='saleToday'))}
            </fieldset>
          ))}
        </div>
        <button type="submit" className={primaryBtn}>Comparar flujos</button>
        {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-700">{error}</p>}
      </form>
      {results && cashRows && (
        <div className="space-y-4 border-t border-slate-200 pt-4">
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th scope="col" className="px-3.5 py-2.5 font-semibold">Alternativa</th>
                  <th scope="col" className="px-3.5 py-2.5 text-right font-semibold">VAN sin deuda</th>
                  <th scope="col" className="px-3.5 py-2.5 text-right font-semibold">VAN de caja</th>
                  <th scope="col" className="px-3.5 py-2.5 text-right font-semibold">Flujo neto de caja</th>
                  <th scope="col" className="px-3.5 py-2.5 text-right font-semibold">Interés pagado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {results.map((r,i)=>(
                  <tr key={i} className="hover:bg-slate-50/70">
                    <th scope="row" className="px-3.5 py-2.5 font-semibold text-slate-900">{alternatives[i]}</th>
                    {[r.projectNpv,r.equityNpv,r.totalCash,r.totalInterest].map((v,j)=>(
                      <td key={j} className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-800">{fmt(v)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#b9d2ff] bg-[#eef4ff] px-4 py-3 text-[#163f92]">
            <p className="font-semibold">
              Diferencia de VAN de caja al reemplazar · <span className="font-mono tabular-nums">{fmt(results[1].equityNpv-results[0].equityNpv)}</span>
            </p>
            <button
              type="button"
              className={secondaryBtn}
              onClick={()=>{
                const metadata = ['Proyecto','Activo','Moneda','Unidad','Fuente',...Object.values(commonFields),...Object.values(optionFields)];
                exportRowsToCsv('reemplazo_' + vehicle.code + '_36m.csv',[...metadata,...headers],cashRows.map(row=>[
                  project,vehicle.code,currency,unit,source,...Object.values(common),...Object.values(row[0]===alternatives[0]?keep:replace),...row]));
              }}
            >
              Exportar supuestos y flujos
            </button>
          </div>
          <details className="rounded-lg border border-slate-200 bg-white p-3.5">
            <summary className="cursor-pointer font-semibold text-slate-900">Detalle mensual de caja</summary>
            <div className="mt-3 overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full border-collapse text-right font-mono text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-sans text-slate-600">
                    {headers.map(h=><th key={h} scope="col" className="p-2 font-semibold">{h}</th>)}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cashRows.map((r,i)=>(
                    <tr key={i} className="hover:bg-slate-50/70">
                      {r.map((v,j)=><td key={j} className="p-1.5 text-slate-800">{typeof v==='number' && j>1 ? fmt(v):v}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
export function ReplacementAnalysis({vehicles,currency,project}:{vehicles:Vehicle[];currency:'USD'|'MXN';project:string}) {
  const [selected,setSelected]=useState('');
  const vehicle=vehicles.find(v=>v.id===selected) || vehicles[0];
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 text-sm shadow-xs">
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold tracking-tight text-slate-900">Conservar o reemplazar · 36 meses</h2>
          <p className="mt-0.5 text-xs text-slate-500">Comparativo financiero por activo en {currency}.</p>
        </div>
        <label className="block text-xs font-medium text-slate-700 sm:min-w-72">
          Activo
          <select className={inputClass} value={vehicle?.id || ''} onChange={e=>setSelected(e.target.value)}>
            {vehicles.map(v=><option key={v.id} value={v.id}>{v.code} · {v.name}</option>)}
          </select>
        </label>
      </div>
      {vehicle ? <AnalysisForm key={project+'-'+vehicle.id} project={project} vehicle={vehicle} currency={currency}/> : <p className="text-xs text-slate-500">Sin activos en el filtro seleccionado.</p>}
    </section>
  );
}
