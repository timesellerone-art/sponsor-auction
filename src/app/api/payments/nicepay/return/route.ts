import { rethrowPrerenderError } from '@/lib/prerender-error';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  isCreditChargeOrderId,
  loadCreditChargeOrder,
  settleCreditCharge,
} from '@/lib/credit-charge';
import { isPaymentVerifyOrderId } from '@/lib/payment-verify';
import { PAYMENT_INTENT_COOKIE, getIntent, resolveIntent } from '@/lib/payments/intent';
import {
  NICEPAY_AUTH_OK,
  approveNicePayPayment,
  parseNicePayAuthResult,
} from '@/lib/payments/nicepay';
import { finalizeConfirmedPayment } from '@/lib/payments/finalize';
import { loadPaymentByOrderId } from '@/lib/payments/persist';
import { createAdminClient } from '@/lib/supabase/admin';
import { paymentDbConfigForRequest } from '@/lib/supabase/payment-config';
import { requestAppOrigin } from '@/lib/site-origin';

function failRedirect(origin: string, reason: string, extra?: Record<string, string>) {
  const params = new URLSearchParams({ code: 'NICEPAY_RETURN_FAILED', message: reason, ...extra });
  return NextResponse.redirect(`${origin}/payments/fail?${params.toString()}`);
}

async function formParams(request: Request) {
  const url = new URL(request.url);
  const merged = new URLSearchParams(url.search);
  if (request.method === 'POST') {
    const contentType = request.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (json) {
        for (const [key, value] of Object.entries(json)) {
          if (typeof value === 'string' || typeof value === 'number') {
            merged.set(key, String(value));
          }
        }
      }
    } else {
      const form = await request.formData().catch(() => null);
      if (form) {
        form.forEach((value, key) => {
          if (typeof value === 'string') {
            merged.set(key, value);
          }
        });
      }
    }
  }
  return merged;
}

async function handleReturn(request: Request) {
  const origin = requestAppOrigin(request);
  try {
    const params = await formParams(request);
    const auth = parseNicePayAuthResult(params);
    if (auth.authResultCode && auth.authResultCode !== NICEPAY_AUTH_OK) {
      const failPath = isPaymentVerifyOrderId(auth.moid) ? '/payment-verify/fail' : '/payments/fail';
      const query = new URLSearchParams({
        code: auth.authResultCode,
        message: auth.authResultMsg || '결제가 취소되었거나 인증에 실패했습니다.',
        orderId: auth.moid,
      });
      return NextResponse.redirect(`${origin}${failPath}?${query.toString()}`);
    }
    if (!auth.authToken || !auth.tid || !auth.moid || !auth.amt) {
      return failRedirect(origin, '나이스페이 인증 결과가 올바르지 않습니다.');
    }

    const approved = await approveNicePayPayment(auth);
    if (!approved.ok) {
      const failPath = isPaymentVerifyOrderId(auth.moid) ? '/payment-verify/fail' : '/payments/fail';
      const query = new URLSearchParams({
        code: approved.resultCode || 'NICEPAY_APPROVE_FAILED',
        message: approved.resultMsg,
        orderId: auth.moid,
      });
      return NextResponse.redirect(`${origin}${failPath}?${query.toString()}`);
    }

    const cookieStore = await cookies();
    const intent =
      resolveIntent(auth.moid, cookieStore.get(PAYMENT_INTENT_COOKIE)?.value) || getIntent(auth.moid);
    const dbConfig = await paymentDbConfigForRequest({});

    if (isPaymentVerifyOrderId(auth.moid)) {
      const query = new URLSearchParams({
        paymentKey: approved.tid,
        orderId: auth.moid,
        amount: String(approved.amount),
        alreadyApproved: '1',
      });
      return NextResponse.redirect(`${origin}/payment-verify/success?${query.toString()}`);
    }

    if (isCreditChargeOrderId(auth.moid)) {
      const admin = createAdminClient();
      if (admin) {
        const order = await loadCreditChargeOrder(admin, auth.moid);
        if (order) {
          await settleCreditCharge(admin, {
            userId: order.userId,
            orderId: auth.moid,
            paymentKey: approved.tid,
            paidAmount: approved.amount,
            outcome: 'confirmed',
          });
        }
      }
      const query = new URLSearchParams({
        paymentKey: approved.tid,
        orderId: auth.moid,
        amount: String(approved.amount),
        alreadyApproved: '1',
      });
      return NextResponse.redirect(`${origin}/my/credits/success?${query.toString()}`);
    }

    const stored = intent || (await loadPaymentByOrderId(auth.moid, dbConfig));
    if (stored) {
      await finalizeConfirmedPayment(
        {
          orderId: stored.orderId,
          auctionId: stored.auctionId,
          bidId: stored.bidId,
          amount: stored.amount,
          orderName: stored.orderName,
        },
        approved.tid,
        dbConfig,
        { allowUnsaved: true },
      );
    }

    const query = new URLSearchParams({
      paymentKey: approved.tid,
      orderId: auth.moid,
      amount: String(approved.amount),
      alreadyApproved: '1',
    });
    if (stored?.auctionId) {
      query.set('auctionId', stored.auctionId);
    }
    if (stored?.bidId) {
      query.set('bidId', stored.bidId);
    }
    return NextResponse.redirect(`${origin}/payments/success?${query.toString()}`);
  } catch (error) {
    rethrowPrerenderError(error);
    console.error('[SponsorAuction] 나이스페이 return 처리 예외', error);
    return failRedirect(origin, '결제 승인 처리 중 오류가 발생했습니다.');
  }
}

export async function GET(request: Request) {
  return handleReturn(request);
}

export async function POST(request: Request) {
  return handleReturn(request);
}
