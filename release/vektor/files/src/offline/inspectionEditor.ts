import { availableForm, isWeeklyPaper } from '../data/weeklyInspections';
import { dedicatedInspection } from '../utils/dedicatedInspection';
import { checklistResults } from '../utils/inspectionPaper/grading';
import { checklistRevision, matchesSheet, pages, sheetVersion } from '../utils/inspectionPaper/layout';
import { photoCanvas, readChecklist } from '../utils/inspectionPaper/scan';
import { inspectionShiftAt } from '../utils/inspectionSchedule';
import { deviceRecord, writeDeviceRecord } from '../utils/deviceRecords';
import { activeCatalogKey, catalogKey, enqueueInspection, localDraftKey, type OfflineCatalog } from '../utils/inspectionOutbox';
import type { FileAttachment, InspectionResponseItem, Vehicle } from '../types/fleet';
import type { SubmitInspectionInput } from '../store/inspections';

type Draft = { id:string; started:string; asset:string; form:string; operator:string; signature:string; notes:string;
  hours:string; distance:string; reviewed:boolean; attachments:FileAttachment[]; answers:Record<string,InspectionResponseItem> };
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const field=(id:string)=>el<HTMLInputElement>(id);
const select=(id:string)=>el<HTMLSelectElement>(id);
const message=(s:string)=>{el('capture-status').textContent=s;};

