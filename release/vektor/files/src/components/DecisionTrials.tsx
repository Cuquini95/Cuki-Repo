import {useState} from 'react';
import {freezeForecast,evaluateForecast,METHOD} from '../utils/decisionSupport/forecasts';
import {paperMetrics} from '../utils/decisionSupport/trials';

const secondaryBtn =
  'inline-flex min-h-9 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

export function downloadDecision(filename:string,value:unknown) {
  const uri=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=uri;a.download=filename;a.click();window.setTimeout(()=>URL.revokeObjectURL(uri),1000);
}
export function DecisionTrials({project}:{project:string}){
  const [frozen,setFrozen]=useState<ReturnType<typeof freezeForecast>>();
  const [receipt,setReceipt]=useState<{sha256:string;at:string}>();
  const [result,setResult]=useState<unknown>(),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function read(file:File|undefined,kind:'training'|'holdout'|'paper'){
    if(!file)return;
    setBusy(true);setError('');setResult(undefined);
    if(kind==='training'){setFrozen(undefined);setReceipt(undefined)}
    try{
      if(file.size>20*1024*1024)throw Error('Selecciona un expediente inferior a 20 MB.');
      const buffer=await file.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
      const data=JSON.parse(new TextDecoder().decode(buffer));
      if(kind==='training'){
        const method=freezeForecast(data,project);
        setFrozen(method);setReceipt({sha256:hash,at:new Date().toISOString()});
      } else if(kind==='holdout' && frozen && receipt) {
        setResult({method:frozen.method,training:receipt,holdoutSha256:hash,results:evaluateForecast(frozen,data)});
      } else if(kind==='paper'){
        if(data.project!==project)throw Error('El expediente corresponde a otro proyecto.');
        setResult({source:hash,results:paperMetrics(data.pages)});
      }
    }catch(e){setError(e instanceof Error?e.message:'Expediente inválido.')}finally{setBusy(false)}
  }
  const input=(label:string,kind:'training'|'holdout'|'paper',disabled=false)=>(
    <label className="block rounded-lg border border-slate-200 bg-white p-3 text-xs font-medium text-slate-700">
      {label}
      <input
        className="mt-1.5 block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-[#eef4ff] file:px-2.5 py-1 file:text-xs file:font-semibold file:text-[#163f92] hover:file:bg-[#dce8ff] disabled:opacity-50"
        aria-label={label}
        type="file"
        accept=".json"
        disabled={busy||disabled}
        onChange={e=>{const file=e.target.files?.[0];e.target.value='';void read(file,kind)}}
      />
    </label>
  );
  return (
    <div className="space-y-4 text-xs">
      <details className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
        <summary className="cursor-pointer font-semibold text-slate-900">Formato de los expedientes</summary>
        <p className="mt-2 text-slate-600">Descarga el esquema con los campos, unidades y fechas que requiere cada ensayo.</p>
        <a className="mt-2 inline-block font-semibold text-[#1b4fb6] hover:underline" href="/decision-trials-format.json" download>
          Descargar formato JSON
        </a>
      </details>

      <p className="leading-relaxed text-slate-600">
        Condición usa el umbral de mayor F1 del entrenamiento. Demanda usa la media diaria histórica. Ambas políticas de inventario revisan cada día, con el mismo lote, plazo y existencias iniciales. Los faltantes son ventas o consumos perdidos. El capital es el costo de existencias al cierre diario, promediado sobre el trimestre.
      </p>

      <div className="grid gap-3">
        {input('1. Cargar y congelar entrenamiento','training')}
        {frozen&&receipt&&(
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#b9d2ff] bg-[#eef4ff] px-3.5 py-2.5 text-[#163f92]">
            <p className="font-medium">
              Congelado · {METHOD} · corte <span className="font-mono">{frozen.cutoff}</span> · {frozen.trainingIds.length} episodios · {frozen.stock.length} SKU
            </p>
            <button type="button" className={secondaryBtn} onClick={()=>downloadDecision('metodo-congelado.json',{...receipt,frozen})}>
              Descargar método y huella
            </button>
          </div>
        )}
        {input('2. Evaluar período reservado','holdout',!frozen)}
        {input('Evaluar páginas de inspección con doble anotación','paper')}
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-700">{error}</p>}

      {result!==undefined&&(
        <div className="space-y-2">
          <button type="button" className={secondaryBtn} onClick={()=>downloadDecision('resultado-ensayo.json',result)}>
            Descargar resultados por caso
          </button>
          <pre className="max-h-72 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
            {JSON.stringify(result,null,2)}
          </pre>
        </div>
      )}
    </div>
  );
}
