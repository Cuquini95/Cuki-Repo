import type { Vehicle } from '../types/fleet';
import { formatCurrency } from './format';
import type { CostReport } from './vehicleCosts';

type Currency = 'USD' | 'MXN';
type Amounts = Pick<Vehicle, 'purchaseCost' | 'estimatedResaleValue'>;
type AmountResult = { ok: true; values: Amounts } | { ok: false; error: string };

const labels = { purchaseCost: 'Costo de adquisición', estimatedResaleValue: 'Valor residual estimado' };
const purchaseHeader = /^(?:(?:costo|valor|precio)(?: (?:de )?(?:compra|adquisicion))?|adquisicion|purchase ?(?:price|cost)|acquisition (?:price|cost)|cost)$/;
const resaleHeader = /^(?:(?:valor|precio) (?:de )?(?:residual|rescate|reventa)(?: estimado)?|(?:estimated ?)?resale ?value|(?:estimated )?residual value|salvage value)$/;

export function vehicleMoneyColumns(headers: string[]) {
  const find = (pattern: RegExp) => headers.findIndex((h) => pattern.test(h.replace(/ (usd|mxn)$/i, '')));
  return { purchaseCost: find(purchaseHeader), estimatedResaleValue: find(resaleHeader) };
}

export function validVehicleAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

export function formatVehicleAmount(value: unknown, currency: Currency) {
  return validVehicleAmount(value) ? formatCurrency(value, currency) : 'Sin dato';
}

// Only supplied amounts become properties. A blank import can safely merge with historical data.
export function vehicleMoneyInput(
  cells: { purchaseCost?: string; estimatedResaleValue?: string },
  currency: Currency,
  headers: { purchaseCost?: string; estimatedResaleValue?: string } = {},
): AmountResult {
  const values: Amounts = {};
  for (const field of ['purchaseCost', 'estimatedResaleValue'] as const) {
    const raw = cells[field]?.trim();
    if (!raw) continue;
    const tagged = raw.match(/^(?:(USD|MXN|US\$|MX\$|\$)\s*)?([\d.,]+)(?:\s*(USD|MXN))?$/i);
    const headerCurrency = headers[field]?.match(/\b(usd|mxn)$/i)?.[1];
    const code = (tag?: string) => tag?.toUpperCase().replace('US$', 'USD').replace('MX$', 'MXN');
    if ([headerCurrency, tagged?.[1], tagged?.[3]].some((tag) => tag && tag !== '$' && code(tag) !== currency)) {
      return { ok: false, error: `${labels[field]} debe estar en ${currency}.` };
    }
    const num = tagged?.[2] ?? '';
    let normalized: string;
    if (/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(num)) {
      normalized = num.replace(/,/g, '');
    } else if (/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(num)) {
      normalized = num.replace(/\./g, '').replace(',', '.');
    } else {
      return { ok: false, error: `${labels[field]} inválido. Ingresa un importe no negativo con hasta dos decimales.` };
    }
    const amount = Number(normalized);
    if (!validVehicleAmount(amount) || amount > Number.MAX_SAFE_INTEGER / 100) {
      return { ok: false, error: `${labels[field]} fuera de rango.` };
    }
    values[field] = amount;
  }
  return { ok: true, values };
}

export function vehicleLifecycle(
  vehicle: Pick<Vehicle, 'year' | 'horometerHrs' | 'purchaseCost' | 'estimatedResaleValue'>,
  report: Pick<CostReport, 'entries' | 'maintenanceCost' | 'recordedCount' | 'totalOperatingCost' | 'undatedRecords'>,
  currentYear: number, targetLifeYears: number, salvagePct: number,
) {
  const ageYears = Math.max(0, currentYear - vehicle.year);
  const cost = vehicle.purchaseCost;
  const hasBasis = validVehicleAmount(cost) && cost > 0;
  const residualAtEnd = validVehicleAmount(vehicle.estimatedResaleValue) ? vehicle.estimatedResaleValue :
    hasBasis ? cost * salvagePct / 100 : undefined;
  const estimatedResidual = hasBasis && residualAtEnd !== undefined
    ? cost + (residualAtEnd - cost) * Math.min(1, ageYears / targetLifeYears) : undefined;
  const hasMaintenance = report.entries.some((entry) => entry.category === 'maintenanceCost');
  const maintRatioPct = hasBasis && hasMaintenance && !report.undatedRecords
    ? report.maintenanceCost / cost * 100 : undefined;
  let recommendation = 'Datos insuficientes';
  if (maintRatioPct !== undefined) {
    if (ageYears >= targetLifeYears || maintRatioPct >= 35 || vehicle.horometerHrs >= 10000) recommendation = 'Reemplazar pronto';
    else if (ageYears >= targetLifeYears - 2 || maintRatioPct >= 18 || vehicle.horometerHrs >= 6500) recommendation = 'Evaluar renovación';
    else recommendation = 'Mantener';
  }
  return { ageYears, estimatedResidual, maintRatioPct, recommendation,
    operatingCost: report.recordedCount ? report.totalOperatingCost : undefined };
}
