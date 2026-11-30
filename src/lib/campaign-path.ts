export const CAMPAIGN_LIST_ID = 'campaigns';
export const CAMPAIGN_LIST_LEGACY_ID = 'auctions';
export const CAMPAIGN_LIST_HREF = `/#${CAMPAIGN_LIST_ID}`;
export const CAMPAIGN_LIST_LEGACY_HREF = `/#${CAMPAIGN_LIST_LEGACY_ID}`;

export function campaignDetailPath(id: string, hash?: string) {
  const path = `/campaigns/${id.trim()}`;
  if (!id.trim()) {
    return CAMPAIGN_LIST_HREF;
  }
  return hash ? `${path}#${hash}` : path;
}

export function replaceLegacyCampaignHash() {
  if (typeof window === 'undefined') {
    return false;
  }
  if (window.location.hash !== `#${CAMPAIGN_LIST_LEGACY_ID}`) {
    return false;
  }
  window.history.replaceState(
    window.history.state,
    '',
    `${window.location.pathname}${window.location.search}#${CAMPAIGN_LIST_ID}`,
  );
  return true;
}

export function syncCampaignListHash() {
  if (typeof window === 'undefined') {
    return;
  }
  if (window.location.hash === `#${CAMPAIGN_LIST_ID}`) {
    return;
  }
  if (window.location.hash === `#${CAMPAIGN_LIST_LEGACY_ID}`) {
    replaceLegacyCampaignHash();
    return;
  }
  window.history.replaceState(
    window.history.state,
    '',
    `${window.location.pathname}${window.location.search}#${CAMPAIGN_LIST_ID}`,
  );
}

export function scrollToCampaignList() {
  if (typeof document === 'undefined') {
    return;
  }
  syncCampaignListHash();
  const node =
    document.getElementById(CAMPAIGN_LIST_ID) ||
    document.getElementById(CAMPAIGN_LIST_LEGACY_ID);
  node?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
