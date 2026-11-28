import {useState} from 'react';
import {freezeForecast,evaluateForecast,METHOD} from '../utils/decisionSupport/forecasts';
import {paperMetrics} from '../utils/decisionSupport/trials';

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
  const input=(label:string,kind:'training'|'holdout'|'paper',disabled=false)=><label className="block">{label}<input className="mt-1 block max-w-full" aria-label={label} type="file" accept=".json" disabled={busy||disabled} onChange={e=>{const file=e.target.files?.[0];e.target.value='';void read(file,kind)}}/></label>;
  return <div className="space-y-3">
    <details><summary>Formato de los expedientes</summary><p>Descarga el esquema con los campos, unidades y fechas que requiere cada ensayo.</p><a className="underline" href="/decision-trials-format.json" download>Descargar formato JSON</a></details>
    <p>Condición usa el umbral de mayor F1 del entrenamiento. Demanda usa la media diaria histórica. Ambas políticas de inventario revisan cada día, con el mismo lote, plazo y existencias iniciales. Los faltantes son ventas o consumos perdidos. El capital es el costo de existencias al cierre diario, promediado sobre el trimestre.</p>
    {input('1. Cargar y congelar entrenamiento','training')}
    {frozen&&receipt&&<div><p>Congelado · {METHOD} · corte {frozen.cutoff} · {frozen.trainingIds.length} episodios · {frozen.stock.length} SKU</p><button className="underline" onClick={()=>downloadDecision('metodo-congelado.json',{...receipt,frozen})}>Descargar método y huella</button></div>}
    {input('2. Evaluar período reservado','holdout',!frozen)}
    {input('Evaluar páginas de inspección con doble anotación','paper')}
    {error&&<p role="alert">{error}</p>}
    {result!==undefined&&<><button className="underline" onClick={()=>downloadDecision('resultado-ensayo.json',result)}>Descargar resultados por caso</button><pre className="max-h-72 overflow-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify(result,null,2)}</pre></>}
  </div>
}
