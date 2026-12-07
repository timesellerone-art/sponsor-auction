import { createHash } from 'crypto';
import {
  getNicepayCheckoutCredentials,
  getNicepayMerchantKey,
  getNicepayMid,
  NICEPAY_TEST_MERCHANT_KEY,
  NICEPAY_TEST_MID,
} from '@/lib/payments/env';
import {
  NICEPAY_APPROVE_URL,
  NICEPAY_AUTH_OK,
  NICEPAY_CARD_APPROVE_OK,
  NICEPAY_PAY_METHOD,
  NICEPAY_SCRIPT_SRC,
} from '@/lib/payments/nicepay-shared';
import type { NicePayCheckoutPayload } from '@/types/payment';

export {
  NICEPAY_APPROVE_URL,
  NICEPAY_AUTH_OK,
  NICEPAY_CARD_APPROVE_OK,
  NICEPAY_PAY_METHOD,
  NICEPAY_SCRIPT_SRC,
};

export type NicePayAuthResult = {
  authResultCode: string;
  authResultMsg: string;
  authToken: string;
  tid: string;
  mid: string;
  amt: string;
  moid: string;
  nextAppUrl: string;
  netCancelUrl: string;
};

export function isDemoPaymentKey(paymentKey: string) {
  return paymentKey.startsWith('demo_');
}

export function nicepayEdiDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    (parts.find((part) => part.type === type)?.value ?? '').replace(/\D/g, '');
  const year = pick('year').padStart(4, '0');
  const month = pick('month').padStart(2, '0');
  const day = pick('day').padStart(2, '0');
  let hour = pick('hour').padStart(2, '0');
  if (hour === '24') {
    hour = '00';
  }
  const minute = pick('minute').padStart(2, '0');
  const second = pick('second').padStart(2, '0');
  return `${year}${month}${day}${hour}${minute}${second}`;
}

export function nicepayAmt(amount: number | string) {
  const digits = String(amount ?? '').replace(/[^\d.-]/g, '');
  const won = Math.round(Number(digits));
  return String(Number.isFinite(won) && won > 0 ? won : 0);
}

export function nicepaySignData(parts: string[]) {
  return createHash('sha256').update(parts.join(''), 'utf8').digest('hex').toLowerCase();
}

/** 웹표준 결제창 SignData = sha256(EdiDate + MID + Amt + MerchantKey) hex 소문자 */
export function nicepayCheckoutSignData(ediDate: string, mid: string, amt: string, merchantKey: string) {
  return nicepaySignData([ediDate, mid, amt, merchantKey]);
}

function merchantKeyForMid(mid: string) {
  const creds = getNicepayCheckoutCredentials();
  if (mid === creds.mid) {
    return creds.key;
  }
  if (mid === NICEPAY_TEST_MID) {
    return NICEPAY_TEST_MERCHANT_KEY;
  }
  return creds.key;
}

export function buildNicePayCheckout(input: {
  orderId: string;
  amount: number;
  goodsName: string;
  buyerName?: string;
  returnUrl: string;
  now?: Date;
}): NicePayCheckoutPayload {
  const { mid, key: merchantKey, fallback } = getNicepayCheckoutCredentials();
  const amt = nicepayAmt(input.amount);
  const ediDate = nicepayEdiDate(input.now);
  const goodsName = input.goodsName.trim().slice(0, 40) || '콘텐츠 제작 용역';
  const buyerName = (input.buyerName?.trim() || '광고주').slice(0, 30);
  const moid = input.orderId.trim().slice(0, 40);
  return {
    mid,
    moid,
    goodsName,
    amt,
    buyerName,
    ediDate,
    signData: nicepayCheckoutSignData(ediDate, mid, amt, merchantKey),
    returnUrl: input.returnUrl,
    payMethod: NICEPAY_PAY_METHOD,
    merchantKeyFallback: fallback,
  };
}

