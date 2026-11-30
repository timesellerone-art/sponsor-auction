'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Loader2 } from 'lucide-react';
import { AdminCopyText } from '@/components/admin/AdminCopyText';
import { AdminEmptyState } from '@/components/admin/AdminEmptyState';
import { AdminFilterBar } from '@/components/admin/AdminFilterBar';
import { AdminPayoutTaxModal } from '@/components/admin/AdminPayoutTaxModal';
import { showToast } from '@/components/Toast';
import { sortByAdminList, type AdminListSort } from '@/lib/admin-csv';
import { downloadPayoutTransferXlsx } from '@/lib/payout-transfer-xlsx';
import {
  enrichPayout,
  filterPayoutsByPeriod,
  summarizePayouts,
} from '@/lib/payout-stats';
import { formatSeoulDateLabel } from '@/lib/business-days';
import { formatSettlementAccount } from '@/lib/settlement-account';
import { WITHHOLDING_PERCENT } from '@/lib/fee-policy';
import { applyPaidPayoutLocal } from '@/lib/payouts';
import { formatAdminTimestamp, formatWon } from '@/lib/utils';
import { PAYOUT_DEAL_KIND_LABEL, resolvePayoutDealKind } from '@/lib/timeslot-deal';
import type {
  PayoutAdminFilter,
  PayoutDealKindFilter,
  PayoutItem,
  PayoutPeriodFilter,
  PayoutStatus,
} from '@/types/admin';

const STATUS_LABEL: Record<PayoutStatus, string> = {
  pending: '지급 대기',
  paid: '지급 완료',
  cancelled: '취소/무효',
  hold: '보류',
};

const STATUS_FILTERS: { id: PayoutAdminFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'pending', label: '지급 대기' },
  { id: 'paid', label: '지급 완료' },
  { id: 'cancelled', label: '취소/무효' },
  { id: 'hold', label: '보류' },
];

const PERIODS: { id: PayoutPeriodFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'today', label: '오늘' },
  { id: '7d', label: '최근 7일' },
  { id: 'month', label: '이번 달' },
  { id: 'range', label: '날짜 범위' },
];

const DEAL_KIND_FILTERS: { id: PayoutDealKindFilter; label: string }[] = [
  { id: 'all', label: '전체 거래' },
  { id: 'campaign', label: '오픈 캠페인' },
  { id: 'timeslot', label: '크리에이터 상품' },
];

function payoutStatusClass(status: PayoutStatus) {
  if (status === 'cancelled') {
    return 'bg-zinc-100 text-zinc-600';
  }
  if (status === 'hold') {
    return 'bg-rose-50 text-rose-700';
  }
  if (status === 'pending') {
    return 'bg-amber-50 text-amber-800';
  }
  return 'bg-clink-peach text-clink-accent';
}

function PayoutManageButtons({
  payout,
  pending,
  held,
  cancelled,
  busy,
  anyBusy,
  compact,
  onApprove,
  onHold,
  onTax,
}: {
  payout: PayoutItem;
  pending: boolean;
  held: boolean;
  cancelled: boolean;
  busy: boolean;
  anyBusy: boolean;
  compact?: boolean;
  onApprove: () => void;
  onHold?: (payout: PayoutItem, hold: boolean) => void | Promise<void>;
  onTax: () => void;
}) {
  const base = compact
    ? 'inline-flex w-full min-w-0 items-center justify-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-50'
    : 'inline-flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50';
  return (
    <div className={compact ? 'flex min-w-0 flex-col gap-1' : 'flex flex-wrap gap-2'}>
      {pending ? (
        <button
          type="button"
          disabled={anyBusy}
          onClick={onApprove}
          className={`${base} border border-clink-peach-strong text-clink-accent hover:bg-clink-peach`}
        >
          {busy ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}
          {busy ? '처리 중...' : '지급 처리'}
        </button>
      ) : null}
      {pending ? (
        <button
          type="button"
          disabled={anyBusy}
          onClick={() => void onHold?.(payout, true)}
          className={`${base} border border-zinc-200 text-zinc-700 hover:bg-zinc-50`}
        >
          보류
        </button>
      ) : held ? (
        <button
          type="button"
          disabled={anyBusy}
          onClick={() => void onHold?.(payout, false)}
          className={`${base} border border-zinc-200 text-zinc-700 hover:bg-zinc-50`}
        >
          보류 해제
        </button>
      ) : cancelled ? (
        <span className="text-xs font-semibold text-zinc-400">지급 불가</span>
      ) : (
        <span className="text-xs font-semibold text-zinc-400">지급 완료</span>
      )}
      <button
        type="button"
        onClick={onTax}
        className={`${base} border border-zinc-200 text-zinc-700 hover:bg-zinc-50`}
      >
        세무 상세
      </button>
    </div>
  );
}

