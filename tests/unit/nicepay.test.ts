import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { NICEPAY_FALLBACK_MERCHANT_KEY } from '../../src/lib/payments/env';
import {
  buildNicePayCheckout,
  nicepayEdiDate,
  nicepaySignData,
  parseNicePayAuthResult,
} from '../../src/lib/payments/nicepay';
import { shouldRateLimitPath } from '../../src/lib/rate-limit';

describe('nicepay webstd checkout', () => {
  it('상점키가 비어도 SHA-256 SignData를 만든다', () => {
    const env = process.env as Record<string, string | undefined>;
    const previous = {
      NICEPAY_MERCHANT_KEY: env.NICEPAY_MERCHANT_KEY,
      NEXT_PUBLIC_NICEPAY_MID: env.NEXT_PUBLIC_NICEPAY_MID,
    };
    delete env.NICEPAY_MERCHANT_KEY;
    env.NEXT_PUBLIC_NICEPAY_MID = 'kwonhs840m';
    try {
      const now = new Date('2026-12-07T01:00:00.000Z');
      const checkout = buildNicePayCheckout({
        orderId: 'ord_review_moid_001',
        amount: 1100,
        goodsName: '콘텐츠 제작 용역',
        buyerName: '광고주',
        returnUrl: 'https://www.clinkapp.kr/api/payments/nicepay/return',
        now,
      });
      const ediDate = nicepayEdiDate(now);
      const expected = createHash('sha256')
        .update(`kwonhs840m1100${ediDate}${NICEPAY_FALLBACK_MERCHANT_KEY}`, 'utf8')
        .digest('hex');
      assert.equal(checkout.mid, 'kwonhs840m');
      assert.equal(checkout.moid, 'ord_review_moid_001');
      assert.equal(checkout.amt, '1100');
      assert.equal(checkout.goodsName, '콘텐츠 제작 용역');
      assert.equal(checkout.buyerName, '광고주');
      assert.equal(checkout.payMethod, 'CARD');
      assert.equal(checkout.merchantKeyFallback, true);
      assert.equal(checkout.signData, expected);
      assert.equal(checkout.signData, nicepaySignData(['kwonhs840m', '1100', ediDate, NICEPAY_FALLBACK_MERCHANT_KEY]));
    } finally {
      if (previous.NICEPAY_MERCHANT_KEY) env.NICEPAY_MERCHANT_KEY = previous.NICEPAY_MERCHANT_KEY;
      else delete env.NICEPAY_MERCHANT_KEY;
      if (previous.NEXT_PUBLIC_NICEPAY_MID) env.NEXT_PUBLIC_NICEPAY_MID = previous.NEXT_PUBLIC_NICEPAY_MID;
      else delete env.NEXT_PUBLIC_NICEPAY_MID;
    }
  });

  it('인증 결과 필드를 파싱한다', () => {
    const params = new URLSearchParams({
      AuthResultCode: '0000',
      AuthResultMsg: '인증 성공',
      AuthToken: 'token-1',
      TxTid: 'nictest00m01012612070000000001',
      MID: 'kwonhs840m',
      Amt: '1100',
      Moid: 'ord_review_moid_001',
      NextAppURL: 'https://webapi.nicepay.co.kr/webapi/pay/approve',
    });
    const auth = parseNicePayAuthResult(params);
    assert.equal(auth.authResultCode, '0000');
    assert.equal(auth.tid, 'nictest00m01012612070000000001');
    assert.equal(auth.moid, 'ord_review_moid_001');
    assert.equal(auth.amt, '1100');
  });
});

describe('nicepay return rate limit', () => {
  it('나이스페이 return 경로는 재전송을 막지 않도록 제외한다', () => {
    assert.equal(shouldRateLimitPath('/api/payments/nicepay/return'), false);
    assert.equal(shouldRateLimitPath('/api/webhooks/toss'), false);
  });
});
