import type { CreatorTaxKind } from '@/lib/business-registration';
import {
  ADVERTISER_FEE_PERCENT,
  VAT_PERCENT,
  WITHHOLDING_PERCENT,
  creatorFeePolicyCopy,
} from '@/lib/fee-policy';
import { describeSettlementAmounts } from '@/lib/settlement-amounts';
import { formatWon } from '@/lib/utils';

export type FeeBreakdownRole = 'advertiser' | 'creator';

export type FeeBreakdownCardProps = {
  role: FeeBreakdownRole;
  amount: number;
  taxKind?: CreatorTaxKind;
  dealKind?: 'campaign' | 'timeslot';
  dealTitle?: string;
  counterpartyName?: string;
};

function PaymentDealIdentity({
  dealKind,
  dealTitle,
  counterpartyName,
}: {
  dealKind?: 'campaign' | 'timeslot';
  dealTitle?: string;
  counterpartyName?: string;
}) {
  const title = dealTitle?.trim() ?? '';
  const counterpart = counterpartyName?.trim() ?? '';
  if (!dealKind && !title && !counterpart) {
    return null;
  }

  return (
    <div className="space-y-1.5">
      {dealKind ? (
        <span className="inline-flex rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-clink-peach">
          {dealKind === 'timeslot' ? '크리에이터 상품 결제' : '오픈 캠페인 결제'}
        </span>
      ) : null}
      {title ? <p className="text-sm font-semibold leading-5 text-white">{title}</p> : null}
      {counterpart ? (
        <p className="text-xs leading-5 text-white/70">크리에이터: {counterpart}</p>
      ) : null}
    </div>
  );
}

export function FeeBreakdownCard({
  role,
  amount,
  taxKind = 'individual',
  dealKind,
  dealTitle,
  counterpartyName,
}: FeeBreakdownCardProps) {
  const amounts = describeSettlementAmounts(amount, taxKind);
  if (amounts.bidAmount <= 0) {
    return null;
  }

  if (role === 'advertiser') {
    return (
      <section
        className="rounded-2xl border border-clink bg-clink px-4 py-4 text-white"
        aria-label="광고주 수수료 비교"
      >
        <PaymentDealIdentity
          dealKind={dealKind}
          dealTitle={dealTitle}
          counterpartyName={counterpartyName}
        />
        <p
          className={
            dealKind || dealTitle?.trim() || counterpartyName?.trim()
              ? 'mt-3 text-[11px] font-semibold tracking-wide text-clink-peach'
              : 'text-[11px] font-semibold tracking-wide text-clink-peach'
          }
        >
          플랫폼 안전 직거래
        </p>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-white/60">캠페인 확정 용역비</dt>
            <dd className="font-medium tabular-nums text-white">{formatWon(amounts.bidAmount)}</dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-white/60">플랫폼 이용 수수료({ADVERTISER_FEE_PERCENT}%)</dt>
            <dd className="font-medium tabular-nums text-clink-peach">
              +{formatWon(amounts.advertiserFee)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-white/60">공급가액 (용역비 + 수수료)</dt>
            <dd className="font-medium tabular-nums text-white">
              {formatWon(amounts.advertiserSupply)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-white/60">부가가치세(VAT {VAT_PERCENT}%)</dt>
            <dd className="font-medium tabular-nums text-clink-peach">
              +{formatWon(amounts.advertiserVat)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-white/15 pt-2">
            <dt className="font-semibold text-white">최종 단건 결제 금액</dt>
            <dd className="text-base font-bold tabular-nums text-clink-peach">
              {formatWon(amounts.advertiserCharge)}
            </dd>
          </div>
        </dl>
        <p className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-xs leading-5 text-clink-peach">
          사전 확정된 용역비에 플랫폼 이용 수수료 {ADVERTISER_FEE_PERCENT}%와 부가세 {VAT_PERCENT}%를
          더한 금액을 나이스페이 신용카드 단건 결제로 결제합니다.
        </p>
      </section>
    );
  }

  const isBusiness = taxKind === 'business';

  return (
    <section
      className="rounded-2xl border border-clink bg-clink px-4 py-4 text-white"
      aria-label="크리에이터 정산 비교"
    >
      <p className="text-[11px] font-semibold tracking-wide text-clink-peach">구간별 정산 안내</p>
      <dl className="mt-3 space-y-2 text-sm">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-white/60">확정 지급액</dt>
          <dd className="font-medium tabular-nums text-white">{formatWon(amounts.bidAmount)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-white/60">크리에이터 수수료({Math.round(amounts.creatorFeeRate * 100)}% 공제)</dt>
          <dd className="font-medium tabular-nums text-clink-peach">-{formatWon(amounts.creatorFee)}</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-white/60">수수료 공제 후</dt>
          <dd className="font-medium tabular-nums text-white">{formatWon(amounts.finalSettlement)}</dd>
        </div>
        {isBusiness ? (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-white/60">부가세({VAT_PERCENT}% 별도)</dt>
            <dd className="font-medium tabular-nums text-clink-peach">+{formatWon(amounts.vatAmount)}</dd>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <dt className="text-white/60">원천징수({WITHHOLDING_PERCENT}%)</dt>
            <dd className="font-medium tabular-nums text-clink-peach">
              -{formatWon(amounts.withholdingAmount)}
            </dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-white/15 pt-2">
          <dt className="font-semibold text-white">
            {isBusiness ? '실지급액 (VAT 가산)' : '실지급액'}
          </dt>
          <dd className="text-base font-bold tabular-nums text-clink-peach">
            {formatWon(amounts.transferAmount)}
          </dd>
        </div>
      </dl>
      <p className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-xs leading-5 text-clink-peach">
        {creatorFeePolicyCopy()}.{' '}
        {isBusiness
          ? `사업자는 최종 정산액에 VAT ${VAT_PERCENT}% ${formatWon(amounts.vatAmount)}를 별도 가산합니다.`
          : `개인 프리랜서는 ${WITHHOLDING_PERCENT}% 원천징수 ${formatWon(amounts.withholdingAmount)}를 차감합니다.`}
      </p>
    </section>
  );
}
