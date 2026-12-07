import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  isProductionRuntime,
  isVercelProduction,
  missingProductionEnvKeys,
  productionNicepayConfigError,
} from '../../src/lib/launch-env';

describe('production launch env', () => {
  it('placeholder와 빈 값은 누락으로 본다', () => {
    const missing = missingProductionEnvKeys({
      NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-value-at-least-20',
      SUPABASE_SERVICE_ROLE_KEY: 'YOUR_SUPABASE_SERVICE_ROLE_KEY',
      NEXT_PUBLIC_NICEPAY_MID: 'kwonhs840m',
      NAVER_CLIENT_ID: 'naver-id',
      NAVER_CLIENT_SECRET: 'naver-secret',
    });
    assert.deepEqual(missing, ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_WEBHOOK_SECRET']);
  });

  it('런타임 구분을 유지한다', () => {
    assert.equal(isProductionRuntime({ NODE_ENV: 'production' }), true);
    assert.equal(isProductionRuntime({ NODE_ENV: 'development' }), false);
    assert.equal(isVercelProduction({ VERCEL_ENV: 'production' }), true);
    assert.equal(isVercelProduction({ VERCEL_ENV: 'preview' }), false);
  });

  it('Vercel Production에서 MID가 없으면 결제를 막는다', () => {
    assert.equal(
      productionNicepayConfigError({ VERCEL_ENV: 'production' }, { mid: '' }),
      null,
    );
    assert.equal(
      productionNicepayConfigError({ VERCEL_ENV: 'preview' }, { mid: '' }),
      null,
    );
    assert.equal(
      productionNicepayConfigError({ VERCEL_ENV: 'production' }, { mid: 'kwonhs840m' }),
      null,
    );
  });
});
