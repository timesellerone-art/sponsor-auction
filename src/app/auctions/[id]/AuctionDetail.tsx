'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Users } from 'lucide-react';
import { AuctionCountdown } from '@/components/AuctionCountdown';
import { AuctionChat } from '@/components/AuctionChat';
import { AiAgentGuide } from '@/components/AiAgentGuide';
import { useAuth } from '@/components/AuthProvider';
import { BidModal } from '@/components/BidModal';
import { BidProposalList } from '@/components/BidProposalList';
import { ListingDeleteButton } from '@/components/ListingDeleteButton';
import { PaymentCheckoutModal } from '@/components/PaymentCheckoutModal';
import { TaxInvoiceStatus } from '@/components/TaxInvoiceStatus';
import { showToast } from '@/components/Toast';
import { useActionLock } from '@/hooks/useActionLock';
import { useRequireAuth } from '@/hooks/useRequireAuth';
import { prepareAwardPayment } from '@/lib/payments/client';
import { ACCESS_REASON, CAMPAIGN_APPLY_CREATOR_ONLY } from '@/lib/access';
import { loginPath } from '@/lib/auth-guard';
import { useActingMemberRole } from '@/hooks/useActingMemberRole';
import {
  guideFingerprint,
  guideToAiReport,
  isLowQualityDescription,
  readCachedAiGuide,
  writeCachedAiGuide,
} from '@/lib/ai-guide';
import { buildFallbackReport } from '@/lib/ai-report';
import { isOpenForBid } from '@/lib/auction-browse';
import { canOwnerDeleteCampaign } from '@/lib/listing-delete';
import { getAuctionById, getBidsByAuctionId } from '@/lib/auctions';
import { hasActiveCreatorBid, loadMyProposedAuctionIds } from '@/lib/my-bids';
import { isCampaignAuthor, isOwnedAuction } from '@/lib/my-campaigns';
import { VALIDATION } from '@/lib/validation';
import {
  campaignCategoryLabel,
  displayCampaignDescription,
  resolveCampaignCategory,
} from '@/lib/campaign-presentation';
import { platformLabel } from '@/lib/platforms';
import { formatWon } from '@/lib/utils';
import type { AiAnalyzeResponse, AiGuideResponse, AiReport } from '@/types/ai';
import { isAuctionClosed, type AuctionItem, type BidItem } from '@/types/auction';
import type { PreparePaymentResult } from '@/types/payment';

