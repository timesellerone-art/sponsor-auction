'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/AuthProvider';
import { BidModal } from '@/components/BidModal';
import { showToast } from '@/components/Toast';
import { ACCESS_REASON, CAMPAIGN_APPLY_CREATOR_ONLY } from '@/lib/access';
import { useActingMemberRole } from '@/hooks/useActingMemberRole';
import { isOpenForBid } from '@/lib/auction-browse';
import { loginPath } from '@/lib/auth-guard';
import {
  campaignCategoryLabel,
  campaignCoverUrl,
  displayCampaignDescription,
  formatDeadlineBadge,
  platformBadgeLabel,
  resolveCampaignCategory,
} from '@/lib/campaign-presentation';
import { loadMyProposedAuctionIds } from '@/lib/my-bids';
import { isCampaignAuthor } from '@/lib/my-campaigns';
import { VALIDATION } from '@/lib/validation';
import { AUCTION_STATUS_LABEL } from '@/lib/status-labels';
import type { AuctionItem, AuctionStatus } from '@/types/auction';

type AuctionCardData = Partial<AuctionItem> & {
  title?: string | null;
  budget?: number | null;
};

const CARD_CTA =
  'mt-auto inline-flex h-10 min-h-10 w-full min-w-0 items-center justify-center rounded-full bg-[#FFF7ED] px-3 text-sm font-semibold text-[#1C1917] ring-1 ring-stone-900/5 transition-colors hover:bg-[#1C1917] hover:text-white';

const statusMeta: Record<AuctionStatus, { label: string; className: string }> = {
  active: {
    label: AUCTION_STATUS_LABEL.active,
    className: 'bg-clink-peach text-clink-accent ring-clink-peach-strong',
  },
  matched: {
    label: AUCTION_STATUS_LABEL.matched,
    className: 'bg-clink-peach text-clink ring-clink-border',
  },
  completed: {
    label: AUCTION_STATUS_LABEL.completed,
    className: 'bg-clink-peach text-clink ring-clink-peach-strong',
  },
  cancelled: {
    label: AUCTION_STATUS_LABEL.cancelled,
    className: 'bg-stone-100 text-stone-600 ring-stone-200',
  },
  closed: {
    label: AUCTION_STATUS_LABEL.closed,
    className: 'bg-stone-100 text-stone-600 ring-stone-200',
  },
};

const budgetFormatter = new Intl.NumberFormat('ko-KR');

function formatBudget(budget: number | null | undefined) {
  const value =
    typeof budget === 'number' && Number.isFinite(budget) ? budget : 0;
  return `${budgetFormatter.format(value)}원`;
}

