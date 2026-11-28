import { applySubmitInspection, type SubmitInspectionInput } from '../store/inspections';
import type { FleetState } from '../types/fleet';
import { weeklyForms } from '../data/weeklyInspections';
import { ingestTelemetry, type FeedReading, type TelemetrySource } from './telemetry';

export type CaptureCommand =
  | { kind:'telemetry'; projectId:string; rows:FeedReading[] }
  | { kind:'inspection'; projectId:string; input:SubmitInspectionInput };
export type Grant = { kind:'telemetry'; source:TelemetrySource } | { kind:'inspection'; name:string; role:string };
export type CaptureReceipt = { accepted:number; duplicates:number } | { requestId:string; inspectionId:string; code:string };
export interface CaptureStorage {
  grant(project:string, user:string, kind:CaptureCommand['kind']): Promise<Grant | null>;
  read(project:string):Promise<{state:FleetState;revision:number}>;
  commit(project:string, user:string, grant:Grant, expected:number, next:FleetState):Promise<boolean>;
}
export class CaptureError extends Error {
  constructor(message:string, readonly status:number) { super(message); }
}

export async function captureCommand(storage:CaptureStorage, user:string, command:CaptureCommand, now=new Date()) {
  if (!command || !['telemetry','inspection'].includes(command.kind) || !/^[a-zA-Z0-9_-]{1,100}$/.test(command.projectId)) throw new CaptureError('Solicitud inválida.',400);
  const project = command.projectId;
  for (let attempt=0; attempt<5; attempt++) {
    const grant = await storage.grant(project,user,command.kind);
    if (!grant || grant.kind !== command.kind) throw new CaptureError('Sin autorización para registrar en este proyecto.',403);
    const {state,revision} = await storage.read(project);
    let next:FleetState, receipt:CaptureReceipt;
    if (command.kind === 'telemetry' && grant.kind === 'telemetry') {
      if (grant.source.projectId !== project) throw new CaptureError('Fuente fuera de proyecto.',403);
      try {
        const change = ingestTelemetry(state,grant.source,command.rows,now.toISOString());
        next = change.state;
        receipt = { accepted:change.accepted, duplicates:change.duplicates };
      } catch (e) { throw new CaptureError(e instanceof Error ? e.message : 'Lecturas inválidas.',422); }
    } else if (command.kind === 'inspection' && grant.kind === 'inspection') {
      const input = command.input;
      if (!input || input.paperReviewed !== true || !Array.isArray(input.items) || !Array.isArray(input.attachments) ||
          !input.requestId || input.requestId.length > 120 || !input.startedAt || !Number.isFinite(Date.parse(input.startedAt)) ||
          !state.vehicles.some(v=>v.id===input.vehicleId && (!v.projectId || v.projectId===project))) throw new CaptureError('Inspección o activo inválido.',422);
      const existing = state.inspections.find(i=>i.requestId===input.requestId);
      if (existing?.submittedByUserId && existing.submittedByUserId !== user) throw new CaptureError('Folio registrado por otra cuenta.',409);
      const context = {...state, inspectionForms:[...state.inspectionForms,...weeklyForms.filter(f=>!state.inspectionForms.some(saved=>saved.id===f.id))]};
      const change = applySubmitInspection(context,input,now);
      if (!change.result.ok || !change.result.data) throw new CaptureError(change.result.error || 'No se pudo registrar la inspección.',422);
      const submission = change.result.data.submission;
      next = change.next === context ? state : {...change.next, inspections:change.next.inspections.map(i=>i.id===submission.id ? {...i, submittedByUserId:user} : i)};
      receipt = {requestId:input.requestId, inspectionId:submission.id, code:submission.code};
    } else throw new CaptureError('Tipo de captura inválido.',400);
    if (next === state || await storage.commit(project,user,grant,revision,next)) return receipt;
  }
  throw new CaptureError('La flota cambió. Reintenta con el mismo folio.',409);
}
