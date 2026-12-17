import React, { useCallback, useEffect, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Mail,
  Phone,
  MapPin,
  Trash2,
  CheckCircle2,
  RotateCcw,
  Archive,
  ShieldCheck,
  Clock,
  Lock,
  Unlock,
  Eye,
  XCircle,
  PackageCheck,
  AlertTriangle,
  Loader2
} from 'lucide-react';
import {
  ClaimLookupResult,
  ClaimStatus,
  ItemClaimRecord,
  ItemStatus,
  LostItemRecord
} from '../types';
import { ItemIllustration } from './ItemIllustration';
import { formatCoordinates, hasValidGeotag } from './GeotaggedCamera';
import {
  confirmItemReturn,
  fetchItemClaims,
  lookupClaimStatus,
  reviewItemClaim,
  unlockItemForPoster
} from '../api/claimsApi';

interface ItemDetailModalProps {
  item: LostItemRecord | null;
  onClose: () => void;
  onUpdateStatus?: (id: string, status: ItemStatus, posterToken?: string) => Promise<void>;
  onDeleteItem?: (id: string, posterToken?: string) => Promise<void>;
  onClaimItem?: (item: LostItemRecord) => void;
  posterToken?: string | null;
  onPosterUnlocked?: (itemId: string, token: string) => void;
  onPosterLocked?: (itemId: string) => void;
  onDataMutated?: () => Promise<void>;
}

export function formatDisplayDate(dateStr: string): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const date = new Date(year, month, day);
  if (Number.isNaN(date.getTime())) return dateStr;
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

function getStatusBadge(status?: ItemStatus) {
  switch (status) {
    case 'Claimed':
      return {
        label: 'Claimed',
        classes: 'bg-[#FDF3EB] text-[#B8520D] border-[#DF6A18]/30'
      };
    case 'Returned':
      return {
        label: 'Returned to Owner',
        classes: 'bg-[#EBF3FF] text-[#1D4ED8] border-[#3B82F6]/30'
      };
    case 'Archived':
      return {
        label: 'Archived',
        classes: 'bg-[#F3EFE9] text-[#625D55] border-[#C5BCB0]'
      };
    case 'Active':
    default:
      return {
        label: 'Active Listing',
        classes: 'bg-[#EDF6F0] text-[#146B32] border-[#146B32]/30'
      };
  }
}

function getClaimBadge(status: ClaimStatus) {
  switch (status) {
    case 'Approved':
      return 'bg-[#EDF6F0] text-[#146B32] border-[#146B32]/30';
    case 'Under Review':
      return 'bg-[#EBF3FF] text-[#1D4ED8] border-[#3B82F6]/30';
    case 'Rejected':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'Pending':
    default:
      return 'bg-[#FDF3EB] text-[#B8520D] border-[#DF6A18]/30';
  }
}

