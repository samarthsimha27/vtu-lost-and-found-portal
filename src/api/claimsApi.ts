import {
  ClaimLookupResult,
  ClaimReceipt,
  ClaimSubmissionPayload,
  ItemClaimRecord,
  ItemStatus,
  PosterClaimsResponse,
  ReturnHistoryRecord
} from '../types';

export interface PosterUnlockResponse {
  posterToken: string;
  posterName: string;
  itemId: string;
  expiresAt: number;
}

export async function unlockItemForPoster(
  itemId: string,
  passcode: string
): Promise<PosterUnlockResponse> {
  const res = await fetch(`/api/items/${encodeURIComponent(itemId)}/poster-unlock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ passcode })
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Invalid report management passcode');
  }
  return res.json();
}

export async function submitClaim(payload: ClaimSubmissionPayload): Promise<ClaimReceipt> {
  const res = await fetch('/api/claims', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to submit claim (${res.status})`);
  }
  return res.json();
}

export async function lookupClaimStatus(
  claimCode: string,
  claimantReference: string,
  itemId?: string
): Promise<ClaimLookupResult> {
  const query = new URLSearchParams({
    claimCode: claimCode.trim(),
    claimantReference: claimantReference.trim()
  });
  if (itemId) {
    query.set('itemId', itemId);
  }
  const res = await fetch(`/api/claims/lookup?${query.toString()}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Unable to look up claim (${res.status})`);
  }
  return res.json();
}

export async function fetchItemClaims(
  itemId: string,
  posterToken: string
): Promise<PosterClaimsResponse> {
  const res = await fetch(`/api/items/${encodeURIComponent(itemId)}/claims`, {
    headers: { Authorization: `Bearer ${posterToken}` }
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to fetch claims (${res.status})`);
  }
  return res.json();
}

export async function reviewItemClaim(
  itemId: string,
  claimId: string,
  posterToken: string,
  decision: 'Under Review' | 'Approved' | 'Rejected',
  reviewNotes?: string
): Promise<{ claim: ItemClaimRecord; itemStatus: ItemStatus }> {
  const res = await fetch(
    `/api/items/${encodeURIComponent(itemId)}/claims/${encodeURIComponent(claimId)}/review`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${posterToken}`
      },
      body: JSON.stringify({ decision, reviewNotes })
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to review claim (${res.status})`);
  }
  return res.json();
}

export async function confirmItemReturn(
  itemId: string,
  claimId: string,
  posterToken: string,
  handoverNotes?: string
): Promise<{
  claim: ItemClaimRecord;
  itemStatus: ItemStatus;
  returnRecord: ReturnHistoryRecord;
}> {
  const res = await fetch(
    `/api/items/${encodeURIComponent(itemId)}/claims/${encodeURIComponent(claimId)}/confirm-return`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${posterToken}`
      },
      body: JSON.stringify({ handoverNotes })
    }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to confirm return (${res.status})`);
  }
  return res.json();
}

export async function fetchReturnHistory(): Promise<ReturnHistoryRecord[]> {
  const res = await fetch('/api/returns');
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to fetch return history (${res.status})`);
  }
  return res.json();
}