type AdminPayoutTableProps = {
  payouts: PayoutItem[];
  busyId: string | null;
  onApprove: (
    payout: PayoutItem,
    options?: { silent?: boolean },
  ) => void | Promise<void | PayoutItem | null>;
  onSaveMemo?: (payout: PayoutItem, memo: string) => Promise<PayoutItem | null>;
  onRefresh?: () => void | Promise<void>;
  onHold?: (payout: PayoutItem, hold: boolean) => void | Promise<void>;
};

export function AdminPayoutTable({
  payouts,
  busyId,
  onApprove,
  onSaveMemo,
  onRefresh,
  onHold,
}: AdminPayoutTableProps) {
  const router = useRouter();
  const [period, setPeriod] = useState<PayoutPeriodFilter>('all');
  const [dealKindFilter, setDealKindFilter] = useState<PayoutDealKindFilter>('all');
  const [statusFilter, setStatusFilter] = useState<PayoutAdminFilter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<AdminListSort>('newest');
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [memoDrafts, setMemoDrafts] = useState<Record<string, string>>({});
  const [memoBusyId, setMemoBusyId] = useState<string | null>(null);
  const [taxPayout, setTaxPayout] = useState<PayoutItem | null>(null);
  const [rows, setRows] = useState<PayoutItem[]>(() =>
    Array.isArray(payouts) ? payouts : [],
  );

  useEffect(() => {
    const incoming = Array.isArray(payouts) ? payouts : [];
    const timer = window.setTimeout(() => {
      setRows((prev) => {
        const paid = prev.filter((item) => item.status === 'paid');
        const merged = paid.reduce((list, item) => applyPaidPayoutLocal(list, item), incoming);
        return merged.map((item) => {
          const local = prev.find((row) => row.id === item.id);
          return {
            ...item,
            adminMemo: item.adminMemo || local?.adminMemo || '',
            bankAccount: item.bankAccount || local?.bankAccount || '',
          };
        });
      });
      setSelectedIds((prev) =>
        prev.filter((id) => incoming.some((item) => item.id === id && item.status === 'pending')),
      );
    }, 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [payouts]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    const list = rows.map(enrichPayout).filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (dealKindFilter !== 'all' && resolvePayoutDealKind(item) !== dealKindFilter) {
        return false;
      }
      if (!keyword) {
        return true;
      }
      const name = (item.creatorName || '').toLowerCase();
      const email = (item.creatorEmail || '').toLowerCase();
      const campaign = (item.auctionTitle || '').toLowerCase();
      const memo = (item.adminMemo || '').toLowerCase();
      return (
        name.includes(keyword) ||
        email.includes(keyword) ||
        campaign.includes(keyword) ||
        memo.includes(keyword)
      );
    });
    const periodFiltered = filterPayoutsByPeriod(list, period, rangeFrom, rangeTo);
    return sortByAdminList(
      periodFiltered,
      sort,
      (item) => item.paidAt || item.requestedAt,
      (item) => item.amount,
    );
  }, [dealKindFilter, period, query, rangeFrom, rangeTo, rows, sort, statusFilter]);

  const stats = useMemo(() => summarizePayouts(filtered), [filtered]);
  const pendingVisible = filtered.filter((item) => item.status === 'pending');
  const allPendingSelected =
    pendingVisible.length > 0 && pendingVisible.every((item) => selectedIds.includes(item.id));

  const markPaidLocally = (payout: PayoutItem, extra?: Partial<PayoutItem>) => {
    setRows((prev) =>
      applyPaidPayoutLocal(prev, {
        ...payout,
        ...extra,
        status: 'paid',
        paidAt: extra?.paidAt || payout.paidAt || new Date().toISOString(),
      }),
    );
    setSelectedIds((prev) => prev.filter((id) => id !== payout.id));
  };

  const handleApprove = async (payout: PayoutItem, silent = false) => {
    const result = await onApprove(payout, { silent });
    if (result && typeof result === 'object' && result.status === 'paid') {
      markPaidLocally(payout, result);
      router.refresh();
      await onRefresh?.();
    }
    return result;
  };

  const handleBulkApprove = async () => {
    const targets = pendingVisible.filter((item) => selectedIds.includes(item.id));
    if (targets.length === 0) {
      showToast('지급 대기 중인 항목을 선택해 주세요.');
      return;
    }
    const confirmed = window.confirm(
      `선택한 ${targets.length}건을 일괄 지급 처리할까요?`,
    );
    if (!confirmed) {
      return;
    }
    let success = 0;
    for (const payout of targets) {
      const result = await handleApprove(payout, true);
      if (result && typeof result === 'object' && result.status === 'paid') {
        success += 1;
      }
    }
    if (success > 0) {
      showToast(`${success}건 지급 처리했습니다.`, 'success');
    }
  };

  const handleExport = () => {
    const selected =
      selectedIds.length > 0 ? rows.filter((item) => selectedIds.includes(item.id)) : [];
    const targets = selected.length > 0 ? selected : rows;
    const result = downloadPayoutTransferXlsx(targets);
    if (result.rowCount === 0) {
      showToast(
        result.skipped.length > 0
          ? '내려받을 지급 대기 정산이 없습니다. 계좌 누락·보류·지급 완료·취소 건은 제외했습니다.'
          : selectedIds.length > 0
            ? '선택한 항목 중 지급 대기·계좌 등록 건이 없습니다.'
            : '지급 대기 중인 정산이 없습니다.',
      );
      return;
    }
    if (result.skipped.length > 0) {
      showToast(
        `지급 대기 ${result.rowCount}건을 내려받았습니다. ${result.skipped.length}건은 제외했습니다.`,
        'success',
      );
      return;
    }
    showToast(`지급 대기 ${result.rowCount}건을 내려받았습니다.`, 'success');
  };

  const handleSaveMemo = async (payout: PayoutItem) => {
    const memo = memoDrafts[payout.id] ?? payout.adminMemo ?? '';
    if (!onSaveMemo) {
      setRows((prev) =>
        prev.map((item) => (item.id === payout.id ? { ...item, adminMemo: memo } : item)),
      );
      showToast('메모를 저장했습니다.', 'success');
      return;
    }
    setMemoBusyId(payout.id);
    try {
      const saved = await onSaveMemo(payout, memo);
      setRows((prev) =>
        prev.map((item) =>
          item.id === payout.id ? { ...item, ...(saved ?? {}), adminMemo: memo } : item,
        ),
      );
    } finally {
      setMemoBusyId(null);
    }
  };

  if (!Array.isArray(rows) || rows.length === 0) {
    return <AdminEmptyState message="정산 요청이 없습니다." />;
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <div className="grid w-full min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="truncate text-xs font-medium text-zinc-500">총 결제/제안 금액</p>
          <p className="mt-2 min-w-0 break-all text-lg font-bold text-zinc-950">{formatWon(stats.volume)}</p>
        </article>
        <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="truncate text-xs font-medium text-zinc-500">플랫폼 총 수수료 수익</p>
          <p className="mt-2 min-w-0 break-all text-lg font-bold text-clink-accent">{formatWon(stats.fees)}</p>
        </article>
        <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="truncate text-xs font-medium text-zinc-500">크리에이터 지급 완료액</p>
          <p className="mt-2 min-w-0 break-all text-lg font-bold text-clink-accent">{formatWon(stats.paid)}</p>
        </article>
        <article className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="truncate text-xs font-medium text-zinc-500">크리에이터 지급 대기액</p>
          <p className="mt-2 min-w-0 break-all text-lg font-bold text-amber-800">{formatWon(stats.pending)}</p>
        </article>
      </div>

      <div className="w-full min-w-0 rounded-2xl border border-zinc-200 bg-white">
        <AdminFilterBar
          query={query}
          onQueryChange={setQuery}
          placeholder="크리에이터 이름, 이메일, 캠페인/상품 제목 검색"
          searchLabel="정산 검색"
          filters={STATUS_FILTERS}
          filter={statusFilter}
          onFilterChange={setStatusFilter}
          sort={sort}
          onSortChange={setSort}
          actions={
            <>
              <button
                type="button"
                onClick={() => {
                  void handleBulkApprove();
                }}
                disabled={Boolean(busyId) || pendingVisible.length === 0}
                className="h-10 shrink-0 rounded-xl border border-clink-peach-strong px-3 text-xs font-semibold whitespace-nowrap text-clink-accent hover:bg-clink-peach disabled:cursor-not-allowed disabled:opacity-50"
              >
                선택 항목 일괄 지급 처리
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl border border-zinc-200 px-3 text-xs font-semibold whitespace-nowrap text-zinc-700 hover:bg-zinc-50"
              >
                <Download className="size-3.5" aria-hidden />
                엑셀/CSV 다운로드
              </button>
            </>
          }
          extra={
            <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex min-w-0 gap-1 overflow-x-auto rounded-full bg-zinc-100 p-1">
                {DEAL_KIND_FILTERS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDealKindFilter(item.id)}
                    className={
                      dealKindFilter === item.id
                        ? 'h-8 shrink-0 rounded-full bg-white px-3 text-xs font-semibold text-zinc-950 shadow-sm'
                        : 'h-8 shrink-0 rounded-full px-3 text-xs font-semibold text-zinc-500'
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="flex min-w-0 gap-1 overflow-x-auto rounded-full bg-zinc-100 p-1">
                {PERIODS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPeriod(item.id)}
                    className={
                      period === item.id
                        ? 'h-8 shrink-0 rounded-full bg-white px-3 text-xs font-semibold text-zinc-950 shadow-sm'
                        : 'h-8 shrink-0 rounded-full px-3 text-xs font-semibold text-zinc-500'
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {period === 'range' ? (
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <label className="flex min-w-0 items-center gap-2 text-xs text-zinc-500">
                    시작
                    <input
                      type="date"
                      value={rangeFrom}
                      onChange={(event) => setRangeFrom(event.target.value)}
                      className="h-9 rounded-xl border border-zinc-200 px-2 text-sm text-zinc-900"
                    />
                  </label>
                  <label className="flex min-w-0 items-center gap-2 text-xs text-zinc-500">
                    종료
                    <input
                      type="date"
                      value={rangeTo}
                      onChange={(event) => setRangeTo(event.target.value)}
                      className="h-9 rounded-xl border border-zinc-200 px-2 text-sm text-zinc-900"
                    />
                  </label>
                </div>
              ) : null}
            </div>
          }
        />

      {filtered.length === 0 ? (
        <div className="p-4">
          <AdminEmptyState message="선택한 기간의 정산 내역이 없습니다." />
        </div>
      ) : (
        <>
        <ul className="flex flex-col gap-3 p-3 pb-24 md:hidden">
          {filtered.map((payout) => {
            const row = enrichPayout(payout);
            const pending = row.status === 'pending';
            const held = row.status === 'hold';
            const cancelled = row.status === 'cancelled';
            const busy = busyId === payout.id || busyId === 'bulk';
            const anyBusy = Boolean(busyId);
            const payoutAmount = row.transferAmount ?? 0;
            return (
              <li key={payout.id} className="rounded-2xl border border-zinc-200 bg-white p-3">
                <div className="flex items-start gap-2">
                  {pending ? (
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0"
                      aria-label={`${row.creatorName} 정산 선택`}
                      checked={selectedIds.includes(payout.id)}
                      onChange={(event) => {
                        setSelectedIds((prev) =>
                          event.target.checked
                            ? [...prev, payout.id]
                            : prev.filter((id) => id !== payout.id),
                        );
                      }}
                    />
                  ) : (
                    <span className="mt-1 size-4 shrink-0" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold leading-5 text-zinc-950">
                      {row.creatorName || '이름 없음'}
                    </p>
                    <AdminCopyText
                      value={row.creatorEmail || ''}
                      emptyLabel="이메일 없음"
                      className="mt-0.5 whitespace-normal break-all"
                    />
                    <AdminCopyText
                      value={
                        formatSettlementAccount({
                          bankName: row.bankName || '',
                          accountNumber: row.accountNumber || '',
                          accountHolder: row.accountHolder || '',
                        }) ||
                        row.bankAccount ||
                        ''
                      }
                      emptyLabel="계좌 미등록"
                      className="mt-0.5 whitespace-normal break-all"
                    />
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${payoutStatusClass(row.status)}`}
                  >
                    {STATUS_LABEL[row.status] ?? row.status}
                  </span>
                </div>
                <p className="mt-2 break-words text-sm text-zinc-700">
                  <span className="mr-1 inline-flex rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600">
                    {PAYOUT_DEAL_KIND_LABEL[resolvePayoutDealKind(row)]}
                  </span>
                  {row.auctionTitle || '(삭제된 캠페인)'}
                </p>
                <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-zinc-500">처리 일시</dt>
                    <dd className="mt-0.5 break-words tabular-nums text-zinc-800">
                      {formatAdminTimestamp(row.paidAt || row.requestedAt)}
                      {row.settlementDueAt ? (
                        <span className="mt-0.5 block text-[11px] text-zinc-500">
                          정산 예정 {formatSeoulDateLabel(row.settlementDueAt)}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-zinc-500">확정 지급액</dt>
                    <dd className="mt-0.5 break-all tabular-nums text-zinc-800">
                      {formatWon(row.supplyAmount ?? 0)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-zinc-500">부가세</dt>
                    <dd className="mt-0.5 break-all tabular-nums text-zinc-800">
                      {formatWon(row.vatAmount ?? 0)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-zinc-500">{WITHHOLDING_PERCENT}% 공제액</dt>
                    <dd className="mt-0.5 break-all tabular-nums text-zinc-800">
                      {formatWon(row.withholdingAmount ?? 0)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-zinc-500">최종 정산액</dt>
                    <dd className="mt-0.5 break-all font-medium tabular-nums text-zinc-950">
                      {formatWon(row.netPayoutAmount ?? row.amount)}
                    </dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-zinc-500">수수료(공제액)</dt>
                    <dd className="mt-0.5 break-all tabular-nums text-zinc-800">
                      {formatWon(row.platformFee ?? 0)}
                    </dd>
                  </div>
                  <div className="min-w-0 col-span-2">
                    <dt className="text-[11px] font-medium text-zinc-500">실지급액</dt>
                    <dd className="mt-0.5 break-all font-medium tabular-nums text-zinc-950">
                      {formatWon(payoutAmount)}
                    </dd>
                  </div>
                </dl>
                <div className="mt-3">
                  <PayoutManageButtons
                    payout={payout}
                    pending={pending}
                    held={held}
                    cancelled={cancelled}
                    busy={busy}
                    anyBusy={anyBusy}
                    onApprove={() => {
                      void handleApprove(payout);
                    }}
                    onHold={onHold}
                    onTax={() => setTaxPayout(row)}
                  />
                </div>
                <div className="mt-3 flex flex-col gap-2">
                  <input
                    value={memoDrafts[payout.id] ?? row.adminMemo ?? ''}
                    onChange={(event) =>
                      setMemoDrafts((prev) => ({ ...prev, [payout.id]: event.target.value }))
                    }
                    placeholder="내부 메모"
                    className="h-10 w-full min-w-0 rounded-xl border border-zinc-200 px-3 text-sm outline-none focus:border-clink-accent"
                  />
                  <button
                    type="button"
                    disabled={memoBusyId === payout.id}
                    onClick={() => {
                      void handleSaveMemo(payout);
                    }}
                    className="h-10 w-full rounded-xl border border-zinc-200 px-3 text-xs font-semibold text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
                  >
                    {memoBusyId === payout.id ? '저장 중...' : '메모 저장'}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="hidden max-h-[70vh] w-full min-w-0 overflow-x-hidden overflow-y-auto md:block">
            <table className="w-full min-w-0 table-fixed text-left text-xs leading-tight">
              <colgroup>
                <col className="w-[3%]" />
                <col className="w-[13%]" />
                <col className="w-[12%]" />
                <col className="w-[9%]" />
                <col className="w-[7%]" />
                <col className="w-[6%]" />
                <col className="w-[7%]" />
                <col className="w-[8%]" />
                <col className="w-[7%]" />
                <col className="w-[7%]" />
                <col className="w-[6%]" />
                <col className="w-[7%]" />
                <col className="w-[8%]" />
              </colgroup>
              <thead className="sticky top-0 z-10 border-b border-zinc-200 bg-zinc-50 text-xs text-zinc-500">
                <tr>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">
                    <input
                      type="checkbox"
                      aria-label="지급 대기 전체 선택"
                      checked={allPendingSelected}
                      onChange={(event) => {
                        if (event.target.checked) {
                          setSelectedIds(pendingVisible.map((item) => item.id));
                        } else {
                          setSelectedIds([]);
                        }
                      }}
                    />
                  </th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">크리에이터</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">거래</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">처리 일시</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">확정 지급액</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">부가세</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">{WITHHOLDING_PERCENT}% 공제액</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">최종 정산액</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">수수료(공제액)</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">실지급액</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">상태</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">관리</th>
                  <th className="overflow-hidden px-1 py-1.5 sm:px-2 font-medium">관리자 메모</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((payout) => {
                  const row = enrichPayout(payout);
                  const pending = row.status === 'pending';
                  const held = row.status === 'hold';
                  const cancelled = row.status === 'cancelled';
                  const busy = busyId === payout.id || busyId === 'bulk';
                  const anyBusy = Boolean(busyId);
                  const payoutAmount = row.transferAmount ?? 0;

                  return (
                    <tr
                      key={payout.id}
                      className="border-b border-zinc-100 last:border-0"
                    >
                      <td className="overflow-hidden px-1 py-1.5 align-top sm:px-2">
                        {pending ? (
                          <input
                            type="checkbox"
                            aria-label={`${row.creatorName} 정산 선택`}
                            checked={selectedIds.includes(payout.id)}
                            onChange={(event) => {
                              setSelectedIds((prev) =>
                                event.target.checked
                                  ? [...prev, payout.id]
                                  : prev.filter((id) => id !== payout.id),
                              );
                            }}
                          />
                        ) : null}
                      </td>
                      <td className="min-w-0 max-w-[120px] overflow-hidden px-1 py-1.5 sm:px-2 align-top">
                        <p
                          className="min-w-0 max-w-[120px] truncate font-medium text-zinc-950"
                          title={row.creatorName || '이름 없음'}
                        >
                          {row.creatorName || '이름 없음'}
                        </p>
                        <AdminCopyText
                          value={row.creatorEmail || ''}
                          emptyLabel="이메일 없음"
                          className="mt-0.5 max-w-[120px]"
                        />
                        <AdminCopyText
                          value={
                            formatSettlementAccount({
                              bankName: row.bankName || '',
                              accountNumber: row.accountNumber || '',
                              accountHolder: row.accountHolder || '',
                            }) ||
                            row.bankAccount ||
                            ''
                          }
                          emptyLabel="계좌 미등록"
                          className="mt-0.5 max-w-[120px]"
                        />
                      </td>
                      <td
                        data-col="campaign"
                        className="min-w-0 max-w-[120px] overflow-hidden px-1 py-1.5 sm:px-2 align-top text-zinc-600"
                      >
                        <span className="mb-0.5 block truncate text-[10px] font-semibold text-zinc-500">
                          {PAYOUT_DEAL_KIND_LABEL[resolvePayoutDealKind(row)]}
                        </span>
                        <span
                          className="block min-w-0 max-w-[120px] truncate"
                          title={row.auctionTitle || '(삭제된 캠페인)'}
                        >
                          {row.auctionTitle || '(삭제된 캠페인)'}
                        </span>
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top tabular-nums text-ellipsis whitespace-nowrap text-zinc-600">
                        {formatAdminTimestamp(row.paidAt || row.requestedAt)}
                        {row.settlementDueAt ? (
                          <p className="mt-0.5 text-[11px] text-zinc-500">
                            정산 예정 {formatSeoulDateLabel(row.settlementDueAt)}
                          </p>
                        ) : null}
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top tabular-nums text-ellipsis whitespace-nowrap text-zinc-600">
                        {formatWon(row.supplyAmount ?? 0)}
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top tabular-nums text-ellipsis whitespace-nowrap text-zinc-600">
                        {formatWon(row.vatAmount ?? 0)}
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top tabular-nums text-ellipsis whitespace-nowrap text-zinc-600">
                        {formatWon(row.withholdingAmount ?? 0)}
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top font-medium tabular-nums text-ellipsis whitespace-nowrap text-zinc-950">
                        {formatWon(row.netPayoutAmount ?? row.amount)}
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top tabular-nums text-ellipsis whitespace-nowrap text-zinc-600">
                        {formatWon(row.platformFee ?? 0)}
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top font-medium tabular-nums text-ellipsis whitespace-nowrap text-zinc-950">
                        {formatWon(payoutAmount)}
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top">
                        <span
                          className={`inline-block max-w-full truncate rounded-full px-2 py-0.5 text-xs font-semibold ${payoutStatusClass(row.status)}`}
                        >
                          {STATUS_LABEL[row.status] ?? row.status}
                        </span>
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top">
                        <PayoutManageButtons
                          payout={payout}
                          pending={pending}
                          held={held}
                          cancelled={cancelled}
                          busy={busy}
                          anyBusy={anyBusy}
                          compact
                          onApprove={() => {
                            void handleApprove(payout);
                          }}
                          onHold={onHold}
                          onTax={() => setTaxPayout(row)}
                        />
                      </td>
                      <td className="min-w-0 overflow-hidden px-1 py-1.5 sm:px-2 align-top">
                        <div className="flex min-w-0 flex-col gap-1">
                          <input
                            value={memoDrafts[payout.id] ?? row.adminMemo ?? ''}
                            onChange={(event) =>
                              setMemoDrafts((prev) => ({ ...prev, [payout.id]: event.target.value }))
                            }
                            placeholder="내부 메모"
                            className="h-7 w-24 min-w-0 truncate rounded-md border border-zinc-200 px-1.5 text-xs outline-none focus:border-clink-accent"
                          />
                          <button
                            type="button"
                            disabled={memoBusyId === payout.id}
                            onClick={() => {
                              void handleSaveMemo(payout);
                            }}
                            className="h-6 w-24 min-w-0 rounded-md border border-zinc-200 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600 hover:bg-zinc-50 disabled:opacity-50"
                          >
                            {memoBusyId === payout.id ? '저장 중...' : '메모 저장'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      </div>
      {taxPayout ? (
        <AdminPayoutTaxModal payout={taxPayout} onClose={() => setTaxPayout(null)} />
      ) : null}
    </div>
  );
}
