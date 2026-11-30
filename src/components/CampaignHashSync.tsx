'use client';

import { useEffect } from 'react';
import { replaceLegacyCampaignHash } from '@/lib/campaign-path';

export function CampaignHashSync() {
  useEffect(() => {
    const sync = () => {
      replaceLegacyCampaignHash();
    };
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);

    const historyRef = window.history;
    const pushState = historyRef.pushState.bind(historyRef);
    const replaceState = historyRef.replaceState.bind(historyRef);
    historyRef.pushState = (...args: Parameters<History['pushState']>) => {
      const result = pushState(...args);
      queueMicrotask(sync);
      return result;
    };
    historyRef.replaceState = (...args: Parameters<History['replaceState']>) => {
      const result = replaceState(...args);
      queueMicrotask(sync);
      return result;
    };

    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
      historyRef.pushState = pushState;
      historyRef.replaceState = replaceState;
    };
  }, []);

  return null;
}
