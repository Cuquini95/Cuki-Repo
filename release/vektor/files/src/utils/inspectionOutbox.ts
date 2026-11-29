import type { SubmitInspectionInput } from '../store/inspections';
import type { FleetState } from '../types/fleet';
import { deviceEntries, writeDeviceRecord } from './deviceRecords';

export const outboxPrefix=(project:string,user:string)=>'inspection-outbox/'+project+'/'+user+'/';
export const catalogKey=(project:string,user:string)=>'inspection-catalog/'+project+'/'+user;
export const activeCatalogKey=(user:string)=>'inspection-project/'+user;
export const localDraftKey=(project:string,user:string)=>'inspection-field-draft/'+project+'/'+user;
export const receiptKey=(project:string,user:string,request:string)=>'inspection-receipt/'+project+'/'+user+'/'+request;
export type OfflineCatalog = ReturnType<typeof offlineCatalog>;
export function offlineCatalog(state:FleetState) {
  const vehicles=state.vehicles.filter(v=>v.status!=='Vendido' && (!v.projectId || v.projectId===state.settings.activeProjectId)).map(v=>({
    id:v.id,code:v.code,type:v.type,runningGear:v.runningGear,name:v.name,meterMode:v.meterMode,odometerKm:v.odometerKm,
    horometerHrs:v.horometerHrs,meterMissing:v.meterMissing,
  }));
  return {vehicles,forms:state.inspectionForms.filter(f=>f.active),operators:state.contacts.filter(c=>c.active!==false && ['Operador','Supervisor'].includes(c.role)).map(c=>({id:c.id,name:c.name})),
    updatedAt:new Date().toISOString()};
}
export async function enqueueInspection(project:string,user:string,input:SubmitInspectionInput) {
  await writeDeviceRecord(outboxPrefix(project,user)+input.requestId,input);
}

export interface InspectionReceipt {requestId:string;inspectionId:string;code:string}
export async function flushInspections(project:string,user:string,send:(input:SubmitInspectionInput)=>Promise<InspectionReceipt>) {
  const confirmed:InspectionReceipt[]=[], errors:string[]=[];
  const entries=await deviceEntries<SubmitInspectionInput>(outboxPrefix(project,user));
  for (const [key,input] of entries) {
    try {
      const receipt=await send(input);
      if(receipt?.requestId !== input.requestId || !receipt.inspectionId || !receipt.code) throw Error('Sin comprobante del servidor.');
      await writeDeviceRecord(receiptKey(project,user,input.requestId),receipt);
      await writeDeviceRecord(key,undefined);
      confirmed.push(receipt);
    } catch(e) { errors.push(input.requestId+' · '+(e instanceof Error ? e.message : 'Reintento pendiente')); }
  }
  return {confirmed,errors};
}
