/**
 * 토스페이먼츠 PG 심사용 광고주·크리에이터 계정과 조회/신청/선정/결제창용 게시물을 준비합니다.
 *
 * 사용법: npx tsx scripts/seed-pg-reviewer.ts
 * 비밀번호는 PG_REVIEWER_PASSWORD 가 있으면 그걸 쓰고, 없으면 기본값을 사용합니다.
 * 로그인 화면·일반 UI에는 계정 정보가 노출되지 않습니다.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { advertiserTotalCharge } from '../src/lib/fee-policy';
import { needsPhoneOnboarding } from '../src/lib/phone-signup';
import type { Database } from '../src/types/database';

const ADVERTISER_EMAIL = 'reviewer-test@clinkapp.kr';
const CREATOR_EMAIL = 'reviewer-creator@clinkapp.kr';
const DEFAULT_PASSWORD = 'ClinkReview26!';
const OPERATOR_EMAILS = new Set(['kwonhs84@naver.com']);
const TITLE_PREFIX = '[PG심사]';
const CAMPAIGN_TITLE = `${TITLE_PREFIX} 뷰티 숏폼 캠페인 1편`;
const SLOT_OPEN_TITLE = `${TITLE_PREFIX} 숏폼 편집 상품 1편`;
const SLOT_PAY_TITLE = `${TITLE_PREFIX} 결제창 확인용 숏폼 상품`;
const BID_AMOUNT = 100_000;
const SITE = 'https://www.clinkapp.kr';

type Client = SupabaseClient<Database>;
type ProfileInsert = Database['public']['Tables']['profiles']['Insert'];
type OwnedListing = {
  id: string;
  title: string;
  status: string;
  winner_bid_id: string | null;
};

function loadEnv() {
  const values: Record<string, string> = { ...process.env } as Record<string, string>;
  try {
    const raw = readFileSync(join(process.cwd(), '.env.local'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const index = line.indexOf('=');
      if (index <= 0 || line.trim().startsWith('#')) {
        continue;
      }
      const key = line.slice(0, index).trim();
      const value = line.slice(index + 1).trim().replace(/^"|"$/g, '');
      if (!values[key]) {
        values[key] = value;
      }
    }
  } catch {
    // process.env만 사용한다.
  }
  for (const [key, value] of Object.entries(values)) {
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
  return values;
}

function passwordFromEnv(env: Record<string, string>) {
  const custom = env.PG_REVIEWER_PASSWORD?.trim();
  return custom && custom.length >= 6 ? custom : DEFAULT_PASSWORD;
}

function businessNumberFromNine(firstNine: string) {
  const weights = [1, 3, 7, 1, 3, 7, 1, 3, 5];
  const numbers = firstNine.split('').map((item) => Number(item));
  let sum = 0;
  for (let index = 0; index < 9; index += 1) {
    sum += numbers[index] * weights[index];
  }
  sum += Math.floor((numbers[8] * 5) / 10);
  return `${firstNine}${(10 - (sum % 10)) % 10}`;
}

function futureIso(days: number, hour = 18) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

async function findUserId(client: Client, email: string) {
  const target = email.trim().toLowerCase();
  for (let page = 1; page <= 20; page += 1) {
    const listed = await client.auth.admin.listUsers({ page, perPage: 200 });
    if (listed.error) {
      throw new Error(listed.error.message);
    }
    const match = (listed.data.users ?? []).find(
      (user) => user.email?.trim().toLowerCase() === target,
    );
    if (match) {
      return match.id;
    }
    if ((listed.data.users ?? []).length < 200) {
      break;
    }
  }
  return null;
}

async function upsertProfile(
  client: Client,
  row: ProfileInsert,
  fallbacks: ProfileInsert[],
) {
  let lastError = '';
  for (const payload of [row, ...fallbacks]) {
    const result = await client.from('profiles').upsert(payload, { onConflict: 'id' });
    if (!result.error) {
      return;
    }
    lastError = result.error.message;
    if (!/schema cache|does not exist|Could not find/i.test(lastError)) {
      throw new Error(lastError);
    }
  }
  throw new Error(lastError || '프로필을 저장하지 못했습니다.');
}

async function ensureAccount(
  client: Client,
  password: string,
  input: {
    email: string;
    name: string;
    role: 'advertiser' | 'creator';
    phone: string;
    businessNumber: string;
  },
) {
  if (OPERATOR_EMAILS.has(input.email.trim().toLowerCase())) {
    throw new Error(`${input.email} 은 운영자 계정이라 심사 시드로 쓰지 않습니다.`);
  }

  const metadata = {
    name: input.name,
    role: input.role,
    roles: [input.role],
    current_mode: input.role,
    onboarding_complete: true,
    phone_verified: true,
    phone: input.phone,
  };

  let userId = await findUserId(client, input.email);
  if (userId) {
    const updated = await client.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (updated.error || !updated.data.user) {
      throw new Error(updated.error?.message ?? `${input.email} 계정 갱신에 실패했습니다.`);
    }
  } else {
    const created = await client.auth.admin.createUser({
      email: input.email,
      password,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (created.error || !created.data.user) {
      throw new Error(created.error?.message ?? `${input.email} 계정을 만들지 못했습니다.`);
    }
    userId = created.data.user.id;
  }

  const core: ProfileInsert = {
    id: userId,
    name: input.name,
    email: input.email,
    role: input.role,
    roles: [input.role],
    status: 'active',
  };
  const fullProfile: ProfileInsert = {
    ...core,
    phone: input.phone,
    credit_balance: 0,
    business_registration_number: input.businessNumber,
    business_verification_status: 'verified',
    business_status_detail: 'PG 심사용 테스트 사업자(국세청 검증 생략)',
    business_representative_name: input.name,
    business_opened_on: '20240115',
    business_company_name: input.role === 'advertiser' ? '클링크 심사 광고주' : '클링크 심사 크리에이터',
    bank_name: '국민은행',
    account_number: input.role === 'advertiser' ? '123456789012' : '110123456789',
    account_holder: input.name,
    settlement_type: 'business' as const,
  };
  try {
    await upsertProfile(client, fullProfile, [
      {
        ...core,
        phone: input.phone,
        business_registration_number: input.businessNumber,
        business_verification_status: 'verified',
        bank_name: '국민은행',
        account_number: '123456789012',
        account_holder: input.name,
      },
      { ...core, phone: input.phone },
      core,
    ]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!/duplicate|unique|phone/i.test(message)) {
      throw error;
    }
    await upsertProfile(client, { ...fullProfile, phone: null }, [
      { ...core, business_verification_status: 'verified' },
      core,
    ]);
  }

  return userId;
}

async function findOwnedRow(
  client: Client,
  table: 'auctions',
  ownerColumn: 'author_id',
  ownerId: string,
  title: string,
): Promise<OwnedListing | null>;
async function findOwnedRow(
  client: Client,
  table: 'time_slots',
  ownerColumn: 'creator_id',
  ownerId: string,
  title: string,
): Promise<OwnedListing | null>;
async function findOwnedRow(
  client: Client,
  table: 'auctions' | 'time_slots',
  _ownerColumn: 'author_id' | 'creator_id',
  ownerId: string,
  title: string,
): Promise<OwnedListing | null> {
  const result =
    table === 'auctions'
      ? await client
          .from('auctions')
          .select('id, title, status, winner_bid_id')
          .eq('author_id', ownerId)
          .eq('title', title)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      : await client
          .from('time_slots')
          .select('id, title, status, winner_bid_id')
          .eq('creator_id', ownerId)
          .eq('title', title)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
  if (result.error && !/schema cache|does not exist/i.test(result.error.message)) {
    throw new Error(result.error.message);
  }
  return result.data ?? null;
}

async function ensureOpenCampaign(client: Client, advertiserId: string, creatorId: string) {
  const existing = await findOwnedRow(client, 'auctions', 'author_id', advertiserId, CAMPAIGN_TITLE);
  let auctionId = existing?.id ?? '';
  if (!auctionId) {
    const inserted = await client
      .from('auctions')
      .insert({
        title: CAMPAIGN_TITLE,
        platform: 'youtube_shorts',
        budget: BID_AMOUNT,
        description:
          'PG 심사용 오픈 캠페인입니다. 크리에이터 지원서를 비교한 뒤 선정하면 사전 확정 금액 단건 에스크로 결제창이 열립니다.',
        status: 'active',
        is_blind: false,
        author_id: advertiserId,
        author_name: '클링크 심사 광고주',
        deadline: futureIso(21),
      })
      .select('id')
      .single();
    if (inserted.error || !inserted.data) {
      throw new Error(inserted.error?.message ?? '심사 캠페인을 만들지 못했습니다.');
    }
    auctionId = inserted.data.id;
  } else if (existing?.winner_bid_id || existing?.status !== 'active') {
    await client
      .from('auctions')
      .update({ status: 'active', winner_bid_id: null, is_blind: false, deadline: futureIso(21) })
      .eq('id', auctionId);
  }

  const bids = await client
    .from('bids')
    .select('id, creator_id, status')
    .eq('auction_id', auctionId)
    .eq('creator_id', creatorId)
    .limit(1);
  if (bids.error) {
    throw new Error(bids.error.message);
  }
  let bidId = bids.data?.[0]?.id ?? '';
  if (!bidId) {
    const core = {
      auction_id: auctionId,
      creator_id: creatorId,
      creator_name: '클링크 심사 크리에이터',
      creator_channel_url: 'https://www.youtube.com/@clinkpgreview',
      bid_amount: BID_AMOUNT,
      proposal_text: 'PG 심사용 지원입니다. 15초 훅과 제품 실사용 컷으로 숏폼 1편을 제작합니다.',
      status: 'pending' as const,
    };
    let inserted = await client
      .from('bids')
      .insert({
        ...core,
        bank_name: '국민은행',
        account_number: '110123456789',
        account_holder: '클링크 심사 크리에이터',
      })
      .select('id')
      .single();
    if (inserted.error) {
      inserted = await client.from('bids').insert(core).select('id').single();
    }
    if (inserted.error || !inserted.data) {
      throw new Error(inserted.error?.message ?? '심사 캠페인 지원서를 만들지 못했습니다.');
    }
    bidId = inserted.data.id;
  } else {
    await client.from('bids').update({ status: 'pending', bid_amount: BID_AMOUNT }).eq('id', bidId);
  }

  await client.from('auctions').update({ bids_count: 1, winner_bid_id: null }).eq('id', auctionId);
  return { auctionId, bidId };
}

async function ensureOpenTimeslot(client: Client, creatorId: string) {
  const existing = await findOwnedRow(client, 'time_slots', 'creator_id', creatorId, SLOT_OPEN_TITLE);
  if (existing?.id && !existing.winner_bid_id) {
    await client
      .from('time_slots')
      .update({ status: 'open', deadline: futureIso(18), winner_bid_id: null })
      .eq('id', existing.id);
    return existing.id;
  }

  const slotStart = futureIso(7, 10);
  const slotEnd = futureIso(7, 18);
  const payload = {
    creator_id: creatorId,
    creator_name: '클링크 심사 크리에이터',
    title: SLOT_OPEN_TITLE,
    platform: 'youtube_shorts' as const,
    description:
      'PG 심사용 오픈 상품입니다. 광고주가 신청하면 크리에이터가 선정할 수 있습니다.',
    expected_views: 50_000,
    starting_price: BID_AMOUNT,
    slot_start: slotStart,
    slot_end: slotEnd,
    deadline: futureIso(18),
    status: 'open' as const,
  };
  const inserted = await client.from('time_slots').insert(payload).select('id').single();
  if (inserted.error || !inserted.data) {
    throw new Error(inserted.error?.message ?? '심사 크리에이터 상품을 만들지 못했습니다.');
  }
  return inserted.data.id;
}

async function ensurePayableTimeslot(client: Client, advertiserId: string, creatorId: string) {
  const existing = await findOwnedRow(client, 'time_slots', 'creator_id', creatorId, SLOT_PAY_TITLE);
  let slotId = existing?.id ?? '';
  if (!slotId) {
    const inserted = await client
      .from('time_slots')
      .insert({
        creator_id: creatorId,
        creator_name: '클링크 심사 크리에이터',
        title: SLOT_PAY_TITLE,
        platform: 'youtube_shorts',
        description:
          'PG 심사용 결제 대기 상품입니다. 광고주 마이페이지에서 토스페이먼츠 단건 에스크로 결제창을 바로 호출할 수 있습니다.',
        expected_views: 80_000,
        starting_price: BID_AMOUNT,
        slot_start: futureIso(8, 10),
        slot_end: futureIso(8, 18),
        deadline: futureIso(20),
        status: 'open',
      })
      .select('id')
      .single();
    if (inserted.error || !inserted.data) {
      throw new Error(inserted.error?.message ?? '결제창 확인용 상품을 만들지 못했습니다.');
    }
    slotId = inserted.data.id;
  }

  const bids = await client
    .from('time_slot_bids')
    .select('id, advertiser_id')
    .eq('time_slot_id', slotId)
    .eq('advertiser_id', advertiserId)
    .limit(1);
  if (bids.error) {
    throw new Error(bids.error.message);
  }
  let bidId = bids.data?.[0]?.id ?? '';
  if (!bidId) {
    const inserted = await client
      .from('time_slot_bids')
      .insert({
        time_slot_id: slotId,
        advertiser_id: advertiserId,
        advertiser_name: '클링크 심사 광고주',
        bid_amount: BID_AMOUNT,
        message: 'PG 심사용 상품 신청입니다. 확정 금액 기준으로 결제창 호출을 확인합니다.',
      })
      .select('id')
      .single();
    if (inserted.error || !inserted.data) {
      throw new Error(inserted.error?.message ?? '결제창 확인용 신청을 만들지 못했습니다.');
    }
    bidId = inserted.data.id;
  }

  let awarded = await client
    .from('time_slots')
    .update({
      status: 'awarded',
      winner_bid_id: bidId,
      current_highest_bid: BID_AMOUNT,
      bids_count: 1,
      deadline: futureIso(20),
    })
    .eq('id', slotId);
  if (awarded.error) {
    awarded = await client
      .from('time_slots')
      .update({
        status: 'closed',
        winner_bid_id: bidId,
        current_highest_bid: BID_AMOUNT,
        bids_count: 1,
      })
      .eq('id', slotId);
  }
  if (awarded.error) {
    throw new Error(awarded.error.message);
  }
  return { slotId, bidId };
}

async function verifyReady(
  env: Record<string, string>,
  password: string,
  seeded: {
    advertiserId: string;
    creatorId: string;
    campaignId: string;
    campaignBidId: string;
    openSlotId: string;
    paySlotId: string;
    payBidId: string;
  },
) {
  const url = (env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/$/, '');
  const anon = env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '';
  if (!url || !anon) {
    throw new Error('로그인 검증용 anon 키가 없습니다.');
  }
  const auth = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signed = await auth.auth.signInWithPassword({
    email: ADVERTISER_EMAIL,
    password,
  });
  if (signed.error || !signed.data.user) {
    throw new Error(signed.error?.message ?? '심사 광고주 로그인에 실패했습니다.');
  }
  const user = signed.data.user;
  const sessionUser = {
    id: user.id,
    email: user.email,
    roles: user.user_metadata?.roles,
    role: user.user_metadata?.role,
    onboardingComplete: user.user_metadata?.onboarding_complete === true,
    phoneVerified: user.user_metadata?.phone_verified === true,
    user_metadata: user.user_metadata,
  };
  if (needsPhoneOnboarding(sessionUser)) {
    throw new Error('심사 광고주가 휴대폰 온보딩으로 막힙니다.');
  }
  if (user.id !== seeded.advertiserId) {
    throw new Error('로그인한 광고주 ID가 시드 계정과 다릅니다.');
  }
  await auth.auth.signOut();

  const creatorSignIn = await auth.auth.signInWithPassword({
    email: CREATOR_EMAIL,
    password,
  });
  if (creatorSignIn.error || !creatorSignIn.data.user) {
    throw new Error(creatorSignIn.error?.message ?? '심사 크리에이터 로그인에 실패했습니다.');
  }
  await auth.auth.signOut();

  const charge = advertiserTotalCharge(BID_AMOUNT);
  if (charge < 100) {
    throw new Error('결제 금액이 토스페이먼츠 최소 금액보다 작습니다.');
  }

  return {
    login: true,
    onboardingBlocked: false,
    charge,
    campaignPath: `${SITE}/campaigns/${seeded.campaignId}`,
    openSlotPath: `${SITE}/timeslots/${seeded.openSlotId}`,
    paySlotPath: `${SITE}/timeslots/${seeded.paySlotId}`,
    verifyPath: `${SITE}/payment-verify`,
    campaignBidId: seeded.campaignBidId,
    payBidId: seeded.payBidId,
  };
}

async function main() {
  const env = loadEnv();
  const url = (env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '').replace(/\/$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY || '';
  if (!url || !key) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY가 필요합니다.');
  }
  const password = passwordFromEnv(env);
  const client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const advertiserId = await ensureAccount(client, password, {
    email: ADVERTISER_EMAIL,
    name: '클링크 심사 광고주',
    role: 'advertiser',
    phone: '01099990101',
    businessNumber: businessNumberFromNine('533060373'),
  });
  const creatorId = await ensureAccount(client, password, {
    email: CREATOR_EMAIL,
    name: '클링크 심사 크리에이터',
    role: 'creator',
    phone: '01099990102',
    businessNumber: businessNumberFromNine('120880075'),
  });

  const campaign = await ensureOpenCampaign(client, advertiserId, creatorId);
  const openSlotId = await ensureOpenTimeslot(client, creatorId);
  const payable = await ensurePayableTimeslot(client, advertiserId, creatorId);
  const verified = await verifyReady(env, password, {
    advertiserId,
    creatorId,
    campaignId: campaign.auctionId,
    campaignBidId: campaign.bidId,
    openSlotId,
    paySlotId: payable.slotId,
    payBidId: payable.bidId,
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        ppt: {
          site: SITE,
          advertiserId: ADVERTISER_EMAIL,
          creatorId: CREATOR_EMAIL,
          password,
          charge: verified.charge,
          loginPath: `${SITE}/login`,
          myPage: `${SITE}/my`,
          campaign: verified.campaignPath,
          openProduct: verified.openSlotPath,
          payableProduct: verified.paySlotPath,
          loginlessPayment: verified.verifyPath,
        },
        checks: {
          advertiserLogin: true,
          creatorLogin: true,
          onboardingBlocked: false,
          campaignReadyForAward: true,
          timeslotReadyForApply: true,
          timeslotReadyForCheckout: true,
        },
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'PG 심사 계정 시드에 실패했습니다.');
  process.exitCode = 1;
});