export const ItemDetailModal: React.FC<ItemDetailModalProps> = ({
  item,
  onClose,
  onUpdateStatus,
  onDeleteItem,
  onClaimItem,
  posterToken,
  onPosterUnlocked,
  onPosterLocked,
  onDataMutated
}) => {
  const [copied, setCopied] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Approved claimant inline contact unlock (for found_report when Claimed/Returned)
  const [claimCodeInput, setClaimCodeInput] = useState('');
  const [claimRefInput, setClaimRefInput] = useState('');
  const [isCheckingClaim, setIsCheckingClaim] = useState(false);
  const [claimLookupError, setClaimLookupError] = useState<string | null>(null);
  const [unlockedContactResult, setUnlockedContactResult] = useState<ClaimLookupResult | null>(null);

  // Poster verification & claim review state
  const [passcodeInput, setPasscodeInput] = useState('');
  const [isUnlockingPoster, setIsUnlockingPoster] = useState(false);
  const [posterUnlockError, setPosterUnlockError] = useState<string | null>(null);
  const [posterClaims, setPosterClaims] = useState<ItemClaimRecord[]>([]);
  const [privateFinderNotes, setPrivateFinderNotes] = useState<string | undefined>(undefined);
  const [isLoadingClaims, setIsLoadingClaims] = useState(false);
  const [busyClaimId, setBusyClaimId] = useState<string | null>(null);
  const [posterActionMsg, setPosterActionMsg] = useState<string | null>(null);
  const [posterActionError, setPosterActionError] = useState<string | null>(null);
  const [reviewNotesByClaim, setReviewNotesByClaim] = useState<Record<string, string>>({});
  const [handoverNotesByClaim, setHandoverNotesByClaim] = useState<Record<string, string>>({});

  const loadPosterClaims = useCallback(async () => {
    if (!item || item.kind !== 'found_report' || !posterToken) return;
    setIsLoadingClaims(true);
    setPosterActionError(null);
    try {
      const data = await fetchItemClaims(item.id, posterToken);
      setPosterClaims(data.claims);
      setPrivateFinderNotes(data.privateFinderNotes);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load claims.';
      setPosterActionError(msg);
      if (msg.toLowerCase().includes('authorization') && onPosterLocked) {
        onPosterLocked(item.id);
      }
    } finally {
      setIsLoadingClaims(false);
    }
  }, [item, posterToken, onPosterLocked]);

  useEffect(() => {
    setConfirmDelete(false);
    setClaimLookupError(null);
    setUnlockedContactResult(null);
    setPosterUnlockError(null);
    setPosterActionMsg(null);
    setPosterActionError(null);
    setPosterClaims([]);
    setPrivateFinderNotes(undefined);
    if (item && item.kind === 'found_report' && posterToken) {
      loadPosterClaims();
    }
  }, [item?.id, posterToken, loadPosterClaims]);

  if (!item) return null;

  const isFoundReport = item.kind === 'found_report';
  const visibleContactInfo = isFoundReport
    ? unlockedContactResult?.finderContact?.contactInfo
    : item.contactInfo;
  const visibleContactName = isFoundReport
    ? unlockedContactResult?.finderContact?.contactName || item.contactName
    : item.contactName;

  const emailMatch = visibleContactInfo?.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = visibleContactInfo?.match(/(\+?\d[\d\s-]{8,}\d)/);
  const statusBadge = getStatusBadge(item.status);

  const handleCopyContact = async () => {
    if (!visibleContactInfo) return;
    try {
      await navigator.clipboard.writeText(`${visibleContactName} — ${visibleContactInfo}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleStatusChange = async (newStatus: ItemStatus) => {
    if (!onUpdateStatus || isUpdating) return;
    setIsUpdating(true);
    try {
      await onUpdateStatus(item.id, newStatus, posterToken || undefined);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleDelete = async () => {
    if (!onDeleteItem || isDeleting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setIsDeleting(true);
    try {
      await onDeleteItem(item.id, posterToken || undefined);
      onClose();
    } finally {
      setIsDeleting(false);
      setConfirmDelete(false);
    }
  };

  const handleCheckApprovedContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimCodeInput.trim() || !claimRefInput.trim()) return;
    setIsCheckingClaim(true);
    setClaimLookupError(null);
    setUnlockedContactResult(null);

    try {
      const res = await lookupClaimStatus(claimCodeInput, claimRefInput, item.id);
      setUnlockedContactResult(res);
      if (res.status !== 'Approved') {
        setClaimLookupError(
          `Your claim status is currently "${res.status}". The finder's contact details will unlock once your claim is Approved.`
        );
      }
    } catch (err: unknown) {
      setClaimLookupError(err instanceof Error ? err.message : 'Claim not found for this item.');
    } finally {
      setIsCheckingClaim(false);
    }
  };

  const handleUnlockPoster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    setIsUnlockingPoster(true);
    setPosterUnlockError(null);
    try {
      const res = await unlockItemForPoster(item.id, passcodeInput.trim());
      setPasscodeInput('');
      if (onPosterUnlocked) {
        onPosterUnlocked(item.id, res.posterToken);
      }
    } catch (err: unknown) {
      setPosterUnlockError(err instanceof Error ? err.message : 'Invalid passcode.');
    } finally {
      setIsUnlockingPoster(false);
    }
  };

  const handlePosterDecision = async (
    claim: ItemClaimRecord,
    decision: 'Under Review' | 'Approved' | 'Rejected'
  ) => {
    if (!posterToken || busyClaimId) return;
    setBusyClaimId(claim.id);
    setPosterActionError(null);
    setPosterActionMsg(null);
    try {
      const notes = reviewNotesByClaim[claim.id] ?? claim.reviewNotes ?? '';
      await reviewItemClaim(item.id, claim.id, posterToken, decision, notes);
      setPosterActionMsg(
        decision === 'Approved'
          ? `Claim ${claim.claimCode} approved! Your contact details are now unlocked for ${claim.claimantName}, and competing claims were closed.`
          : `Claim ${claim.claimCode} updated to ${decision}.`
      );
      await loadPosterClaims();
      if (onDataMutated) await onDataMutated();
    } catch (err: unknown) {
      setPosterActionError(
        err instanceof Error ? err.message : 'Failed to update claim status.'
      );
    } finally {
      setBusyClaimId(null);
    }
  };

  const handleConfirmHandover = async (claim: ItemClaimRecord) => {
    if (!posterToken || busyClaimId) return;
    setBusyClaimId(claim.id);
    setPosterActionError(null);
    setPosterActionMsg(null);
    try {
      const notes = handoverNotesByClaim[claim.id] || '';
      await confirmItemReturn(item.id, claim.id, posterToken, notes);
      setPosterActionMsg(
        `Handover confirmed! "${item.name}" is now marked Returned and listed under Successfully Returned Items.`
      );
      await loadPosterClaims();
      if (onDataMutated) await onDataMutated();
    } catch (err: unknown) {
      setPosterActionError(
        err instanceof Error ? err.message : 'Failed to confirm item return.'
      );
    } finally {
      setBusyClaimId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lost-item-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#191816]/55 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl bg-white border border-[#E5DFD6] rounded-xl overflow-hidden my-auto max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Bar */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#E5DFD6] bg-[#FAF8F5]">
          <div className="flex items-center gap-2 text-xs text-[#625D55] flex-wrap">
            <span className="font-semibold text-[#B8520D]">
              {item.kind === 'found_report'
                ? 'Found Item Report'
                : item.kind === 'find_request'
                  ? 'Search Assistance Request'
                  : 'Lost Item Report'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{item.location}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatDisplayDate(item.dateLost)}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${statusBadge.classes}`}
            >
              {statusBadge.label}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close item details"
            className="p-1.5 text-[#625D55] hover:text-[#191816] rounded-lg hover:bg-[#EFECE5] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 sm:p-6 space-y-5">
          <ItemIllustration
            type={item.illustrationType}
            imageUrl={item.imageUrl}
            alt={item.name}
            className="h-56 w-full rounded-lg border border-[#E5DFD6]"
          />

          <div>
            <div className="flex items-start justify-between gap-3">
              <h2
                id="lost-item-modal-title"
                className="font-serif text-2xl font-semibold text-[#191816] leading-snug"
              >
                {item.name}
              </h2>
              <span
                className={`shrink-0 px-2.5 py-1 rounded-md text-xs font-semibold border ${statusBadge.classes}`}
              >
                {item.status || 'Active'}
              </span>
            </div>

            <dl className="mt-4 divide-y divide-[#E5DFD6] border-t border-b border-[#E5DFD6] text-xs sm:text-sm">
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#625D55]">
                  {isFoundReport
                    ? 'Location Found'
                    : item.kind === 'find_request'
                      ? 'Believed Location'
                      : 'Location Lost'}
                </dt>
                <dd className="font-medium text-[#191816] text-right">{item.location}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#625D55]">
                  {isFoundReport ? 'Date Found' : 'Date Lost'}
                </dt>
                <dd className="font-medium text-[#191816] tabular-nums text-right">
                  {formatDisplayDate(item.dateLost)}
                </dd>
              </div>
              {hasValidGeotag(item.geotag) && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-[#625D55] flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#146B32] shrink-0" />
                    <span>Geotagged Location</span>
                  </dt>
                  <dd className="font-mono tabular-nums font-medium text-[#146B32] text-right">
                    {formatCoordinates(item.geotag.latitude, item.geotag.longitude)}
                    {item.geotag.accuracy ? ` (±${item.geotag.accuracy}m)` : ''}
                  </dd>
                </div>
              )}
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-[#625D55]">
                  {isFoundReport ? 'Found By / Poster' : 'Posted By'}
                </dt>
                <dd className="font-medium text-[#191816] text-right">{item.contactName}</dd>
              </div>
            </dl>
          </div>

          <div>
            <h3 className="text-xs font-semibold text-[#625D55] mb-1.5">Description</h3>
            <p className="text-sm sm:text-base text-[#191816] leading-relaxed">
              {item.description}
            </p>
          </div>

          {/* Contact Section: Hidden for Found Reports until Poster approves the claimant's claim */}
          {isFoundReport ? (
            <div className="pt-2 border-t border-[#E5DFD6] space-y-3">
              <h3 className="text-xs font-semibold text-[#625D55]">Finder Contact Details</h3>

              {unlockedContactResult?.status === 'Approved' && visibleContactInfo ? (
                <div className="p-4 rounded-lg bg-[#EDF6F0] border border-[#146B32]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#146B32] mb-1">
                      ✓ Approved Claimant — Contact Unlocked
                    </p>
                    <p className="text-sm font-semibold text-[#191816]">{visibleContactName}</p>
                    <p className="text-xs sm:text-sm font-mono tabular-nums text-[#191816] mt-0.5 break-all">
                      {visibleContactInfo}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {emailMatch && (
                      <a
                        href={`mailto:${emailMatch[0]}?subject=${encodeURIComponent(
                          `Regarding ${item.name} on VTU Campus`
                        )}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#146B32] hover:bg-[#0E4F24] rounded-lg"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Email</span>
                      </a>
                    )}
                    {phoneMatch && (
                      <a
                        href={`tel:${phoneMatch[0].replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#146B32] bg-white border border-[#146B32]/30 rounded-lg"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Call</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyContact}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#191816] bg-white hover:bg-[#EFECE5] border border-[#E5DFD6] rounded-lg cursor-pointer"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#146B32]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-[#625D55]" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-[#FAF8F5] border border-[#E5DFD6] space-y-3">
                  <div className="flex items-start gap-2.5 text-xs text-[#625D55]">
                    <Lock className="w-4 h-4 text-[#B8520D] shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong>Protected Until Claim Approval:</strong> {item.contactName}&apos;s phone/email is hidden publicly and will only be revealed to the claimant whose ownership claim is approved.
                    </p>
                  </div>

                  {item.status === 'Claimed' && (
                    <form
                      onSubmit={handleCheckApprovedContact}
                      className="pt-2 border-t border-[#E5DFD6] space-y-2"
                    >
                      <p className="text-xs font-medium text-[#191816]">
                        Are you the approved claimant? Enter your Claim Code &amp; ID to view finder contact details:
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          required
                          value={claimCodeInput}
                          onChange={(e) => setClaimCodeInput(e.target.value)}
                          placeholder="Claim Code (CLM-XXXXXX)"
                          className="flex-1 px-3 py-1.5 text-xs font-mono uppercase bg-white border border-[#E5DFD6] rounded-lg focus:outline-none focus:border-[#146B32]"
                        />
                        <input
                          type="text"
                          required
                          value={claimRefInput}
                          onChange={(e) => setClaimRefInput(e.target.value)}
                          placeholder="Your USN / Reference ID"
                          className="flex-1 px-3 py-1.5 text-xs bg-white border border-[#E5DFD6] rounded-lg focus:outline-none focus:border-[#146B32]"
                        />
                        <button
                          type="submit"
                          disabled={isCheckingClaim}
                          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#146B32] hover:bg-[#0E4F24] rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          {isCheckingClaim ? 'Checking...' : 'Reveal Contact'}
                        </button>
                      </div>
                      {claimLookupError && (
                        <p className="text-xs text-red-600">{claimLookupError}</p>
                      )}
                    </form>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* Lost Reports & Find Requests show contact info publicly as before */
            <div className="pt-2 border-t border-[#E5DFD6]">
              <h3 className="text-xs font-semibold text-[#625D55] mb-2">
                Contact {item.contactName}
              </h3>
              <div className="p-4 rounded-lg bg-[#FAF8F5] border border-[#E5DFD6] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#191816]">{item.contactName}</p>
                  <p className="text-xs sm:text-sm font-mono tabular-nums text-[#625D55] mt-0.5 break-all">
                    {item.contactInfo}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {emailMatch && (
                    <a
                      href={`mailto:${emailMatch[0]}?subject=${encodeURIComponent(
                        `Regarding ${item.name} on VTU Campus`
                      )}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#146B32] hover:bg-[#0E4F24] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Email</span>
                    </a>
                  )}
                  {phoneMatch && (
                    <a
                      href={`tel:${phoneMatch[0].replace(/\s+/g, '')}`}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#146B32] bg-[#EDF6F0] hover:bg-[#DFEFE5] rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Call</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyContact}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#191816] bg-white hover:bg-[#EFECE5] border border-[#E5DFD6] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#146B32]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#625D55]" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Claim This Item Callout for Found Reports */}
          {isFoundReport && (
            <div className="pt-3 border-t border-[#E5DFD6]">
              {item.status === 'Active' ? (
                <div className="p-4 rounded-xl bg-[#EDF6F0] border border-[#146B32]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[#146B32] flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Is this your lost item?</span>
                    </h3>
                    <p className="mt-1 text-xs text-[#191816] leading-relaxed">
                      Submit a confidential ownership claim to {item.contactName}. Once approved, their contact details will be revealed to you.
                      {typeof item.claimCount === 'number' && item.claimCount > 0 && (
                        <span className="ml-1 font-medium text-[#B8520D]">
                          ({item.claimCount} claim{item.claimCount > 1 ? 's' : ''} awaiting review)
                        </span>
                      )}
                    </p>
                  </div>

                  {onClaimItem && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onClaimItem(item);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold text-white bg-[#146B32] hover:bg-[#0E4F24] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>Claim This Item</span>
                    </button>
                  )}
                </div>
              ) : item.status === 'Claimed' ? (
                <div className="p-4 rounded-xl bg-[#FDF3EB] border border-[#DF6A18]/30 flex items-start gap-2.5 text-xs text-[#B8520D]">
                  <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Claim Approved — Awaiting Handover:</strong> The finder has approved an ownership claim. Once the item is physically handed over, the finder will confirm return.
                  </p>
                </div>
              ) : item.status === 'Returned' ? (
                <div className="p-4 rounded-xl bg-[#EBF3FF] border border-[#3B82F6]/30 flex items-start gap-2.5 text-xs text-[#1D4ED8]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Successfully Returned:</strong> This item has been verified and physically handed back to its rightful owner.
                  </p>
                </div>
              ) : null}
            </div>
          )}

          {/* Embedded Poster Claim Review & Handover Panel (for Found Reports) */}
          {isFoundReport && (
            <div className="pt-3 border-t border-[#E5DFD6] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#625D55] flex items-center gap-1.5">
                  {posterToken ? (
                    <Unlock className="w-3.5 h-3.5 text-[#146B32]" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-[#625D55]" />
                  )}
                  <span>Posted This Report? Review Claims &amp; Confirm Return</span>
                </h3>

                {posterToken && onPosterLocked && (
                  <button
                    type="button"
                    onClick={() => onPosterLocked(item.id)}
                    className="text-xs text-[#625D55] hover:text-[#191816] underline cursor-pointer"
                  >
                    Lock Poster View
                  </button>
                )}
              </div>

              {!posterToken ? (
                <form
                  onSubmit={handleUnlockPoster}
                  className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E5DFD6] space-y-2.5"
                >
                  <p className="text-xs text-[#625D55] leading-relaxed">
                    If you posted this report on another device, enter your <strong>Report Management Passcode</strong> to view submitted ownership claims, approve a claimant, or confirm handover.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      required
                      value={passcodeInput}
                      onChange={(e) => setPasscodeInput(e.target.value)}
                      placeholder="Enter your report passcode..."
                      className="flex-1 px-3 py-2 text-xs font-mono bg-white border border-[#E5DFD6] rounded-lg focus:outline-none focus:border-[#146B32]"
                    />
                    <button
                      type="submit"
                      disabled={isUnlockingPoster}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#191816] hover:bg-[#33312E] rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      {isUnlockingPoster && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Unlock Claims</span>
                    </button>
                  </div>
                  {posterUnlockError && (
                    <p className="text-xs text-red-600">{posterUnlockError}</p>
                  )}
                </form>
              ) : (
                <div className="space-y-4">
                  {privateFinderNotes && (
                    <div className="p-3 rounded-lg bg-[#FDF3EB] border border-[#DF6A18]/30 text-xs">
                      <p className="font-semibold text-[#B8520D] flex items-center gap-1.5 mb-1">
                        <Eye className="w-3.5 h-3.5" />
                        <span>Your Private Verification Clue</span>
                      </p>
                      <p className="text-[#191816]">{privateFinderNotes}</p>
                    </div>
                  )}

                  {posterActionError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{posterActionError}</span>
                    </div>
                  )}

                  {posterActionMsg && (
                    <div className="p-3 rounded-lg bg-[#EDF6F0] border border-[#146B32]/30 text-xs text-[#146B32] flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{posterActionMsg}</span>
                    </div>
                  )}

                  {isLoadingClaims ? (
                    <div className="py-4 text-center text-xs text-[#625D55]">
                      Loading claims for your report...
                    </div>
                  ) : posterClaims.length === 0 ? (
                    <div className="p-4 rounded-lg bg-[#FAF8F5] border border-[#E5DFD6] text-xs text-[#625D55] text-center">
                      No ownership claims have been submitted for this item yet.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {posterClaims.map((claim) => {
                        const isBusy = busyClaimId === claim.id;
                        const anotherApproved = posterClaims.some(
                          (other) => other.id !== claim.id && other.status === 'Approved'
                        );
                        const canApprove =
                          (claim.status === 'Pending' || claim.status === 'Under Review') &&
                          item.status === 'Active' &&
                          !anotherApproved;

                        return (
                          <div
                            key={claim.id}
                            className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E5DFD6] space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-white border border-[#E5DFD6]">
                                  {claim.claimCode}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getClaimBadge(
                                    claim.status
                                  )}`}
                                >
                                  {claim.status}
                                </span>
                              </div>
                              <span className="text-[11px] text-[#625D55] tabular-nums">
                                {new Date(claim.submittedAt).toLocaleString('en-IN')}
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              <div className="p-2.5 rounded-lg bg-white border border-[#E5DFD6]">
                                <span className="text-[#625D55]">Claimant: </span>
                                <strong className="text-[#191816]">{claim.claimantName}</strong>
                              </div>
                              <div className="p-2.5 rounded-lg bg-white border border-[#E5DFD6]">
                                <span className="text-[#625D55]">Ref ID: </span>
                                <strong className="font-mono text-[#191816]">
                                  {claim.claimantReference}
                                </strong>
                                {claim.claimantContact && (
                                  <div className="text-[#625D55] mt-0.5">{claim.claimantContact}</div>
                                )}
                              </div>
                            </div>

                            <div className="text-xs space-y-2">
                              <div className="p-2.5 rounded-lg bg-white border border-[#E5DFD6]">
                                <p className="font-semibold text-[#625D55] mb-0.5">
                                  Ownership Explanation
                                </p>
                                <p className="text-[#191816] leading-relaxed">
                                  {claim.ownershipExplanation}
                                </p>
                              </div>
                              <div className="p-2.5 rounded-lg bg-[#EDF6F0]/70 border border-[#146B32]/20">
                                <p className="font-semibold text-[#146B32] mb-0.5">
                                  Private Ownership Proof Details
                                </p>
                                <p className="text-[#191816] leading-relaxed">
                                  {claim.privateDetails}
                                </p>
                              </div>
                            </div>

                            {!claim.handoverConfirmedAt ? (
                              claim.status !== 'Approved' ? (
                                <div className="pt-2 border-t border-[#E5DFD6] space-y-2">
                                  <input
                                    type="text"
                                    value={reviewNotesByClaim[claim.id] ?? claim.reviewNotes ?? ''}
                                    onChange={(e) =>
                                      setReviewNotesByClaim((prev) => ({
                                        ...prev,
                                        [claim.id]: e.target.value
                                      }))
                                    }
                                    placeholder="Optional note for claimant (e.g., where to meet after approval)"
                                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#E5DFD6] rounded-lg focus:outline-none focus:border-[#146B32]"
                                  />

                                  <div className="flex flex-wrap items-center gap-2">
                                    {claim.status === 'Pending' && (
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handlePosterDecision(claim, 'Under Review')}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#EBF3FF] text-[#1D4ED8] border border-[#3B82F6]/30 hover:bg-[#DCEBFE] cursor-pointer disabled:opacity-50"
                                      >
                                        <Clock className="w-3.5 h-3.5" />
                                        <span>Mark Under Review</span>
                                      </button>
                                    )}
                                    {(claim.status === 'Pending' ||
                                      claim.status === 'Under Review') && (
                                      <>
                                        <button
                                          type="button"
                                          disabled={isBusy || !canApprove}
                                          onClick={() => handlePosterDecision(claim, 'Approved')}
                                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#146B32] text-white hover:bg-[#0E4F24] cursor-pointer disabled:opacity-40"
                                        >
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          <span>Approve &amp; Share My Contact</span>
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handlePosterDecision(claim, 'Rejected')}
                                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 cursor-pointer disabled:opacity-50"
                                        >
                                          <XCircle className="w-3.5 h-3.5" />
                                          <span>Reject</span>
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <div className="p-3 rounded-lg bg-[#EDF6F0] border border-[#146B32]/30 space-y-2">
                                  <p className="text-xs font-semibold text-[#146B32]">
                                    Approved — Confirm Once Handed Over to {claim.claimantName}
                                  </p>
                                  <input
                                    type="text"
                                    value={handoverNotesByClaim[claim.id] || ''}
                                    onChange={(e) =>
                                      setHandoverNotesByClaim((prev) => ({
                                        ...prev,
                                        [claim.id]: e.target.value
                                      }))
                                    }
                                    placeholder="Optional handover note (e.g., checked USN card and returned)"
                                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#146B32]/25 rounded-lg focus:outline-none focus:border-[#146B32]"
                                  />
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleConfirmHandover(claim)}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#146B32] text-white hover:bg-[#0E4F24] cursor-pointer disabled:opacity-50"
                                    >
                                      <PackageCheck className="w-4 h-4" />
                                      <span>Confirm Handover &amp; Mark Returned</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handlePosterDecision(claim, 'Rejected')}
                                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-semibold bg-white text-red-700 border border-red-200 hover:bg-red-50 cursor-pointer disabled:opacity-50"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      <span>Revoke &amp; Reopen</span>
                                    </button>
                                  </div>
                                </div>
                              )
                            ) : (
                              <div className="p-2.5 rounded-lg bg-[#EBF3FF] border border-[#3B82F6]/30 text-xs text-[#1D4ED8]">
                                <strong>Handover Confirmed:</strong> Returned on{' '}
                                {new Date(claim.handoverConfirmedAt).toLocaleString('en-IN')}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Poster Listing Controls (Archive / Reopen / Delete) */}
                  <div className="pt-2 border-t border-[#E5DFD6] flex flex-wrap items-center gap-2">
                    {item.status !== 'Archived' && (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => handleStatusChange('Archived')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#F3EFE9] text-[#625D55] hover:bg-[#E8E2D8] border border-[#C5BCB0] cursor-pointer disabled:opacity-50"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Archive</span>
                      </button>
                    )}

                    {item.status !== 'Active' && item.status !== 'Returned' && (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() => handleStatusChange('Active')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EDF6F0] text-[#146B32] hover:bg-[#DFEFE5] border border-[#146B32]/30 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reopen as Active</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleDelete}
                      className={`ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                        confirmDelete
                          ? 'bg-red-600 text-white hover:bg-red-700'
                          : 'bg-red-50 text-red-600 hover:bg-red-100 border border-red-200'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{confirmDelete ? 'Confirm Delete?' : 'Delete Report'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Status Management for Lost Reports & Find Requests */}
          {!isFoundReport && (
            <div className="pt-3 border-t border-[#E5DFD6] space-y-3">
              <h3 className="text-xs font-semibold text-[#625D55]">Manage Item Listing</h3>

              <div className="flex flex-wrap items-center gap-2">
                {item.status !== 'Claimed' && (
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => handleStatusChange('Claimed')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#FDF3EB] text-[#B8520D] hover:bg-[#F9E2D2] border border-[#DF6A18]/30 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Mark as Claimed</span>
                  </button>
                )}

                {item.status !== 'Returned' && (
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => handleStatusChange('Returned')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#EBF3FF] text-[#1D4ED8] hover:bg-[#DCEBFE] border border-[#3B82F6]/30 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Mark as Returned</span>
                  </button>
                )}

                {item.status !== 'Archived' && (
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => handleStatusChange('Archived')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#F3EFE9] text-[#625D55] hover:bg-[#E8E2D8] border border-[#C5BCB0] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Archive</span>
                  </button>
                )}

                {item.status !== 'Active' && (
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => handleStatusChange('Active')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#EDF6F0] text-[#146B32] hover:bg-[#DFEFE5] border border-[#146B32]/30 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reopen as Active</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={handleDelete}
                  className={`ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    confirmDelete
                      ? 'bg-red-600 text-white hover:bg-red-700'
                      : 'bg-red-50 text-red-600 hover:bg-red-100 border border-red-200'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{confirmDelete ? 'Confirm Delete?' : 'Delete Report'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