async function open() {
  const session=JSON.parse(localStorage.getItem('vektor-supabase-pilot-auth') || 'null');
  const user=session?.user?.id;
  if (!user || !session.expires_at || Date.now()/1000>=session.expires_at) return;
  const project=await deviceRecord<string>(activeCatalogKey(user));
  if(!project) return;
  const catalog=await deviceRecord<OfflineCatalog>(catalogKey(project,user));
  if(!catalog?.vehicles.length) return;
  const key=localDraftKey(project,user);
  const fresh=():Draft=>({id:crypto.randomUUID(),started:new Date().toISOString(),asset:'',form:'',operator:'',signature:'',notes:'',
    hours:'',distance:'',reviewed:false,attachments:[],answers:{}});
  let draft=await deviceRecord<Draft>(key) || fresh();
  let writing:Promise<void>=Promise.resolve(), busy=false;
  function save() {
    const copy=structuredClone(draft);
    writing=writing.catch(()=>{}).then(()=>writeDeviceRecord(key,copy));
    void writing.catch(()=>message('Fallo de almacenamiento. Mantén la pantalla abierta.'));
  }
  const vehicle=()=>catalog!.vehicles.find(v=>v.id===draft.asset) as Vehicle | undefined;
  const form=()=>{
    const v=vehicle(), f=catalog!.forms.find(f=>f.id===draft.form);
    return v && f ? dedicatedInspection(f,v) : undefined;
  };
  const options=(id:string,values:{id:string;name:string}[],value:string)=>{
    const node=select(id);node.replaceChildren(new Option('Seleccionar',''));
    for(const v of values)node.add(new Option(v.name,v.id));
    node.value=value;
  };
  function draw() {
    const v=vehicle(), f=form();
    options('field-asset',catalog!.vehicles.map(v=>({id:v.id,name:v.code+' · '+v.name})),draft.asset);
    options('field-form',catalog!.forms.filter(f=>v && availableForm(f,v.type)),draft.form);
    options('field-operator',catalog!.operators,draft.operator);
    for(const k of ['signature','notes','hours','distance'] as const)field('field-'+k).value=draft[k];
    field('field-hours').disabled=!v || v.meterMode==='odometro';
    field('field-distance').disabled=!v || v.meterMode==='horometro';
    field('field-reviewed').checked=draft.reviewed;
    const box=el('field-answers');box.replaceChildren();
    const photos=el('field-photos');photos.replaceChildren();
    if(!f || !v) return;
    for(const sheet of draft.attachments){
      const img=document.createElement('img');img.alt='Hoja '+((sheet.sheetPage||0)+1);img.src=sheet.dataUrl!;photos.append(img);
    }
    const revision=checklistRevision(draft.attachments[0]?.sheetVersion,v,f);
    for(const item of f.items){
      const label=document.createElement('label');label.textContent=item.label;
      const answer=document.createElement('select');answer.add(new Option('Por responder',''));
      for(const option of checklistResults(revision,isWeeklyPaper(f))) answer.add(new Option(option,option));
      const note=document.createElement('input');note.placeholder='Ubicación o detalle';note.setAttribute('aria-label','Detalle de '+item.label);
      answer.value=draft.answers[item.id]?.result || '';note.value=draft.answers[item.id]?.note || '';
      const update=()=>{
        if(answer.value) draft.answers[item.id]={itemId:item.id,label:item.label,result:answer.value as InspectionResponseItem['result'],note:note.value};
        else delete draft.answers[item.id];
        draft.reviewed=false;field('field-reviewed').checked=false;save();
      };
      answer.onchange=update;note.oninput=update;label.append(answer);box.append(label,note);
    }
  }
  select('field-asset').onchange=()=>{
    const asset=select('field-asset').value;
    draft={...fresh(),asset};const v=vehicle();
    draft.distance=v?.meterMode==='horometro' ? '0' : String(v?.odometerKm ?? '');
    draft.hours=!v || v.meterMode==='odometro' || v.meterMissing?.horometerHrs ? '' : String(v.horometerHrs);
    draw();save();
  };
  select('field-form').onchange=()=>{draft.form=select('field-form').value;draft.attachments=[];draft.answers={};draft.reviewed=false;draw();save();};
  select('field-operator').onchange=()=>{draft.operator=select('field-operator').value;draft.signature='';field('field-signature').value='';save();};
  for(const k of ['signature','notes','hours','distance'] as const)field('field-'+k).oninput=()=>{draft[k]=field('field-'+k).value;save();};
  field('field-reviewed').onchange=()=>{draft.reviewed=field('field-reviewed').checked;save();};
  field('field-photo').onchange=async()=>{
    const file=field('field-photo').files?.[0],v=vehicle(),f=form(),request=draft.id;
    if(!file || !v || !f){message('Selecciona el equipo y el formulario.');return;}
    busy=true;field('field-send').disabled=true;
    try {
      const {image,dataUrl}=await photoCanvas(file), read=await readChecklist(image,v,f);
      if(request!==draft.id || f.id!==draft.form)return;
      const now=new Date();
      draft.attachments=[...draft.attachments.filter(a=>a.sheetPage!==read.page),{id:crypto.randomUUID(),name:file.name,kind:'photo',sizeBytes:file.size,mimeType:file.type,
        uploadedAt:inspectionShiftAt(now).date,evidenceRole:'checklist',sheetVersion:sheetVersion(v,f,read.revision),sheetPage:read.page,dataUrl}];
      for(const item of f.items){
        const a=read.answers[item.id];
        if(a?.result) draft.answers[item.id]={itemId:item.id,label:item.label,result:a.result,note:a.note};
        else if(a) delete draft.answers[item.id];
      }
      draft.reviewed=false;draw();save();message('Hoja '+(read.page+1)+' de '+pages(f)+' guardada. Revisa los puntos antes de firmar.');
    } catch(e){message(e instanceof Error?e.message:'Hoja ilegible.');}
    finally {busy=false;field('field-send').disabled=false;field('field-photo').value='';}
  };
  el<HTMLFormElement>('field-capture').onsubmit=async event=>{
    event.preventDefault();if(busy)return;
    const v=vehicle(),f=form(),op=catalog.operators.find(o=>o.id===draft.operator);
    const normalize=(s:string)=>s.trim().replace(/\s+/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
    if(!v || !f || !op || normalize(op.name)!==normalize(draft.signature)){message('Selecciona equipo, formulario e inspector y firma con su nombre.');return;}
    if(!draft.reviewed || draft.attachments.length!==pages(f) || draft.attachments.some(a=>!matchesSheet(a.sheetVersion,v,f)) ||
       f.items.some(i=>!draft.answers[i.id]?.result) || Object.values(draft.answers).some(a=>a.result==='Desgaste' && !a.note?.trim())){
      message('Completa y revisa cada hoja y punto. Describe la ubicación de cada desgaste.');return;
    }
    const input:SubmitInspectionInput={requestId:draft.id,startedAt:draft.started,expectedShift:inspectionShiftAt(new Date(draft.started)).shift,
      expectedOperationalDate:inspectionShiftAt(new Date(draft.started)).operationalDate,formId:f.id,paperReviewed:true,vehicleId:v.id,
      operatorId:op.id,odometerKm:Number(draft.distance),horometerHrs:draft.hours===''?undefined:Number(draft.hours),items:Object.values(draft.answers),
      notes:draft.notes.trim() || undefined,inspectorSignature:draft.signature.trim(),attachments:draft.attachments,observedAt:new Date().toISOString()};
    busy=true;field('field-send').disabled=true;
    try {
      await writing;await enqueueInspection(project,user,input);
      await writeDeviceRecord(key,undefined);
      message('Pendiente de sincronizar · '+draft.id);draft=fresh();draw();
    } catch{message('No se confirmó el guardado local. Conserva esta pantalla abierta.');}
    finally{busy=false;field('field-send').disabled=false;}
  };
  el('field-capture').hidden=false;draw();
}
void open().catch(()=>message('No se pudo abrir el catálogo de inspecciones de este dispositivo.'));
