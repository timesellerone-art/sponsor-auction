import { rethrowPrerenderError } from '@/lib/prerender-error';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { describeTossSecret, getTossClientKey, getTossSecretKey, isTossSecretConfigured } from '@/lib/payments/env';
import { productionTossLiveKeyError } from '@/lib/launch-env';
import {
  PAYMENT_INTENT_COOKIE,
  getIntent,
  putIntent,
  resolveIntent,
  updateIntent,
} from '@/lib/payments/intent';
import { getBidsByAuctionId } from '@/lib/auctions';
import { listTimeSlotBids } from '@/lib/timeslots';
import { holdCampaignPayment, releaseCampaignPaymentIfOpen } from '@/lib/campaign-credit';
import { advertiserTotalCharge } from '@/lib/fees';
import { createAdminClient } from '@/lib/supabase/admin';
import { isUuid } from '@/lib/uuid';
import { canPreparePayment, getPaymentActor } from '@/lib/payments/guard';
import { finalizeConfirmedPayment } from '@/lib/payments/finalize';
import { loadPaymentByOrderId, persistPayment } from '@/lib/payments/persist';
import { confirmTossPayment, isDemoPaymentKey } from '@/lib/payments/toss';
import { captureException } from '@/lib/monitoring';
import { paymentDbConfigForRequest } from '@/lib/supabase/payment-config';
import { hasAuthRole } from '@/types/auth';
import type { ConfirmPaymentInput, ConfirmPaymentResult } from '@/types/payment';


async function unwindCampaignCredit(
  order: { orderId: string; auctionId: string; bidId: string } | null,
  reason: string,
) {
  if (!order?.orderId) {
    return;
  }
  const admin = createAdminClient();
  if (!admin) {
    console.error('[SponsorAuction] 캠페인 크레딧 복구 생략: 관리자 클라이언트 없음', {
      orderId: order.orderId,
    });
    return;
  }
  const released = await releaseCampaignPaymentIfOpen(admin, { ...order, reason });
  if (!released.ok) {
    console.error('[SponsorAuction] 캠페인 크레딧 복구 실패', {
      orderId: order.orderId,
      code: released.code,
    });
  }
}

function jsonError(
  status: number,
  errorCode: string,
  errorMessage: string,
  extra?: Record<string, unknown>,
) {
  return NextResponse.json(
    {
      error: `[${errorCode}] ${errorMessage}`,
      errorCode,
      errorMessage,
      ...extra,
    },
    { status },
  );
}

async function resolveAwardBidAmount(auctionId: string, bidId: string): Promise<number | null> {
  if (!auctionId.trim() || !bidId.trim()) {
    return null;
  }

  try {
    const result = await getBidsByAuctionId(auctionId);
    const bid = (result.data ?? []).find((item) => item.id === bidId);
    if (bid && bid.bidAmount > 0) {
      return Math.round(bid.bidAmount);
    }
  } catch (error) {
    rethrowPrerenderError(error);
    console.warn('[SponsorAuction] 낙찰가 조회에 실패했습니다.', error);
  }

  try {
    const slotBids = await listTimeSlotBids(auctionId);
    const slotBid = (slotBids.data ?? []).find((item) => item.id === bidId);
    if (slotBid && slotBid.bidAmount > 0) {
      return Math.round(slotBid.bidAmount);
    }
  } catch (error) {
    rethrowPrerenderError(error);
    console.warn('[SponsorAuction] 크리에이터 상품 낙찰가 조회에 실패했습니다.', error);
  }

  return null;
}

function parseBody(value: unknown): ConfirmPaymentInput | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const body = value as Record<string, unknown>;
  const paymentKey = typeof body.paymentKey === 'string' ? body.paymentKey.trim() : '';
  const orderId = typeof body.orderId === 'string' ? body.orderId.trim() : '';
  const amount = Number(body.amount);
  const supabaseUrl = typeof body.supabaseUrl === 'string' ? body.supabaseUrl.trim() : '';
  const supabaseAnonKey = typeof body.supabaseAnonKey === 'string' ? body.supabaseAnonKey.trim() : '';
  const auctionId =
    (typeof body.auctionId === 'string' ? body.auctionId.trim() : '') ||
    (typeof body.auction_id === 'string' ? body.auction_id.trim() : '');
  const bidId =
    (typeof body.bidId === 'string' ? body.bidId.trim() : '') ||
    (typeof body.bid_id === 'string' ? body.bid_id.trim() : '');

  if (!paymentKey || !orderId || !Number.isInteger(amount) || amount <= 0) {
    return null;
  }

  return { paymentKey, orderId, amount, auctionId, bidId, supabaseUrl, supabaseAnonKey };
}

