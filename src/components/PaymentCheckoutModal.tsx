'use client';

import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Loader2, X } from 'lucide-react';
import { EscrowNotice } from '@/components/EscrowNotice';
import { FeeBreakdownCard } from '@/components/fee/FeeBreakdownCard';
import { NicePayForm, startNicePay } from '@/components/NicePayForm';
import { showToast } from '@/components/Toast';
import { REFUND_REQUIRED } from '@/lib/legal';
import { rememberCheckoutContext } from '@/lib/payments/client';
import {
  formatPaymentError,
  formatPaymentToast,
  parsePaymentError,
  serializePaymentError,
  type PaymentErrorInfo,
} from '@/lib/payments/errors';
import { cn } from '@/lib/utils';
import type { PreparePaymentResult } from '@/types/payment';

type PaymentCheckoutModalProps = {
  open: boolean;
  checkout: PreparePaymentResult | null;
  onClose: () => void;
};

export function PaymentCheckoutModal({
  open,
  checkout,
  onClose,
}: PaymentCheckoutModalProps) {
  const titleId = useId();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState<PaymentErrorInfo | null>(null);
  const [agreeRefund, setAgreeRefund] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onClose();
      }
    };
    const onClosePay = () => {
      setBusy(false);
    };
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('nicepay:close', onClosePay);
    setReady(Boolean(checkout?.nicepay));
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('nicepay:close', onClosePay);
    };
  }, [busy, checkout?.nicepay, onClose, open]);

  if (!open || !checkout || typeof document === 'undefined') {
    return null;
  }

  const bidAmount = checkout.bidAmount && checkout.bidAmount > 0 ? checkout.bidAmount : 0;

  const handlePay = async () => {
    if (busy || !ready) {
      return;
    }

    if (!agreeRefund) {
      setRefundError(REFUND_REQUIRED);
      showToast(REFUND_REQUIRED);
      return;
    }

    if (!checkout.auctionId || !checkout.bidId) {
      const info = parsePaymentError({
        code: 'PAYMENT_IDS_MISSING',
        message: '캠페인/지원 정보가 없어 결제를 진행할 수 없습니다.',
      });
      setPayError(info);
      showToast(formatPaymentToast(info).text, 'error', 9000);
      return;
    }

    if (!checkout.nicepay) {
      const info = parsePaymentError({
        code: 'NICEPAY_CHECKOUT_MISSING',
        message: '나이스페이 결제 정보를 준비하지 못했습니다.',
      });
      setPayError(info);
      showToast(formatPaymentToast(info).text, 'error', 9000);
      return;
    }

    setBusy(true);
    setPayError(null);
    rememberCheckoutContext({
      orderId: checkout.orderId,
      auctionId: checkout.auctionId,
      bidId: checkout.bidId,
      amount: checkout.amount,
      kind: checkout.kind,
    });
    try {
      await startNicePay();
    } catch (error) {
      const info = parsePaymentError(error);
      const feedback = formatPaymentToast(info);
      const logPayload = {
        errorCode: info.code,
        errorMessage: info.message,
        kind: info.kind,
        cancelled: info.cancelled,
        aborted: info.aborted,
        orderId: checkout.orderId,
        raw: serializePaymentError(error),
      };

      if (info.kind === 'cancel' || info.aborted) {
        console.info('[SponsorAuction] 결제 취소 또는 중단', logPayload);
      } else {
        console.error('[SponsorAuction] 결제 요청 실패', logPayload);
      }

      if (info.aborted) {
        setBusy(false);
        return;
      }

      setPayError(info);
      showToast(feedback.text, feedback.variant, 9000);
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center overflow-y-auto bg-zinc-950/50 p-4"
      onClick={busy ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative my-auto flex max-h-[85vh] w-full max-w-lg min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        {checkout.nicepay ? <NicePayForm checkout={checkout.nicepay} /> : null}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-zinc-200 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-zinc-950">
              단건 용역 결제
            </h2>
            <p className="mt-0.5 truncate text-xs text-zinc-500">
              {checkout.orderName} · 주문 {checkout.orderId}
            </p>
          </div>
          <button
            type="button"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 disabled:opacity-50"
            aria-label="닫기"
            disabled={busy}
            onClick={onClose}
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          <FeeBreakdownCard
            role="advertiser"
            amount={bidAmount}
            dealKind={checkout.kind}
            dealTitle={checkout.dealTitle || checkout.orderName}
            counterpartyName={checkout.counterpartyName}
          />
          <p className="text-xs text-zinc-500">
            사전 확정된 단건 용역 대금(공급가액 + 수수료 + 부가세)을 나이스페이 신용카드로
            결제합니다. 결제 완료 후에만 제작 용역 계약이 확정됩니다.
          </p>
          <EscrowNotice />

          {payError ? (
            <div
              role="alert"
              className={cn(
                'rounded-xl border px-4 py-3 text-sm leading-6',
                payError.kind === 'cancel'
                  ? 'border-amber-200 bg-amber-50 text-amber-950'
                  : 'border-rose-200 bg-rose-50 text-rose-950',
              )}
            >
              <p className="font-semibold">
                {payError.kind === 'cancel' ? '결제를 취소했습니다' : '결제에 실패했습니다'}
              </p>
              <p className="mt-1 font-mono text-xs">{formatPaymentError(payError)}</p>
              <p className="mt-1 text-xs text-zinc-600">{payError.hint}</p>
            </div>
          ) : null}

          <p className="rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-700">
            결제하기를 누르면 나이스페이 신용카드 결제창이 열립니다.
          </p>

          <label className="flex items-start gap-2 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-3 text-sm text-zinc-800">
            <input
              type="checkbox"
              checked={agreeRefund}
              onChange={(event) => {
                setAgreeRefund(event.target.checked);
                if (event.target.checked) {
                  setRefundError(null);
                }
              }}
              className="mt-0.5 size-4 shrink-0 accent-clink"
              aria-label="구매 조건 확인 및 환불 규정에 동의합니다"
            />
            <span>
              구매 조건 확인 및{' '}
              <Link
                href="/refund"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-clink-accent hover:underline"
              >
                환불·취소 정책
              </Link>
              에 동의합니다 (필수)
            </span>
          </label>
          {refundError ? (
            <p className="text-xs text-rose-600" role="alert">
              {refundError}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 gap-2 border-t border-zinc-200 px-4 py-3 sm:px-5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-11 flex-1 items-center justify-center rounded-full border border-zinc-200 text-sm font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            disabled={busy || !ready || !agreeRefund || !checkout.nicepay}
            onClick={() => {
              void handlePay();
            }}
            className="inline-flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-full bg-clink text-sm font-semibold text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-zinc-300"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {busy ? '결제 요청 중...' : '결제하기'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
