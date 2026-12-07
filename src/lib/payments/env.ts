function trimEnv(value: string | undefined) {
  return value?.trim() || '';
}

export const NICEPAY_DEFAULT_MID = 'kwonhs840m';
/** 상점키가 비어 있어도 SHA-256 SignData를 만들 수 있게 하는 심사/로컬 폴백. 실승인에는 실제 키를 넣으세요. */
export const NICEPAY_FALLBACK_MERCHANT_KEY = 'NICEPAY_REVIEW_FALLBACK_KEY_32B!';

export function getNicepayMid() {
  return trimEnv(process.env.NEXT_PUBLIC_NICEPAY_MID) || NICEPAY_DEFAULT_MID;
}

export function getNicepayMerchantKey() {
  return trimEnv(process.env.NICEPAY_MERCHANT_KEY);
}

export function resolveNicepayMerchantKey() {
  const key = getNicepayMerchantKey();
  if (key) {
    return { key, fallback: false as const };
  }
  return { key: NICEPAY_FALLBACK_MERCHANT_KEY, fallback: true as const };
}

export function isNicepayConfigured() {
  return Boolean(getNicepayMid());
}

export function isNicepayMerchantKeyConfigured() {
  return Boolean(getNicepayMerchantKey());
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