export function AuctionCard({
  auction,
  hideBidAction = false,
  footerAction = null,
}: {
  auction: AuctionCardData;
  hideBidAction?: boolean;
  footerAction?: ReactNode;
}) {
  const router = useRouter();
  const { user, ready } = useAuth();
  const actingRole = useActingMemberRole();
  const [bidOpen, setBidOpen] = useState(false);
  const [alreadyBid, setAlreadyBid] = useState(false);
  const title = auction.title || '제목 없음';
  const platform = auction.platform ?? 'other';
  const status = auction.status ?? 'active';
  const statusInfo = statusMeta[status] ?? statusMeta.active;
  const href = auction.id ? `/campaigns/${auction.id}` : '/#campaigns';
  const cover = campaignCoverUrl({
    id: auction.id ?? title,
    title,
    description: auction.description ?? '',
    imageUrl: auction.imageUrl,
    category: auction.category,
  });
  const categoryId = resolveCampaignCategory({
    title,
    description: auction.description ?? '',
    category: auction.category,
  });
  const deadlineBadge = formatDeadlineBadge(auction.deadline);
  const auctionOpen = Boolean(auction.id) && isOpenForBid({
    status,
    isBlind: Boolean(auction.isBlind),
    winnerBidId: auction.winnerBidId ?? null,
  });
  const owned = Boolean(
    user &&
      auction.id &&
      isCampaignAuthor(
        {
          id: auction.id,
          authorId: auction.authorId ?? null,
        },
        user.id,
      ),
  );
  const isCreatorActing = actingRole === 'creator';
  const isAdvertiserActing = actingRole === 'advertiser';
  const canAttemptBid =
    auctionOpen && !owned && !alreadyBid && Boolean(ready && user && isCreatorActing);
  const openBid = () => {
    if (alreadyBid) {
      return;
    }
    if (isAdvertiserActing) {
      showToast(CAMPAIGN_APPLY_CREATOR_ONLY);
      return;
    }
    if (user && isCreatorActing) {
      setBidOpen(true);
    }
  };

  useEffect(() => {
    if (!user?.id || !auction.id || owned) {
      setAlreadyBid(false);
      return;
    }
    let cancelled = false;
    void loadMyProposedAuctionIds(user.id).then((ids) => {
      if (!cancelled) {
        setAlreadyBid(ids.has(auction.id as string));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [auction.id, owned, user?.id]);

  return (
    <article className="relative z-0 flex h-full min-w-0 flex-col overflow-hidden rounded-2xl bg-white shadow-[0_8px_30px_rgb(0,0,0,0.04)] ring-1 ring-stone-900/5 transition-shadow hover:shadow-md">
      <div className="relative isolate z-0 h-44 shrink-0 overflow-hidden bg-stone-200">
        <img
          src={cover}
          alt=""
          width={600}
          height={176}
          className="absolute inset-0 size-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/25 to-transparent" />
        <div className="absolute inset-x-3 top-3 z-10 flex flex-wrap content-start gap-1.5">
          <span className="max-w-full truncate rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
            {categoryId
              ? `${campaignCategoryLabel(categoryId)} · ${platformBadgeLabel(platform)}`
              : platformBadgeLabel(platform)}
          </span>
          {owned ? (
            <span className="shrink-0 rounded-full bg-[#1C1917] px-2.5 py-1 text-[11px] font-semibold text-white">
              내 캠페인
            </span>
          ) : null}
          <span className="shrink-0 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
            {auctionOpen ? deadlineBadge : statusInfo.label}
          </span>
        </div>
      </div>

      <div className="relative z-10 flex min-h-0 flex-1 flex-col gap-3 bg-white p-4 sm:p-5">
      <h3 className="line-clamp-2 min-w-0 break-words text-base font-bold tracking-[-0.03em] leading-[1.15] text-clink">
        <Link href={href} className="hover:underline">
          {title}
        </Link>
      </h3>

      <p className="line-clamp-2 text-sm leading-5 text-clink-muted">
        {displayCampaignDescription(auction.description) || '설명이 없습니다.'}
      </p>

      <div className="mt-1 flex items-end justify-between gap-3 border-t border-stone-200/80 pt-4">
        <div className="min-w-0">
          <p className="text-[11px] text-clink-muted">확정 지급액</p>
          <p className="mt-0.5 truncate text-xl font-bold tracking-tight text-[#1C1917]">
            {formatBudget(auction.budget)}
          </p>
        </div>
        <p className="shrink-0 text-xs text-clink-muted">지원 {auction.bidsCount ?? 0}건</p>
      </div>

      {hideBidAction ? null : owned && auctionOpen ? (
        <div className="mt-auto pt-4">
          <button
            type="button"
            disabled
            title={VALIDATION.selfCampaignHint}
            aria-label={VALIDATION.selfCampaignHint}
            className="inline-flex h-10 min-h-10 w-full min-w-0 cursor-not-allowed items-center justify-center rounded-full bg-stone-100 px-3 text-sm font-semibold text-stone-400"
          >
            캠페인 지원
          </button>
          <p className="mt-1.5 text-center text-xs text-zinc-500">{VALIDATION.selfCampaignHint}</p>
        </div>
      ) : alreadyBid && auctionOpen ? (
        <button
          type="button"
          disabled
          className="mt-auto inline-flex h-10 min-h-10 w-full min-w-0 cursor-not-allowed items-center justify-center rounded-full bg-stone-100 px-3 text-sm font-semibold text-stone-400"
        >
          지원 완료
        </button>
      ) : canAttemptBid ? (
        <button type="button" onClick={openBid} className={CARD_CTA}>
          캠페인 지원
        </button>
      ) : auctionOpen && ready && isAdvertiserActing && !owned ? (
        <button type="button" onClick={openBid} className={CARD_CTA}>
          크리에이터 전용 지원
        </button>
      ) : auctionOpen && ready && !user && isCreatorActing ? (
        <button
          type="button"
          onClick={() => {
            showToast(ACCESS_REASON['creator-auth']);
            router.push(loginPath('creator-auth', href));
          }}
          className={`${CARD_CTA} py-2 text-center break-keep`}
        >
          로그인하고 캠페인 지원
        </button>
      ) : owned && auction.id ? (
        <Link href={`${href}#proposals`} className={CARD_CTA}>
          내 캠페인 보기
        </Link>
      ) : (
        <p className="mt-auto rounded-xl bg-zinc-50 px-3 py-2 text-center text-xs text-zinc-500">
          {!auctionOpen ? '모집 마감' : '로그인 후 캠페인에 지원할 수 있습니다.'}
        </p>
      )}
      {footerAction ? (
        <div className="relative z-10 mt-auto shrink-0 pt-1">{footerAction}</div>
      ) : null}
      </div>

      {auction.id ? (
        <BidModal
          open={bidOpen}
          auction={{
            id: auction.id,
            title,
            budget: auction.budget ?? 0,
            status: auction.status ?? 'active',
            isBlind: Boolean(auction.isBlind),
            authorId: auction.authorId ?? null,
            description: auction.description ?? '',
            platform: auction.platform ?? 'other',
            category: auction.category,
          }}
          onClose={() => setBidOpen(false)}
          onCreated={() => {
            setAlreadyBid(true);
            window.dispatchEvent(new Event('auctions:changed'));
          }}
        />
      ) : null}
    </article>
  );
}

export function AuctionCardSkeleton() {
  return (
    <div
      className="animate-pulse overflow-hidden rounded-2xl bg-white ring-1 ring-stone-900/5"
      aria-hidden
    >
      <div className="h-44 bg-zinc-200" />
      <div className="p-4 sm:p-5">
        <div className="h-5 w-4/5 rounded bg-zinc-200" />
        <div className="mt-3 h-4 w-full rounded bg-zinc-100" />
        <div className="mt-2 h-4 w-2/3 rounded bg-zinc-100" />
        <div className="mt-5 h-8 w-28 rounded bg-zinc-200" />
        <div className="mt-6 h-10 w-full rounded-full bg-zinc-200" />
      </div>
    </div>
  );
}