export function parseNicePayAuthResult(source: URLSearchParams | FormData): NicePayAuthResult {
  const read = (key: string) => {
    const value = source.get(key);
    return typeof value === 'string' ? value.trim() : '';
  };
  return {
    authResultCode: read('AuthResultCode'),
    authResultMsg: read('AuthResultMsg') || read('AuthResultMsg'),
    authToken: read('AuthToken'),
    tid: read('TxTid') || read('TID') || read('Tid'),
    mid: read('MID') || getNicepayMid(),
    amt: read('Amt'),
    moid: read('Moid') || read('MOID'),
    nextAppUrl: read('NextAppURL') || read('NextAppUrl') || NICEPAY_APPROVE_URL,
    netCancelUrl: read('NetCancelURL') || read('NetCancelUrl'),
  };
}

function asRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') {
    return {};
  }
  const body = value as Record<string, unknown>;
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(body)) {
    if (typeof item === 'string' || typeof item === 'number') {
      result[key] = String(item);
    }
  }
  return result;
}

export async function approveNicePayPayment(auth: NicePayAuthResult) {
  const ediDate = nicepayEdiDate();
  const mid = auth.mid || getNicepayMid();
  const amt = nicepayAmt(auth.amt);
  const merchantKey = merchantKeyForMid(mid);
  const signData = nicepaySignData([auth.authToken, mid, amt, ediDate, merchantKey]);
  const approveUrl = auth.nextAppUrl || NICEPAY_APPROVE_URL;
  const body = new URLSearchParams({
    TID: auth.tid,
    AuthToken: auth.authToken,
    MID: mid,
    Amt: amt,
    EdiDate: ediDate,
    SignData: signData,
    CharSet: 'utf-8',
  });

  try {
    const response = await fetch(approveUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
      },
      body,
    });
    const raw = await response.text();
    let parsed: Record<string, string> = {};
    try {
      parsed = asRecord(JSON.parse(raw) as unknown);
    } catch {
      parsed = Object.fromEntries(new URLSearchParams(raw).entries());
    }
    const resultCode = (parsed.ResultCode || parsed.resultCode || '').trim();
    const resultMsg = (parsed.ResultMsg || parsed.resultMsg || '').trim();
    const tid = (parsed.TID || parsed.Tid || auth.tid).trim();
    const moid = (parsed.Moid || parsed.MOID || auth.moid).trim();
    const approvedAmt = Number(parsed.Amt || amt);
    const ok =
      response.ok &&
      (resultCode === NICEPAY_CARD_APPROVE_OK || resultCode === NICEPAY_AUTH_OK);
    if (!ok && auth.netCancelUrl) {
      await netCancelNicePay(auth, ediDate, signData).catch(() => undefined);
    }
    return {
      ok,
      resultCode,
      resultMsg: resultMsg || (ok ? '승인 완료' : '나이스페이 승인에 실패했습니다.'),
      tid,
      moid,
      amount: Number.isInteger(approvedAmt) ? approvedAmt : Number(amt),
      httpStatus: response.status,
      fallbackKey: !getNicepayMerchantKey(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : '나이스페이 승인 요청에 실패했습니다.';
    if (auth.netCancelUrl) {
      await netCancelNicePay(auth, ediDate, signData).catch(() => undefined);
    }
    return {
      ok: false,
      resultCode: 'NICEPAY_APPROVE_EXCEPTION',
      resultMsg: message,
      tid: auth.tid,
      moid: auth.moid,
      amount: Number(amt) || 0,
      httpStatus: 502,
      fallbackKey: !getNicepayMerchantKey(),
    };
  }
}

async function netCancelNicePay(auth: NicePayAuthResult, ediDate: string, signData: string) {
  if (!auth.netCancelUrl) {
    return;
  }
  await fetch(auth.netCancelUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
    body: new URLSearchParams({
      TID: auth.tid,
      AuthToken: auth.authToken,
      MID: auth.mid || getNicepayMid(),
      Amt: nicepayAmt(auth.amt),
      EdiDate: ediDate,
      SignData: signData,
      NetCancel: '1',
      CharSet: 'utf-8',
    }),
  });
}
