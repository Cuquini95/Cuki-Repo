import type { FleetState } from '../types/fleet';
import { getPartWarehouseStocks, sumWarehouseStocks } from './format';
import { reservedStock } from './stockReservations';

type Actor = { id: string; name: string; mayApprove: boolean };
export type CountAction =
  | { type: 'open'; id: string; warehouse: string; partIds: string[] }
  | { type: 'count' | 'recount'; id: string; values: Record<string, number> }
  | { type: 'approve'; id: string };
export type CycleRound = {
  id: string; projectId: string; warehouse: string; status: 'Conteo' | 'Reconteo' | 'Por aprobar' | 'Contabilizada';
  openedBy: string; openedAt: string; countedBy?: string; countedAt?: string; recountedBy?: string; recountedAt?: string;
  approvedBy?: string; approvedName?: string; approvedAt?: string;
  lines: { partId: string; expected: number; counted?: number; recounted?: number }[];
};

export function applyCycleCount(state: FleetState, action: CountAction, actor: Actor, at: string): FleetState {
  if (!actor.id) throw Error('Inicia sesión para registrar la ronda.');
  const rounds = state.cycleCounts ?? [];
  const round = rounds.find(r => r.id === action.id && r.projectId === state.settings.activeProjectId);
  if (action.type === 'open') {
    if (round || !action.id || !action.warehouse.trim() || !action.partIds.length || new Set(action.partIds).size !== action.partIds.length) throw Error('Revisa las piezas y la bodega de la ronda.');
    const lines = action.partIds.map(partId => {
      const p = state.parts.find(part => part.id === partId);
      if (!p) throw Error('La pieza ya no está en el catálogo.');
      return {partId, expected:getPartWarehouseStocks(p)[action.warehouse] ?? 0};
    });
    return {...state,cycleCounts:[{id:action.id,projectId:state.settings.activeProjectId,warehouse:action.warehouse,
      status:'Conteo',openedBy:actor.id,openedAt:at,lines},...rounds]};
  }
  if (!round) throw Error('Ronda no encontrada.');
  if (action.type === 'count' || action.type === 'recount') {
    const recount = action.type === 'recount';
    if (round.status !== (recount ? 'Reconteo' : 'Conteo')) throw Error('La etapa cambió. Actualiza la ronda.');
    const required = round.lines.filter(line => !recount || line.counted !== line.expected);
    if (Object.keys(action.values).length !== required.length || required.some(line => !Number.isFinite(action.values[line.partId]) || action.values[line.partId] < 0)) throw Error('Registra todas las cantidades.');
    if (recount && required.some(line => action.values[line.partId] !== line.counted)) throw Error('El reconteo difiere del primer conteo. Verifica físicamente las piezas.');
    const lines = round.lines.map(line => !(line.partId in action.values) ? line : {...line,[recount ? 'recounted' : 'counted']:action.values[line.partId]});
    const next: CycleRound = {...round, lines, status: !recount && lines.some(l => l.counted !== l.expected) ? 'Reconteo' : 'Por aprobar',
      ...(recount ? {recountedBy:actor.id,recountedAt:at} : {countedBy:actor.id,countedAt:at})};
    return {...state,cycleCounts:rounds.map(r=>r===round ? next : r)};
  }
  if (!actor.mayApprove || [round.countedBy,round.recountedBy].includes(actor.id)) throw Error('Se requiere la aprobación de otra cuenta de Gerencia.');
  if (round.status === 'Contabilizada') return state;
  if (round.status !== 'Por aprobar') throw Error('La ronda requiere conteo y reconteo.');
  const moves: FleetState['stockMovements'] = [];
  const parts = [...state.parts];
  for (const line of round.lines) {
    const index = parts.findIndex(p => p.id === line.partId);
    if (index < 0) throw Error('El catálogo cambió. Abre una nueva ronda.');
    const p = parts[index]; const stocks = getPartWarehouseStocks(p);
    if ((stocks[round.warehouse] ?? 0) !== line.expected) throw Error('Cambió el saldo de ' + p.sku + '. Abre una nueva ronda.');
    if (typeof line.counted !== 'number') throw Error('Falta el conteo de ' + p.sku + '.');
    if (line.counted === line.expected) continue;
    if (line.recounted !== line.counted || line.counted < (reservedStock(state,p.id).get(round.warehouse) ?? 0)) throw Error('Revisa las reservas y el reconteo de ' + p.sku + '.');
    stocks[round.warehouse] = line.counted;
    const total = sumWarehouseStocks(stocks);
    parts[index] = {...p,warehouseStocks:stocks,quantityOnHand:total};
    moves.push({id:round.id + '/' + p.id,partId:p.id,warehouse:round.warehouse,date:at.slice(0,10),
      referenceCode:round.id,reason:'Variación de conteo cíclico aprobada',delta:line.counted-line.expected,resultingQty:total,performedBy:actor.name});
  }
  return {...state,parts,stockMovements:[...moves,...state.stockMovements],cycleCounts:rounds.map(r => r===round ?
    {...round,status:'Contabilizada',approvedBy:actor.id,approvedName:actor.name,approvedAt:at} : r)};
}
