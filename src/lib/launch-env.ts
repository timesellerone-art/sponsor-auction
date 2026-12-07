type EnvMap = Record<string, string | undefined>;

export function isProductionRuntime(env: EnvMap = process.env) {
  return env.NODE_ENV === 'production';
}

export const PRODUCTION_REQUIRED_ENV_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'NEXT_PUBLIC_NICEPAY_MID',
  'NAVER_CLIENT_ID',
  'NAVER_CLIENT_SECRET',
  'SUPABASE_WEBHOOK_SECRET',
] as const;

function cleanEnvValue(value: string | undefined) {
  const trimmed = value?.trim().replace(/^["']+|["']+$/g, '') ?? '';
  if (!trimmed || /YOUR_|placeholder|_HERE$/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function missingProductionEnvKeys(env: EnvMap = process.env) {
  return PRODUCTION_REQUIRED_ENV_KEYS.filter((key) => !cleanEnvValue(env[key]));
}

/** Vercel Production 배포만 해당. Preview/`next start`는 NODE_ENV=production이어도 제외합니다. */
export function isVercelProduction(env: EnvMap = process.env) {
  return env.VERCEL_ENV === 'production';
}

export type ProductionNicepayConfigCode = 'NICEPAY_MID_MISSING';

/** Vercel Production에서 MID가 없으면 실결제를 막습니다. 상점키는 폴백 해시가 가능하므로 여기서 강제하지 않습니다. */
export function productionNicepayConfigError(
  env: EnvMap = process.env,
  keys: { mid?: string } = {},
): ProductionNicepayConfigCode | null {
  if (!isVercelProduction(env)) {
    return null;
  }
  const mid = keys.mid?.trim() || cleanEnvValue(env.NEXT_PUBLIC_NICEPAY_MID) || 'kwonhs840m';
  if (!mid) {
    return 'NICEPAY_MID_MISSING';
  }
  return null;
}
