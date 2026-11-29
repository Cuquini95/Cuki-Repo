import type { PurchaseOrder, PurchaseInvoiceEntry } from '../types/fleet';
import { computePurchaseOrderTotal, roundCurrency } from './format';

type Actor = { id: string; name: string };
const key = (name: string) => name.trim().normalize('NFKC').toLocaleLowerCase('es');
export const purchaseDraft = (po: PurchaseOrder) => ['Requisición','Cotizada','Devuelta para ajuste'].includes(po.status);

export function approvalProblem(po: PurchaseOrder, actor: Actor): string | undefined {
  if (!actor.id) return 'Inicia sesión para autorizar la compra.';
  if (!purchaseDraft(po) || po.approvedAt) return 'La orden ya fue revisada.';
  if (!po.requestedBy || (po.requestedById ? po.requestedById === actor.id : key(po.requestedBy) === key(actor.name))) {
    return 'La OC requiere la autorización de una cuenta distinta a la solicitante.';
  }
  if (po.vendorSource === 'manual') return 'Selecciona un proveedor del catálogo antes de aprobar.';
}

export type InvoiceInput = Pick<PurchaseInvoiceEntry, 'folio' | 'dueDate' | 'amount' | 'tax' | 'currency' | 'lines'>;

// Approval authorizes the recorded PO price and receipt quantity. No extra tolerance is assumed.
export function checkPurchaseInvoice(po: PurchaseOrder, input: InvoiceInput, currency: string) {
  const problems: string[] = [];
  if (!input.folio.trim() || !input.lines.length || !input.lines.some(line => line.invoicedQty > 0)) {
    throw Error('Ingresa el folio y al menos una cantidad facturada.');
  }
  if (![input.amount, input.tax].every(value => Number.isFinite(value) && value >= 0)) throw Error('Revisa el importe y el impuesto.');
  const ids = new Set(input.lines.map(line => line.itemId));
  if (ids.size !== input.lines.length || input.lines.some(line => !po.items.some(item => item.id === line.itemId))) throw Error('Hay partidas repetidas o ajenas a la OC.');
  if (input.currency !== currency) problems.push('La moneda de la factura difiere de la OC.');
  const invoiced = po.items.map(item => {
    const line = input.lines.find(row => row.itemId === item.id);
    if (!line) return { ...item, quantity: 0 };
    if (![line.invoicedQty, line.invoicedUnitCost].every(value => Number.isFinite(value) && value >= 0)) throw Error('Revisa las cantidades y precios facturados.');
    if (line.invoicedQty > 0) {
      if (line.invoicedQty > item.quantity) problems.push(item.description + ' · cantidad superior a la OC.');
      const received = item.receivedQty ?? 0;
      if (received <= 0) problems.push(item.description + ' · sin recepción registrada.');
      else if (line.invoicedQty > received) problems.push(item.description + ' · cantidad superior a la recepción.');
      if (roundCurrency(line.invoicedUnitCost) > roundCurrency(item.unitCost)) problems.push(item.description + ' · precio superior al autorizado.');
    }
    return { ...item, quantity: line.invoicedQty, unitCost: roundCurrency(line.invoicedUnitCost) };
  });
  const calculated = computePurchaseOrderTotal({ ...po, items: invoiced });
  if (roundCurrency(input.tax) !== calculated.taxAmount) problems.push('El impuesto difiere del autorizado para las partidas.');
  if (roundCurrency(input.amount) !== calculated.total) problems.push('El total difiere de las partidas y cargos autorizados.');
  return problems;
}

export function recordPurchaseInvoice(po: PurchaseOrder, input: InvoiceInput, currency: string, actor: Actor, at: string): PurchaseOrder {
  if (purchaseDraft(po) || po.status === 'Rechazada') throw Error('La OC requiere aprobación.');
  const issues = checkPurchaseInvoice(po, input, currency);
  const entry: PurchaseInvoiceEntry = { ...input, folio: input.folio.trim(), issues, actorId: actor.id, actorName: actor.name, at };
  const last = po.invoiceChecks?.at(-1);
  const same = last && last.folio === entry.folio && last.dueDate === entry.dueDate && last.amount === entry.amount &&
    last.tax === entry.tax && last.currency === entry.currency && JSON.stringify(last.lines) === JSON.stringify(entry.lines) &&
    JSON.stringify(last.issues) === JSON.stringify(issues);
  if (same) return po;
  if (po.status === 'Pagada' || (last && po.invoiceReconciled)) throw Error('La factura conciliada ya está registrada.');
  if (last && key(last.folio) !== key(entry.folio)) throw Error('Corrige la factura en revisión con el mismo folio.');
  return { ...po, status: issues.length ? (po.items.every(i => (i.receivedQty ?? 0) >= i.quantity) ? 'Recibida en Almacén' :
      po.items.some(i => (i.receivedQty ?? 0) > 0) ? 'Recibida parcial' : 'Aprobada') : 'Facturada / Por Pagar',
    invoiceChecks: [...(po.invoiceChecks ?? []), entry], invoiceNumber: entry.folio, invoiceDueDate: entry.dueDate,
    invoiceAmount: entry.amount, invoiceCurrency: entry.currency, invoiceTax: entry.tax, invoiceBy: actor.name, invoiceReconciled: issues.length === 0,
    items: po.items.map(item => {
      const line = input.lines.find(row => row.itemId === item.id);
      return { ...item, invoicedQty: line?.invoicedQty ?? 0, invoicedUnitCost: line?.invoicedUnitCost ?? 0 };
    }),
  };
}

export function payMatchedPurchase(po: PurchaseOrder, reference: string, amount: number, currency: string, actor: Actor, at: string): PurchaseOrder {
  const ref = reference.trim();
  if (po.status === 'Pagada' && po.paymentRef === ref && po.paymentAmount === amount) return po;
  const last = po.invoiceChecks?.at(-1);
  if (po.status !== 'Facturada / Por Pagar' || !po.invoiceReconciled || !last || last.issues.length || checkPurchaseInvoice(po, last, currency).length) {
    throw Error('Concilia las partidas de la factura con la OC y las recepciones antes de pagar.');
  }
  if (!ref || !Number.isFinite(amount) || amount !== last.amount) throw Error('Indica la referencia y el importe exacto de la factura.');
  return { ...po, status: 'Pagada', paymentRef: ref, paymentAmount: amount, paymentBy: actor.name, paymentById: actor.id, paidAt: at };
}
