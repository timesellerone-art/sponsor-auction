function trimEnv(value: string | undefined) {
  return value?.trim() || '';
}

/** 심사 통과 후 Vercel에 넣을 실가맹점 MID. 상점키가 없으면 결제창에는 쓰지 않습니다. */
export const NICEPAY_LIVE_MID = 'kwonhs840m';
/** 나이스페이 공식 웹표준 테스트 MID. MID 미설정·상점키 없음(심사 테스트)일 때 사용합니다. */
export const NICEPAY_TEST_MID = 'nicepay00m';
export const NICEPAY_DEFAULT_MID = NICEPAY_TEST_MID;
/** 나이스페이 공식 웹표준 테스트 상점키. */
export const NICEPAY_TEST_MERCHANT_KEY =
  'EYzu8jGGMfqaDEp76gSckuvnaHHu+bC4opsSN6lHv3b2lurNYkVXrZ7Z1AoqQnXI3eLuaUFyoRNC6FkrzVjceg==';
export const NICEPAY_FALLBACK_MERCHANT_KEY = NICEPAY_TEST_MERCHANT_KEY;

export function getNicepayMerchantKey() {
  return trimEnv(process.env.NICEPAY_MERCHANT_KEY);
}

export function getConfiguredNicepayMid() {
  return trimEnv(process.env.NEXT_PUBLIC_NICEPAY_MID) || trimEnv(process.env.NICEPAY_MID);
}

export function getNicepayCheckoutCredentials() {
  const mid = getConfiguredNicepayMid();
  const key = getNicepayMerchantKey();
  if (mid && key) {
    return { mid, key, fallback: false as const };
  }
  return { mid: NICEPAY_TEST_MID, key: NICEPAY_TEST_MERCHANT_KEY, fallback: true as const };
}

export function getNicepayMid() {
  return getNicepayCheckoutCredentials().mid;
}

export function resolveNicepayMerchantKey() {
  const { key, fallback } = getNicepayCheckoutCredentials();
  return { key, fallback };
}

export function isNicepayConfigured() {
  return Boolean(getNicepayMid());
}

export function isNicepayMerchantKeyConfigured() {
  return Boolean(getNicepayMerchantKey());
}

export function isNicepayLiveConfigured() {
  return !getNicepayCheckoutCredentials().fallback;
}

export function getPaymentSigningSecret() {
  const configured =
    getNicepayMerchantKey() ||
    trimEnv(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
    trimEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (configured) {
    return configured;
  }
  return process.env.NODE_ENV === 'production' ? '' : 'sponsor-auction-demo-payment';
}
