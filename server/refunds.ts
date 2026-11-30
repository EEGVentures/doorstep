// Refund rule for cancelled events (decided 30 Nov 2026): the customer gets back 100% of what they
// paid, ticket price and booking fee alike. Anything already refunded is taken off, so a second
// run never refunds twice. Chargeback risk is carried in the forecasts, not passed on.
export type RefundableOrder = { total_pence: number; refunded_pence: number };

export function cancellationRefundPence(o: RefundableOrder): number {
  if (!Number.isInteger(o.total_pence) || !Number.isInteger(o.refunded_pence)) throw new Error('Money must be integer pence');
  return Math.max(0, o.total_pence - o.refunded_pence);
}
