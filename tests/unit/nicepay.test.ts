import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import {
  NICEPAY_TEST_MERCHANT_KEY,
  NICEPAY_TEST_MID,
} from '../../src/lib/payments/env';
import {
  buildNicePayCheckout,
  nicepayAmt,
  nicepayCheckoutSignData,
  nicepayEdiDate,
  parseNicePayAuthResult,
} from '../../src/lib/payments/nicepay';
import { shouldRateLimitPath } from '../../src/lib/rate-limit';

function sha256(value: string) {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

describe('nicepay webstd checkout', () => {
  it('EdiDate는 KST 14자리이고 Amt는 정수 문자열이다', () => {
    const ediDate = nicepayEdiDate(new Date('2026-12-07T01:00:00.000Z'));
    assert.match(ediDate, /^\d{14}$/);
    assert.equal(ediDate, '20261207100000');
    assert.equal(nicepayAmt(126500), '126500');
    assert.equal(nicepayAmt('126,500원'), '126500');
    assert.equal(nicepayAmt(126500.4), '126500');
  });

  it('MID 또는 상점키가 없으면 공식 테스트 쌍으로 SignData를 만든다', () => {
    const env = process.env as Record<string, string | undefined>;
    const previous = {
      NICEPAY_MERCHANT_KEY: env.NICEPAY_MERCHANT_KEY,
      NEXT_PUBLIC_NICEPAY_MID: env.NEXT_PUBLIC_NICEPAY_MID,
      NICEPAY_MID: env.NICEPAY_MID,
    };
    delete env.NICEPAY_MERCHANT_KEY;
    delete env.NICEPAY_MID;
    env.NEXT_PUBLIC_NICEPAY_MID = 'kwonhs840m';
    try {
      const now = new Date('2026-12-07T01:00:00.000Z');
      const checkout = buildNicePayCheckout({
        orderId: 'ord_review_moid_001',
        amount: 126500,
        goodsName: '콘텐츠 제작 용역',
        buyerName: '광고주',
        returnUrl: 'https://www.clinkapp.kr/api/payments/nicepay/return',
        now,
      });
      const ediDate = nicepayEdiDate(now);
      const expected = sha256(`${ediDate}${NICEPAY_TEST_MID}126500${NICEPAY_TEST_MERCHANT_KEY}`);
      assert.equal(checkout.mid, NICEPAY_TEST_MID);
      assert.equal(checkout.amt, '126500');
      assert.match(checkout.ediDate, /^\d{14}$/);
      assert.equal(checkout.ediDate, ediDate);
      assert.equal(checkout.merchantKeyFallback, true);
      assert.equal(checkout.signData, expected);
      assert.equal(checkout.signData, nicepayCheckoutSignData(ediDate, NICEPAY_TEST_MID, '126500', NICEPAY_TEST_MERCHANT_KEY));
      assert.equal(checkout.signData, checkout.signData.toLowerCase());
    } finally {
      if (previous.NICEPAY_MERCHANT_KEY) env.NICEPAY_MERCHANT_KEY = previous.NICEPAY_MERCHANT_KEY;
      else delete env.NICEPAY_MERCHANT_KEY;
      if (previous.NEXT_PUBLIC_NICEPAY_MID) env.NEXT_PUBLIC_NICEPAY_MID = previous.NEXT_PUBLIC_NICEPAY_MID;
      else delete env.NEXT_PUBLIC_NICEPAY_MID;
      if (previous.NICEPAY_MID) env.NICEPAY_MID = previous.NICEPAY_MID;
      else delete env.NICEPAY_MID;
    }
  });

  it('상점키만 있고 MID가 비어 있으면 공식 테스트 쌍을 쓴다', () => {
    const env = process.env as Record<string, string | undefined>;
    const previous = {
      NICEPAY_MERCHANT_KEY: env.NICEPAY_MERCHANT_KEY,
      NEXT_PUBLIC_NICEPAY_MID: env.NEXT_PUBLIC_NICEPAY_MID,
      NICEPAY_MID: env.NICEPAY_MID,
    };
    env.NICEPAY_MERCHANT_KEY = 'live-merchant-key';
    delete env.NEXT_PUBLIC_NICEPAY_MID;
    delete env.NICEPAY_MID;
    try {
      const checkout = buildNicePayCheckout({
        orderId: 'ord_key_only_001',
        amount: 126500,
        goodsName: '콘텐츠 제작 용역',
        returnUrl: 'https://www.clinkapp.kr/api/payments/nicepay/return',
      });
      assert.equal(checkout.mid, NICEPAY_TEST_MID);
      assert.equal(checkout.merchantKeyFallback, true);
      assert.equal(
        checkout.signData,
        nicepayCheckoutSignData(checkout.ediDate, NICEPAY_TEST_MID, '126500', NICEPAY_TEST_MERCHANT_KEY),
      );
    } finally {
      if (previous.NICEPAY_MERCHANT_KEY) env.NICEPAY_MERCHANT_KEY = previous.NICEPAY_MERCHANT_KEY;
      else delete env.NICEPAY_MERCHANT_KEY;
      if (previous.NEXT_PUBLIC_NICEPAY_MID) env.NEXT_PUBLIC_NICEPAY_MID = previous.NEXT_PUBLIC_NICEPAY_MID;
      else delete env.NEXT_PUBLIC_NICEPAY_MID;
      if (previous.NICEPAY_MID) env.NICEPAY_MID = previous.NICEPAY_MID;
      else delete env.NICEPAY_MID;
    }
  });

  it('NICEPAY_MID 별칭과 상점키가 있으면 실가맹점 값으로 서명한다', () => {
    const env = process.env as Record<string, string | undefined>;
    const previous = {
      NICEPAY_MERCHANT_KEY: env.NICEPAY_MERCHANT_KEY,
      NEXT_PUBLIC_NICEPAY_MID: env.NEXT_PUBLIC_NICEPAY_MID,
      NICEPAY_MID: env.NICEPAY_MID,
    };
    delete env.NEXT_PUBLIC_NICEPAY_MID;
    env.NICEPAY_MID = 'kwonhs840m';
    env.NICEPAY_MERCHANT_KEY = 'live-merchant-key';
    try {
      const now = new Date('2026-12-07T01:00:00.000Z');
      const checkout = buildNicePayCheckout({
        orderId: 'ord_alias_moid_001',
        amount: 126500,
        goodsName: '콘텐츠 제작 용역',
        returnUrl: 'https://www.clinkapp.kr/api/payments/nicepay/return',
        now,
      });
      assert.equal(checkout.mid, 'kwonhs840m');
      assert.equal(checkout.amt, '126500');
      assert.equal(checkout.merchantKeyFallback, false);
      assert.equal(checkout.signData, sha256(`${nicepayEdiDate(now)}kwonhs840m126500live-merchant-key`));
    } finally {
      if (previous.NICEPAY_MERCHANT_KEY) env.NICEPAY_MERCHANT_KEY = previous.NICEPAY_MERCHANT_KEY;
      else delete env.NICEPAY_MERCHANT_KEY;
      if (previous.NEXT_PUBLIC_NICEPAY_MID) env.NEXT_PUBLIC_NICEPAY_MID = previous.NEXT_PUBLIC_NICEPAY_MID;
      else delete env.NEXT_PUBLIC_NICEPAY_MID;
      if (previous.NICEPAY_MID) env.NICEPAY_MID = previous.NICEPAY_MID;
      else delete env.NICEPAY_MID;
    }
  });

  it('MID와 상점키가 있으면 실가맹점 값으로 서명한다', () => {
    const env = process.env as Record<string, string | undefined>;
    const previous = {
      NICEPAY_MERCHANT_KEY: env.NICEPAY_MERCHANT_KEY,
      NEXT_PUBLIC_NICEPAY_MID: env.NEXT_PUBLIC_NICEPAY_MID,
    };
    env.NEXT_PUBLIC_NICEPAY_MID = 'kwonhs840m';
    env.NICEPAY_MERCHANT_KEY = 'live-merchant-key';
    try {
      const now = new Date('2026-12-07T01:00:00.000Z');
      const checkout = buildNicePayCheckout({
        orderId: 'ord_live_moid_001',
        amount: 126500,
        goodsName: '콘텐츠 제작 용역',
        returnUrl: 'https://www.clinkapp.kr/api/payments/nicepay/return',
        now,
      });
      const ediDate = nicepayEdiDate(now);
      assert.equal(checkout.mid, 'kwonhs840m');
      assert.equal(checkout.amt, '126500');
      assert.equal(checkout.merchantKeyFallback, false);
      assert.equal(checkout.signData, sha256(`${ediDate}kwonhs840m126500live-merchant-key`));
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
      MID: NICEPAY_TEST_MID,
      Amt: '126500',
      Moid: 'ord_review_moid_001',
      NextAppURL: 'https://webapi.nicepay.co.kr/webapi/pay/approve',
    });
    const auth = parseNicePayAuthResult(params);
    assert.equal(auth.authResultCode, '0000');
    assert.equal(auth.tid, 'nictest00m01012612070000000001');
    assert.equal(auth.moid, 'ord_review_moid_001');
    assert.equal(auth.amt, '126500');
  });
});

describe('nicepay return rate limit', () => {
  it('나이스페이 return 경로는 재전송을 막지 않도록 제외한다', () => {
    assert.equal(shouldRateLimitPath('/api/payments/nicepay/return'), false);
    assert.equal(shouldRateLimitPath('/api/webhooks/toss'), false);
  });
});
