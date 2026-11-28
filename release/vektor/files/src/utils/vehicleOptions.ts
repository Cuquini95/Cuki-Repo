import type { FleetGroup, VehicleType, PmLevel } from '../types/fleet';

export const GROUPS: FleetGroup[] = [
  'TMF Panamá · Movimiento de Tierras',
  'Acarreo y Volquetes',
  'Taller y Soporte Técnico',
  'Supervisión HSE y Campo',
];

export const VEHICLE_TYPES: VehicleType[] = [
  'Excavadora',
  'Tractor / Buldócer',
  'Vibrocompactadora',
  'Camión Articulado',
  'Volquete 6x4',
  'Volquete 8x4',
  'Cargador Frontal',
  'Motoniveladora',
  'Tractocamión / Cabezal',
  'Cisterna de Diésel',
  'Criba Vibratoria',
  'Pickup 4x4',
];

export const PM_LEVELS: PmLevel[] = ['PM1 · 250h', 'PM2 · 500h', 'PM3 · 1000h', 'PM4 · 2000h'];