export async function POST(request: Request) {
  let creditOrder: { orderId: string; auctionId: string; bidId: string } | null = null;
  try {
    const actor = await getPaymentActor();
    if (!actor) {
      return jsonError(401, 'UNAUTHORIZED', '결제를 승인하려면 로그인해 주세요.');
    }
    if (!canPreparePayment(actor)) {
      return jsonError(403, 'FORBIDDEN', '결제 승인은 광고주 계정만 할 수 있습니다.');
    }

    const parsed = parseBody(await request.json().catch(() => null));
    if (!parsed) {
      console.error('[SponsorAuction] 결제 승인 요청 본문이 올바르지 않습니다.');
      return jsonError(400, 'INVALID_CONFIRM_BODY', '결제 승인 정보가 올바르지 않습니다.');
    }

    const dbConfig = await paymentDbConfigForRequest({
      supabaseUrl: parsed.supabaseUrl,
      supabaseAnonKey: parsed.supabaseAnonKey,
    });

    const tossSecretKind = describeTossSecret(getTossSecretKey()).kind;
    const liveKeyError = productionTossLiveKeyError(process.env, {
      clientKey: getTossClientKey(),
      secretKey: getTossSecretKey(),
    });
    if (liveKeyError) {
      console.error('[SponsorAuction] 결제 승인 거부: 운영 라이브 키 아님', {
        orderId: parsed.orderId,
        liveKeyError,
        tossSecretKind,
      });
      return jsonError(
        503,
        liveKeyError,
        liveKeyError === 'TOSS_TEST_KEY_IN_PRODUCTION'
          ? '운영 환경에는 토스페이먼츠 live_ 키를 등록해야 합니다.'
          : '운영 환경에 토스페이먼츠 라이브 키가 없습니다.',
      );
    }

    console.info('[SponsorAuction] 결제 승인 요청', {
      orderId: parsed.orderId,
      amount: parsed.amount,
      auctionId: parsed.auctionId,
      bidId: parsed.bidId,
      paymentKeyPrefix: parsed.paymentKey.slice(0, 8),
      tossSecretConfigured: isTossSecretConfigured(),
      tossSecretKind,
      supabase: {
        hasUrl: Boolean(dbConfig.url),
        hasServiceKey: Boolean(dbConfig.serviceKey),
        hasAnonKey: Boolean(dbConfig.anonKey),
        usedClientFallback: Boolean(parsed.supabaseUrl && !process.env.NEXT_PUBLIC_SUPABASE_URL),
      },
    });

    const cookieStore = await cookies();
    let intent = resolveIntent(
      parsed.orderId,
      cookieStore.get(PAYMENT_INTENT_COOKIE)?.value,
    );

    if (!intent) {
      const stored = await loadPaymentByOrderId(parsed.orderId, dbConfig);
      if (stored) {
        intent = {
          orderId: stored.orderId,
          auctionId: stored.auctionId,
          bidId: stored.bidId,
          amount: stored.amount,
          orderName: stored.orderName,
          status: stored.status,
          paymentKey: stored.paymentKey,
          createdAt: Date.now(),
        };
        putIntent(intent);
      }
    }

    const auctionId = parsed.auctionId || intent?.auctionId || '';
    const bidId = parsed.bidId || intent?.bidId || '';

    if (!intent && auctionId && bidId && isDemoPaymentKey(parsed.paymentKey)) {
      intent = {
        orderId: parsed.orderId,
        auctionId,
        bidId,
        amount: parsed.amount,
        // 원본: 캠페인 매칭
        orderName: '캠페인 제작 용역',
        status: 'pending',
        paymentKey: null,
        createdAt: Date.now(),
      };
      putIntent(intent);
    }

    if (!intent) {
      console.error('[SponsorAuction] 결제 승인 실패: intent 없음', {
        orderId: parsed.orderId,
        amount: parsed.amount,
        auctionId,
        bidId,
      });
      return jsonError(
        409,
        'INTENT_NOT_FOUND',
        '결제 요청이 만료되었거나 찾을 수 없습니다. 선정은 진행되지 않았습니다.',
      );
    }

    intent = {
      ...intent,
      auctionId: auctionId || intent.auctionId,
      bidId: bidId || intent.bidId,
    };
    putIntent(intent);

    creditOrder = {
      orderId: intent.orderId,
      auctionId: intent.auctionId,
      bidId: intent.bidId,
    };

    if (!intent.auctionId || !intent.bidId) {
      console.error('[SponsorAuction] 결제 승인 실패: auctionId/bidId 없음', {
        orderId: parsed.orderId,
        auctionId: intent.auctionId,
        bidId: intent.bidId,
      });
      await unwindCampaignCredit(creditOrder, '캠페인 정보 없이 결제 승인이 거절되어 크레딧 복구');
      return jsonError(
        400,
        'PAYMENT_IDS_MISSING',
        '캠페인/제안 정보가 없어 결제를 확정할 수 없습니다. 선정은 진행되지 않았습니다.',
      );
    }

    const existing = getIntent(intent.orderId);
    if (existing?.status === 'confirmed') {
      if (existing.paymentKey && existing.paymentKey !== parsed.paymentKey) {
        console.error('[SponsorAuction] 결제 승인 실패: 이미 다른 paymentKey로 처리됨', {
          orderId: parsed.orderId,
        });
        await unwindCampaignCredit(creditOrder, '다른 결제 키로 처리된 주문의 미채택 크레딧 복구');
        return jsonError(
          409,
          'ALREADY_CONFIRMED_OTHER_KEY',
          '이미 다른 결제로 처리된 주문입니다.',
        );
      }

      const replayKey = existing.paymentKey ?? parsed.paymentKey;
      const replay = await finalizeConfirmedPayment(intent, replayKey, dbConfig, {
        allowUnsaved: isDemoPaymentKey(parsed.paymentKey),
      });
      if (!replay.ok) {
        captureException(new Error(replay.errorMessage), {
          area: 'payment_confirm',
          errorCode: replay.errorCode,
          orderId: parsed.orderId,
        });
        await unwindCampaignCredit(creditOrder, '재승인 중 채택 실패로 크레딧 복구');
        return jsonError(500, replay.errorCode, replay.errorMessage, {
          supabaseError: replay.supabaseError,
        });
      }
      const replayResult: ConfirmPaymentResult = {
        orderId: intent.orderId,
        auctionId: intent.auctionId,
        bidId: intent.bidId,
        amount: intent.amount,
        paymentKey: replayKey,
        alreadyConfirmed: true,
        saved: replay.saved,
        taxInvoice: replay.taxInvoice,
      };
      return NextResponse.json(replayResult, { status: 200 });
    }

    if (existing?.status === 'failed' || existing?.status === 'expired') {
      console.error('[SponsorAuction] 결제 승인 실패: 이미 취소/만료', {
        orderId: parsed.orderId,
        status: existing.status,
      });
      await unwindCampaignCredit(creditOrder, '취소되었거나 만료된 결제의 크레딧 복구');
      return jsonError(
        409,
        'INTENT_NOT_PENDING',
        '이미 취소되었거나 만료된 결제입니다. 선정은 진행되지 않았습니다.',
      );
    }

    const lookedUpBidAmount = await resolveAwardBidAmount(intent.auctionId, intent.bidId);
    const storedBidAmount =
      typeof intent.bidAmount === 'number' && intent.bidAmount > 0 ? intent.bidAmount : null;
    const bidAmount = lookedUpBidAmount ?? storedBidAmount;

    if (typeof bidAmount === 'number' && bidAmount > 0) {
      const expectedAmount = advertiserTotalCharge(bidAmount);
      if (parsed.amount !== expectedAmount || intent.amount !== expectedAmount) {
        console.error('[SponsorAuction] 결제 승인 실패: 낙찰가 수수료 금액 불일치', {
          orderId: parsed.orderId,
          requestedAmount: parsed.amount,
          intentAmount: intent.amount,
          bidAmount,
          expectedAmount,
        });
        updateIntent(intent.orderId, { status: 'failed' });
        await persistPayment(intent, 'failed', parsed.paymentKey, dbConfig);
        await unwindCampaignCredit(creditOrder, '수수료 금액 불일치로 크레딧 복구');
        return jsonError(
          400,
          'AMOUNT_MISMATCH',
          '결제 금액이 확정 지급액과 수수료 정책에 맞지 않습니다. 선정은 진행되지 않았습니다.',
        );
      }
    }

    if (intent.amount !== parsed.amount) {
      console.error('[SponsorAuction] 결제 승인 실패: 금액 불일치', {
        orderId: parsed.orderId,
        requestedAmount: parsed.amount,
        intentAmount: intent.amount,
      });
      updateIntent(intent.orderId, { status: 'failed' });
      await persistPayment(intent, 'failed', parsed.paymentKey, dbConfig);
      await unwindCampaignCredit(creditOrder, '주문 금액 불일치로 크레딧 복구');
      return jsonError(
        400,
        'AMOUNT_MISMATCH',
        '결제 금액이 주문 정보와 일치하지 않습니다. 선정은 진행되지 않았습니다.',
      );
    }

    if (isUuid(intent.auctionId) && isUuid(intent.bidId)) {
      const admin = createAdminClient();
      if (!admin) {
        await unwindCampaignCredit(creditOrder, '크레딧 원장을 열지 못해 결제 승인을 취소');
        return jsonError(
          503,
          'CREDIT_LEDGER_UNAVAILABLE',
          '결제 원장을 확인하지 못했습니다. 선정은 진행되지 않았습니다.',
        );
      }
      const held = await holdCampaignPayment(admin, {
        orderId: intent.orderId,
        auctionId: intent.auctionId,
        bidId: intent.bidId,
        actorUserId: actor.userId,
        actorIsAdmin: hasAuthRole(actor, 'admin'),
      });
      if (!held.ok) {
        if (held.code !== 'INSUFFICIENT_CREDIT') {
          const status =
            held.code === 'FORBIDDEN' ? 403 : held.code === 'ALREADY_AWARDED' ? 409 : 400;
          return jsonError(status, held.code, held.message);
        }
      }
      if (held.ok && !held.skipped && held.amount !== parsed.amount) {
        await unwindCampaignCredit(creditOrder, '승인 금액이 차감 금액과 달라 크레딧 복구');
        return jsonError(
          400,
          'AMOUNT_MISMATCH',
          '결제 금액이 확정 지급액과 수수료에 맞지 않습니다. 선정은 진행되지 않았습니다.',
        );
      }
    }

    const demoAllowed =
      !liveKeyError &&
      !isTossSecretConfigured() &&
      isDemoPaymentKey(parsed.paymentKey);
    if (!demoAllowed) {
      if (!isTossSecretConfigured()) {
        updateIntent(intent.orderId, { status: 'failed', paymentKey: parsed.paymentKey });
        console.error('[SponsorAuction] 결제 승인 실패: TOSS_SECRET_KEY 없음', {
          orderId: parsed.orderId,
        });
        await unwindCampaignCredit(creditOrder, '결제 승인 키 없음으로 크레딧 복구');
        return jsonError(
          502,
          'TOSS_SECRET_KEY_MISSING',
          'TOSS_SECRET_KEY가 없어 결제를 승인할 수 없습니다. Vercel 서버 환경 변수에 시크릿 키를 등록해 주세요.',
        );
      }

      const toss = await confirmTossPayment(parsed);
      if (!toss.ok) {
        updateIntent(intent.orderId, { status: 'failed', paymentKey: parsed.paymentKey });
        await persistPayment(intent, 'failed', parsed.paymentKey, dbConfig);
        const errorCode = toss.errorCode || 'TOSS_CONFIRM_FAILED';
        const errorMessage =
          toss.errorMessage || toss.error || '결제 승인에 실패했습니다. 선정은 진행되지 않았습니다.';
        console.error('[SponsorAuction] Toss confirm API 거절', {
          orderId: parsed.orderId,
          amount: parsed.amount,
          errorCode,
          errorMessage,
        });
        captureException(new Error(errorMessage), {
          area: 'payment_confirm',
          errorCode,
          orderId: parsed.orderId,
        });
        await unwindCampaignCredit(creditOrder, '토스 승인 실패로 크레딧 복구');
        return jsonError(402, errorCode, errorMessage, {
          httpStatus: toss.httpStatus,
        });
      }
    }

    const finalized = await finalizeConfirmedPayment(intent, parsed.paymentKey, dbConfig, {
      allowUnsaved: isDemoPaymentKey(parsed.paymentKey),
    });
    if (!finalized.ok) {
      captureException(new Error(finalized.errorMessage), {
        area: 'payment_confirm',
        errorCode: finalized.errorCode,
        orderId: parsed.orderId,
      });
      await unwindCampaignCredit(creditOrder, '채택 저장 실패로 크레딧 복구');
      return jsonError(500, finalized.errorCode, finalized.errorMessage, {
        supabaseError: finalized.supabaseError,
      });
    }

    const result: ConfirmPaymentResult = {
      orderId: intent.orderId,
      auctionId: intent.auctionId,
      bidId: intent.bidId,
      amount: intent.amount,
      paymentKey: parsed.paymentKey,
      alreadyConfirmed: false,
      saved: finalized.saved,
      taxInvoice: finalized.taxInvoice,
    };

    console.info('[SponsorAuction] 결제 승인 완료', {
      orderId: result.orderId,
      auctionId: result.auctionId,
      bidId: result.bidId,
      amount: result.amount,
      demoAllowed,
      saved: result.saved,
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    rethrowPrerenderError(error);
    console.error('[SponsorAuction] 결제 승인 중 예외가 발생했습니다.', error);
    captureException(error, { area: 'payment_confirm' });
    const errorMessage =
      error instanceof Error ? error.message : '결제 승인에 실패했습니다. 선정은 진행되지 않았습니다.';
    await unwindCampaignCredit(creditOrder, '결제 승인 예외로 크레딧 복구');
    return jsonError(500, 'CONFIRM_EXCEPTION', errorMessage);
  }
}
