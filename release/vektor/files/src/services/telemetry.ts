import type { FleetState, MeterReading, TelemetryEvent } from '../types/fleet';

export interface TelemetrySource {
  sourceId: string;
  projectId: string;
  bindings: Record<string, string>;
}

export type FeedReading = Pick<TelemetryEvent, 'eventId' | 'externalAssetId' | 'recordedAt' | 'horometerHrs' | 'latitude' | 'longitude'>;

function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value && value.length <= 200;
}

function numberBetween(value: unknown, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

export function ingestTelemetry(state: FleetState, source: TelemetrySource, rows: FeedReading[], receivedAt: string) {
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) throw Error('Se requiere un lote de 1 a 500 eventos.');
  const events = new Map((state.telemetryEvents || []).map(event => [event.id, event]));
  const vehicles = new Map(state.vehicles.map(vehicle => [vehicle.id, vehicle]));
  const hours: MeterReading[] = [];
  const additions: TelemetryEvent[] = [];
  for (const row of rows) {
    if (!row || !id(row.eventId) || !id(row.externalAssetId) || !Object.hasOwn(source.bindings,row.externalAssetId)) throw Error('Equipo o folio de origen desconocido.');
    const vehicle = vehicles.get(source.bindings[row.externalAssetId]);
    if (!vehicle || (vehicle.projectId && vehicle.projectId !== source.projectId)) throw Error('Equipo fuera del proyecto autorizado.');
    if (typeof row.recordedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(row.recordedAt) ||
        !Number.isFinite(Date.parse(row.recordedAt)) || Date.parse(row.recordedAt) > Date.parse(receivedAt)) throw Error('Hora de origen inválida.');
    const hasHours = row.horometerHrs !== undefined;
    const hasPosition = row.latitude !== undefined || row.longitude !== undefined;
    if (!hasHours && !hasPosition || hasHours && (!numberBetween(row.horometerHrs,0,Number.MAX_SAFE_INTEGER) || vehicle.meterMode === 'odometro') ||
        hasPosition && (!numberBetween(row.latitude,-90,90) || !numberBetween(row.longitude,-180,180))) throw Error('La lectura o las coordenadas no son válidas.');
    const eventId = JSON.stringify([source.projectId,source.sourceId,row.externalAssetId,row.eventId]);
    const recordedAt = new Date(row.recordedAt).toISOString();
    const prior = events.get(eventId);
    if (prior) {
      if (prior.vehicleId !== vehicle.id || prior.recordedAt !== recordedAt || prior.horometerHrs !== row.horometerHrs ||
          prior.latitude !== row.latitude || prior.longitude !== row.longitude) throw Error('El folio ya existe con otro contenido.');
      continue;
    }
    const event: TelemetryEvent = { id:eventId, sourceId:source.sourceId, externalAssetId:row.externalAssetId,
      eventId:row.eventId, projectId:source.projectId, vehicleId:vehicle.id, recordedAt, receivedAt,
      ...(hasHours ? {horometerHrs:row.horometerHrs} : {}), ...(hasPosition ? {latitude:row.latitude, longitude:row.longitude} : {}) };
    additions.push(event);
    events.set(eventId,event);
    if (hasHours) {
      const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: state.settings.timezone || 'America/Panama',
        year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(recordedAt));
      hours.push({ id:'telemetry-'+eventId, vehicleId:vehicle.id, date:calendar, recordedAt, valueHrs:row.horometerHrs,
        source:'Telemática', recordedBy:source.sourceId, referenceId:eventId });
      // Preserve a newer manual or shift meter when the feed backfills older readings.
      if (vehicle.meterMissing?.horometerHrs || row.horometerHrs! >= vehicle.horometerHrs) {
        vehicles.set(vehicle.id,{...vehicle, horometerHrs:row.horometerHrs!, meterMissing:{...vehicle.meterMissing,horometerHrs:false}});
      }
    }
  }
  return { state: additions.length ? {...state, telemetryEvents:[...(state.telemetryEvents || []),...additions],
    vehicles:[...vehicles.values()], meterReadings:[...hours.reverse(),...state.meterReadings]} : state,
    accepted:additions.length, duplicates:rows.length-additions.length };
}

export function lastPositions(events: readonly TelemetryEvent[], projectId: string) {
  const latest = new Map<string,TelemetryEvent>();
  for (const event of events) {
    if (event.projectId !== projectId || !numberBetween(event.latitude,-90,90) || !numberBetween(event.longitude,-180,180)) continue;
    const prior = latest.get(event.vehicleId);
    if (!prior || event.recordedAt > prior.recordedAt || (event.recordedAt === prior.recordedAt && event.id > prior.id)) latest.set(event.vehicleId,event);
  }
  return latest;
}

export function positionAge(recordedAt: string, now: number) {
  const seconds = Math.floor((now-Date.parse(recordedAt))/1000);
  if (!Number.isFinite(seconds) || seconds < 0) return 'Revisar hora';
  if (seconds < 60) return seconds+' s';
  const minutes = Math.floor(seconds/60);
  if (minutes < 60) return minutes+' min';
  const hours = Math.floor(minutes/60);
  if (hours < 24) return hours+' h '+minutes%60+' min';
  return Math.floor(hours/24)+' d '+hours%24+' h';
}
