'use client';

import { useEffect, useMemo, useState } from 'react';
import { AuctionBrowseBar } from '@/components/AuctionBrowseBar';
import { AuctionCard, AuctionCardSkeleton } from '@/components/AuctionCard';
import { ClosedCampaignRow } from '@/components/ClosedCampaignRow';
import { PageContainer } from '@/components/PageContainer';
import { HomeAiPreview } from '@/components/home/HomeAiPreview';
import { HomeHero } from '@/components/home/HomeHero';
import { HomeHowItWorks } from '@/components/home/HomeHowItWorks';
import { LandingAudienceProvider } from '@/components/home/LandingAudienceProvider';
import {
  browseAuctions,
  type BrowsePlatformFilter,
  type BrowseSort,
} from '@/lib/auction-browse';
import { getAuctions } from '@/lib/auctions';
import { replaceLegacyCampaignHash } from '@/lib/campaign-path';
import type { BrowseCategoryFilter } from '@/lib/campaign-presentation';
import type { AuctionItem } from '@/types/auction';

export default function Home() {
  const [auctions, setAuctions] = useState<AuctionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState<BrowsePlatformFilter>('all');
  const [category, setCategory] = useState<BrowseCategoryFilter>('all');
  const [sort, setSort] = useState<BrowseSort>('newest');

  useEffect(() => {
    replaceLegacyCampaignHash();
    const onHashChange = () => {
      replaceLegacyCampaignHash();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async (withDelay = true) => {
      setLoading(true);
      const [result] = await Promise.all([
        getAuctions(),
        withDelay
          ? new Promise((resolve) => {
              window.setTimeout(resolve, 400);
            })
          : Promise.resolve(),
      ]);

      if (cancelled) {
        return;
      }

      setAuctions(result.data);
      setError(result.error);
      setLoading(false);
    };

    void load();

    const onChanged = () => {
      void load(false);
    };

    window.addEventListener('auctions:changed', onChanged);

    return () => {
      cancelled = true;
      window.removeEventListener('auctions:changed', onChanged);
    };
  }, []);

  const browsed = useMemo(
    () =>
      browseAuctions(auctions, {
        query,
        platform,
        category,
        sort,
        hideTestCopy: true,
      }),
    [auctions, category, platform, query, sort],
  );
  const filtered = Boolean(query.trim() || platform !== 'all' || category !== 'all');
  const isEmpty = !loading && browsed.open.length === 0 && browsed.closed.length === 0;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <LandingAudienceProvider>
        <HomeHero />
        <HomeHowItWorks />
      <HomeAiPreview />

      <section id="auctions" className="scroll-mt-24">
      <PageContainer id="campaigns" className="scroll-mt-24 flex-1 py-16 sm:py-20">
        <div className="mb-6 flex flex-col gap-2 sm:mb-8">
          <p className="text-sm font-semibold tracking-wide text-clink-accent">오픈 캠페인</p>
          <h2 className="text-2xl font-bold tracking-[-0.03em] leading-[1.15] text-clink sm:text-4xl">
            진행 중인 오픈 캠페인
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-clink-muted">
            플랫폼, 확정 지급액, 남은 모집 기간, 지원 수, AI 가이드를 한눈에 비교하고 캠페인에 지원하세요.
          </p>
        </div>

        <div className="mb-6">
          <AuctionBrowseBar
            query={query}
            platform={platform}
            category={category}
            sort={sort}
            onQueryChange={setQuery}
            onPlatformChange={setPlatform}
            onCategoryChange={setCategory}
            onSortChange={setSort}
          />
        </div>

        {loading ? (
          <div
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
            aria-busy="true"
            aria-live="polite"
          >
            <span className="sr-only">오픈 캠페인 목록을 불러오는 중입니다.</span>
            {Array.from({ length: 6 }).map((_, index) => (
              <AuctionCardSkeleton key={index} />
            ))}
          </div>
        ) : isEmpty ? (
          <div className="rounded-2xl border border-dashed border-clink-border bg-white px-6 py-16 text-center shadow-sm">
            <p className="text-base font-medium text-clink">
              {filtered ? '조건에 맞는 오픈 캠페인이 없습니다' : '등록된 오픈 캠페인이 없습니다'}
            </p>
            {error ? <p className="mt-2 text-sm text-clink-muted">{error}</p> : null}
          </div>
        ) : (
          <div className="flex flex-col gap-10">
            <div>
              {browsed.open.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-clink-border bg-white px-4 py-10 text-center text-sm text-clink-muted">
                  지금 지원 가능한 오픈 캠페인이 없습니다.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {browsed.open.map((auction) => (
                    <AuctionCard key={auction.id} auction={auction} />
                  ))}
                </div>
              )}
            </div>

            {browsed.closed.length > 0 ? (
              <div>
                <h3 className="mb-3 text-lg font-bold tracking-[-0.03em] leading-[1.15] text-clink">
                  모집 마감·완료된 캠페인
                </h3>
                <div className="divide-y divide-stone-200/80 overflow-hidden rounded-2xl bg-white/70 ring-1 ring-stone-900/5">
                  {browsed.closed.map((auction) => (
                    <ClosedCampaignRow key={auction.id} auction={auction} />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </PageContainer>
      </section>
      </LandingAudienceProvider>
    </div>
  );
}
