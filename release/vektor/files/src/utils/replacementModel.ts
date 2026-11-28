import { roundCurrency as money } from './costAmounts';

export interface ReplacementAssumptions {
  usePerMonth: number;
  annualDiscountPct: number;
  annualLoanPct: number;
  termMonths: number;
}
export interface ReplacementOption {
  investment: number;
  saleToday: number;
  principal: number;
  variableCost: number;
  fixedMonthly: number;
  residual: number;
}
export interface CashPeriod {
  month: number;
  investment: number;
  sale: number;
  loan: number;
  operating: number;
  interest: number;
  repayment: number;
  balance: number;
  project: number;
  equity: number;
}

export function replacementModel(common: ReplacementAssumptions, option: ReplacementOption) {
  const { usePerMonth, annualDiscountPct, annualLoanPct, termMonths } = common;
  if (![usePerMonth, annualDiscountPct, annualLoanPct, termMonths, option.investment, option.saleToday, option.principal,
    option.variableCost, option.fixedMonthly, option.residual].every(v => Number.isFinite(v) && v >= 0) ||
    !Number.isInteger(termMonths) || (option.principal > 0 && termMonths < 1) || option.principal > option.investment)
    throw new Error('Revisa los supuestos. El crédito debe tener plazo y no puede superar la inversión inicial.');
  const rate = annualLoanPct / 1200;
  const discount = Math.expm1(Math.log1p(annualDiscountPct / 100) / 12);
  const payment = option.principal === 0 ? 0 : money(rate === 0 ? option.principal / termMonths :
    option.principal * rate / -Math.expm1(-termMonths * Math.log1p(rate)));
  let balance = money(option.principal);
  const rows: CashPeriod[] = [];
  let projectNpv = 0;
  let equityNpv = 0;
  let totalCash = 0;
  let totalInterest = 0;
  for (let month = 0; month <= 36; month++) {
    const investment = month === 0 ? money(option.investment) : 0;
    const sale = month === 0 ? money(option.saleToday) : month === 36 ? money(option.residual) : 0;
    const loan = month === 0 ? money(option.principal) : 0;
    const operating = month > 0 ? money(usePerMonth * option.variableCost + option.fixedMonthly) : 0;
    const interest = month > 0 ? money(balance * rate) : 0;
    const repayment = month === 0 ? 0 : month >= termMonths || month === 36 ? balance :
      Math.min(balance, money(Math.max(0, payment - interest)));
    balance = money(balance - repayment);
    const project = money(sale - investment - operating);
    const equity = money(project + loan - interest - repayment);
    const divisor = Math.pow(1 + discount,month);
    projectNpv += project / divisor;
    equityNpv += equity / divisor;
    totalCash += equity;
    totalInterest += interest;
    rows.push({ month, investment, sale, loan, operating, interest, repayment, balance, project, equity });
  }
  return {rows, projectNpv:money(projectNpv), equityNpv:money(equityNpv), totalCash:money(totalCash), totalInterest:money(totalInterest)};
}
