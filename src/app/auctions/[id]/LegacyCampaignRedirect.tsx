'use client';

import { useEffect } from 'react';
import { campaignDetailPath } from '@/lib/campaign-path';

export function LegacyCampaignRedirect({ id }: { id: string }) {
  useEffect(() => {
    const target = `${campaignDetailPath(id)}${window.location.search}${window.location.hash}`;
    window.location.replace(target);
  }, [id]);

  return (
    <div className="mx-auto flex w-full max-w-3xl min-w-0 flex-1 flex-col px-4 py-6 sm:px-6 sm:py-10">
      <p className="text-sm text-zinc-500">캠페인 페이지로 이동합니다.</p>
    </div>
  );
}
