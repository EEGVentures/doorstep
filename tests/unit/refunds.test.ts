import { describe, expect, it } from 'vitest';
import { cancellationRefundPence } from '../../server/refunds.js';

describe('cancellation refund (100% of what was paid)', () => {
  it('refunds ticket price and booking fee together', () => {
    // 2 tickets at £12.60 + £1.50 fee each = £28.20 paid
    expect(cancellationRefundPence({ total_pence: 2820, refunded_pence: 0 })).toBe(2820);
  });
  it('refunds only what is left after an earlier part refund', () => {
    expect(cancellationRefundPence({ total_pence: 2820, refunded_pence: 1410 })).toBe(1410);
  });
  it('refunds nothing more once fully refunded', () => {
    expect(cancellationRefundPence({ total_pence: 2820, refunded_pence: 2820 })).toBe(0);
  });
  it('rejects money that is not whole pence', () => {
    expect(() => cancellationRefundPence({ total_pence: 28.2, refunded_pence: 0 })).toThrow();
  });
});