export function AuctionDetail({ id }: { id: string }) {
  const router = useRouter();
  const { user, ready, canCreateAuction } = useAuth();
  const { requireAdvertiser } = useRequireAuth();
  const actingRole = useActingMemberRole();
  const [auction, setAuction] = useState<AuctionItem | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [bids, setBids] = useState<BidItem[]>([]);
  const [bidsLoading, setBidsLoading] = useState(true);
  const [bidsError, setBidsError] = useState<string | null>(null);
  const [awardBusyId, setAwardBusyId] = useState<string | null>(null);
  const { run: runAward } = useActionLock();
  const [checkout, setCheckout] = useState<PreparePaymentResult | null>(null);
  const [bidOpen, setBidOpen] = useState(false);
  const [alreadyBidRemote, setAlreadyBidRemote] = useState(false);
  const [report, setReport] = useState<AiReport | null>(null);
  const [reportSource, setReportSource] = useState<AiAnalyzeResponse['source'] | null>(
    null,
  );
  const [reportLoading, setReportLoading] = useState(true);

  const loadAuction = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getAuctionById(id);
      setAuction(result.data);
      setLoadError(result.error);
    } catch {
      setAuction(null);
      setLoadError('캠페인 정보를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadBids = useCallback(async () => {
    setBidsLoading(true);
    try {
      const result = await getBidsByAuctionId(id);
      setBids(Array.isArray(result.data) ? result.data : []);
      setBidsError(result.error);
    } catch {
      setBids([]);
      setBidsError('지원 목록을 불러오지 못했습니다.');
    } finally {
      setBidsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAuction();
      void loadBids();
    }, 0);

    const onChanged = () => {
      void loadAuction();
      void loadBids();
    };
    window.addEventListener('auctions:changed', onChanged);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('auctions:changed', onChanged);
    };
  }, [loadAuction, loadBids]);

  useEffect(() => {
    if (!auction) {
      return;
    }

    let cancelled = false;

    const loadReport = async () => {
      const input = {
        title: auction.title,
        platform: auction.platform,
        budget: auction.budget,
        description: auction.description,
      };
      const fingerprint = guideFingerprint(input);
      if (isLowQualityDescription(input.description)) {
        setReport(buildFallbackReport(input));
        setReportSource('fallback');
        setReportLoading(false);
        return;
      }

      const cached = readCachedAiGuide(auction.id, fingerprint);
      if (cached) {
        setReport(guideToAiReport(cached));
        setReportSource('ai');
        setReportLoading(false);
        return;
      }

      setReportLoading(true);

      try {
        const response = await fetch('/api/ai-guide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            campaignId: auction.id,
            ...input,
          }),
        });

        if (!response.ok) {
          if (response.status === 429) {
            showToast('요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.');
          }
          throw new Error('AI guide failed');
        }

        const payload = (await response.json()) as AiGuideResponse;
        if (cancelled) {
          return;
        }

        if (payload?.fallback === false && payload.concepts?.length === 3) {
          writeCachedAiGuide(auction.id, fingerprint, {
            concepts: payload.concepts,
            expectedEffect: payload.expectedEffect,
          });
          setReport(guideToAiReport(payload));
          setReportSource('ai');
          return;
        }

        throw new Error('AI guide fallback');
      } catch {
        if (cancelled) {
          return;
        }

        setReport(buildFallbackReport(input));
        setReportSource('fallback');
      } finally {
        if (!cancelled) {
          setReportLoading(false);
        }
      }
    };

    void loadReport();

    return () => {
      cancelled = true;
    };
  }, [auction]);

  const title = auction?.title || '제목 없음';
  const detailCategory = auction ? resolveCampaignCategory(auction) : null;
  const auctionOpen = Boolean(auction && isOpenForBid(auction));
  const ownCampaign = Boolean(auction && isCampaignAuthor(auction, user?.id));
  const alreadyBid = Boolean(
    (auction && user && hasActiveCreatorBid(bids, user.id, auction.id)) || alreadyBidRemote,
  );
  const isCreatorActing = actingRole === 'creator';
  const isAdvertiserActing = actingRole === 'advertiser';
  const canAttemptBid = Boolean(
    auctionOpen && ready && user && isCreatorActing && !ownCampaign && !alreadyBid,
  );

  useEffect(() => {
    if (!user?.id || !auction?.id || ownCampaign) {
      setAlreadyBidRemote(false);
      return;
    }
    let cancelled = false;
    void loadMyProposedAuctionIds(user.id).then((ids) => {
      if (!cancelled) {
        setAlreadyBidRemote(ids.has(auction.id));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [auction?.id, ownCampaign, user?.id]);

  const handleBidCreated = () => {
    setAlreadyBidRemote(true);
    setAuction((current) =>
      current
        ? { ...current, bidsCount: (current.bidsCount ?? 0) + 1 }
        : current,
    );
    void loadAuction();
    void loadBids();
  };

  const isOwner = Boolean(
    auction && canCreateAuction && isOwnedAuction(auction, user),
  );
  const matched = Boolean(auction && isAuctionClosed(auction.status));
  const selectedBid =
    bids.find(
      (bid) =>
        bid.status === 'selected' ||
        (auction?.winnerBidId && auction.winnerBidId === bid.id),
    ) ?? null;

  const handleAward = async (bid: BidItem) => {
    if (!auction?.id || !bid?.id) {
      return;
    }
    if (!requireAdvertiser('award-auth', `/campaigns/${auction.id}`)) {
      return;
    }
    if (!isOwner) {
      showToast(ACCESS_REASON['advertiser-forbidden']);
      return;
    }

    if (awardBusyId) {
      return;
    }
    setAwardBusyId(bid.id);
    await runAward(bid.id, async () => {
      const prepared = await prepareAwardPayment({ auction, bid, kind: 'campaign' });
      if (prepared.error || !prepared.data) {
        showToast(prepared.error || '토스페이먼츠 단건 에스크로 결제를 준비하지 못했습니다.');
        return;
      }
      setCheckout(prepared.data);
    });
    setAwardBusyId(null);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col px-4 py-6 sm:px-6 sm:py-10">
      <Link
        href="/#campaigns"
        className="inline-flex w-fit items-center gap-1 text-sm font-medium text-zinc-600 hover:text-zinc-950"
      >
        <ArrowLeft className="size-4" aria-hidden />
        목록으로
      </Link>

      {loading ? (
        <div className="mt-6 space-y-4">
          <div className="h-40 animate-pulse rounded-2xl bg-clink-peach" />
          <div className="h-48 animate-pulse rounded-2xl bg-white" />
        </div>
      ) : !auction ? (
        <div className="mt-6 rounded-2xl border border-dashed border-zinc-300 bg-white px-6 py-16 text-center">
          <p className="text-base font-medium text-zinc-800">
            해당 캠페인을 찾을 수 없습니다
          </p>
          {loadError ? (
            <p className="mt-2 text-sm text-zinc-500">{loadError}</p>
          ) : null}
        </div>
      ) : (
        <div className="mt-6 flex flex-col gap-5">
          <AiAgentGuide
            report={report}
            source={reportSource}
            loading={reportLoading}
          />

          <article className="rounded-2xl border border-stone-200/80 bg-white p-4 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold tracking-wide text-clink-accent">
                캠페인 상세
              </p>
              {matched ? (
                <span className="rounded-full bg-clink-peach px-2.5 py-1 text-xs font-semibold text-clink-accent">
                  {isAuctionClosed(auction.status) || auction.winnerBidId
                    ? '선정된 캠페인입니다'
                    // 원본: 매칭 완료된 캠페인입니다
                    : '제작 의뢰가 확정된 캠페인입니다'}
                </span>
              ) : null}
            </div>
            <h1 className="mt-2 text-2xl font-bold break-keep text-zinc-950">
              {title}
            </h1>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {detailCategory ? (
                <span className="inline-flex rounded-full bg-[#FFF7ED] px-2.5 py-1 text-[11px] font-semibold text-[#EA580C] ring-1 ring-stone-900/5">
                  {campaignCategoryLabel(detailCategory)}
                </span>
              ) : null}
              <span className="inline-flex rounded-full bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] ring-1 ring-stone-900/5">
                {platformLabel(auction.platform)}
              </span>
            </div>
            {matched && selectedBid ? (
              <p className="mt-2 text-sm text-zinc-600">
                선택된 크리에이터{' '}
                <strong className="text-zinc-950">
                  {selectedBid.creatorName || '이름 없음'}
                </strong>
                {' · '}
                {formatWon(selectedBid.bidAmount)}
              </p>
            ) : null}
            <p className="mt-4 text-xs font-semibold tracking-wide text-zinc-500">확정 지급액</p>
            <p className="mt-1 text-2xl font-bold tracking-tight text-zinc-950">
              {formatWon(auction.budget)}
            </p>
            <p className="mt-4 text-sm leading-6 whitespace-pre-wrap text-zinc-600">
              {displayCampaignDescription(auction.description) || '설명이 없습니다.'}
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-4 text-sm text-zinc-500">
              <AuctionCountdown deadline={auction.deadline} />
              <span className="inline-flex items-center gap-1">
                <Users className="size-4" aria-hidden />
                지원 {auction.bidsCount ?? 0}
              </span>
            </div>
            {ownCampaign && auctionOpen ? (
              <div className="mt-6">
                <button
                  type="button"
                  disabled
                  title={VALIDATION.selfCampaignHint}
                  aria-label={VALIDATION.selfCampaignHint}
                  className="inline-flex h-11 w-full cursor-not-allowed items-center justify-center rounded-full bg-zinc-300 text-sm font-semibold text-zinc-500"
                >
                  캠페인 지원
                </button>
                <p className="mt-2 text-center text-xs text-zinc-500">{VALIDATION.selfCampaignHint}</p>
              </div>
            ) : alreadyBid && auctionOpen ? (
              <button
                type="button"
                disabled
                className="mt-6 inline-flex h-11 w-full cursor-not-allowed items-center justify-center rounded-full bg-zinc-300 text-sm font-semibold text-zinc-500"
              >
                지원 완료
              </button>
            ) : canAttemptBid ? (
              <button
                type="button"
                onClick={() => setBidOpen(true)}
                className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-full bg-clink text-sm font-semibold text-white hover:bg-stone-800"
              >
                캠페인 지원
              </button>
            ) : auctionOpen && ready && isAdvertiserActing && !ownCampaign ? (
              <button
                type="button"
                onClick={() => showToast(CAMPAIGN_APPLY_CREATOR_ONLY)}
                className="mt-6 inline-flex h-11 w-full items-center justify-center rounded-full bg-clink text-sm font-semibold text-white hover:bg-stone-800"
              >
                크리에이터 전용 지원
              </button>
            ) : (
              <div className="mt-6 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm text-zinc-600">
                {!auctionOpen
                  ? '이 캠페인은 모집이 마감되었거나 지원을 받지 않습니다.'
                  : '로그인 후 캠페인에 지원할 수 있습니다.'}
                {!user && auctionOpen && isCreatorActing ? (
                  <button
                    type="button"
                    onClick={() => {
                      showToast(ACCESS_REASON['creator-auth']);
                      router.push(loginPath('creator-auth', `/campaigns/${auction.id}`));
                    }}
                    className="mt-2 block text-sm font-semibold text-clink-accent hover:underline"
                  >
                    로그인하러 가기
                  </button>
                ) : null}
              </div>
            )}
            {ownCampaign && canOwnerDeleteCampaign(auction) ? (
              <div className="mt-4 flex justify-end">
                <ListingDeleteButton
                  kind="campaign"
                  id={auction.id}
                  onDeleted={() => {
                    router.push('/my');
                  }}
                />
              </div>
            ) : null}
          </article>

          <BidProposalList
            auction={auction}
            bids={bids}
            loading={bidsLoading}
            error={bidsError}
            busyId={awardBusyId}
            allowAward={isOwner}
            onAward={handleAward}
          />

          <AuctionChat auctionId={auction.id} />
          {user &&
          (isOwner ||
            ownCampaign ||
            (selectedBid?.creatorId && selectedBid.creatorId === user.id)) ? (
            <TaxInvoiceStatus auctionId={auction.id} />
          ) : null}
        </div>
      )}

      <PaymentCheckoutModal
        open={Boolean(checkout)}
        checkout={checkout}
        onClose={() => setCheckout(null)}
      />

      {auction ? (
        <BidModal
          open={bidOpen}
          auction={{
            id: auction.id,
            title,
            budget: auction.budget,
            status: auction.status,
            isBlind: auction.isBlind,
            authorId: auction.authorId,
            description: auction.description,
            platform: auction.platform,
            category: auction.category,
          }}
          onClose={() => setBidOpen(false)}
          onCreated={handleBidCreated}
        />
      ) : null}
    </div>
  );
}
