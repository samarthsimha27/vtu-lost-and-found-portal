import React, { useState } from 'react';
import {
  X,
  Search,
  ShieldCheck,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Loader2,
  Mail,
  Phone,
  Copy,
  Check,
  Lock
} from 'lucide-react';
import { ClaimLookupResult, ClaimStatus } from '../types';
import { lookupClaimStatus } from '../api/claimsApi';
import { PRIMARY_ACTION_BUTTON_CLASS } from './Navbar';

interface ClaimStatusModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function getClaimStatusStyle(status: ClaimStatus) {
  switch (status) {
    case 'Approved':
      return {
        badge: 'bg-[#EDF6F0] text-[#146B32] border-[#146B32]/30',
        icon: <CheckCircle2 className="w-4 h-4 text-[#146B32]" />
      };
    case 'Under Review':
      return {
        badge: 'bg-[#EBF3FF] text-[#1D4ED8] border-[#3B82F6]/30',
        icon: <Clock className="w-4 h-4 text-[#1D4ED8]" />
      };
    case 'Rejected':
      return {
        badge: 'bg-red-50 text-red-700 border-red-200',
        icon: <XCircle className="w-4 h-4 text-red-600" />
      };
    case 'Pending':
    default:
      return {
        badge: 'bg-[#FDF3EB] text-[#B8520D] border-[#DF6A18]/30',
        icon: <Clock className="w-4 h-4 text-[#B8520D]" />
      };
  }
}

export const ClaimStatusModal: React.FC<ClaimStatusModalProps> = ({ isOpen, onClose }) => {
  const [claimCode, setClaimCode] = useState('');
  const [claimantReference, setClaimantReference] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ClaimLookupResult | null>(null);
  const [copiedContact, setCopiedContact] = useState(false);

  if (!isOpen) return null;

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimCode.trim() || !claimantReference.trim()) return;

    setIsLoading(true);
    setError(null);
    setResult(null);

    try {
      const data = await lookupClaimStatus(claimCode, claimantReference);
      setResult(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to locate claim.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopyContact = async () => {
    if (!result?.finderContact) return;
    try {
      await navigator.clipboard.writeText(
        `${result.finderContact.contactName} — ${result.finderContact.contactInfo}`
      );
      setCopiedContact(true);
      window.setTimeout(() => setCopiedContact(false), 2000);
    } catch {
      setCopiedContact(false);
    }
  };

  const statusMeta = result ? getClaimStatusStyle(result.status) : null;
  const emailMatch = result?.finderContact?.contactInfo.match(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/
  );
  const phoneMatch = result?.finderContact?.contactInfo.match(/(\+?\d[\d\s-]{8,}\d)/);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="claim-lookup-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#191816]/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-white border border-[#E5DFD6] rounded-xl overflow-hidden my-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#E5DFD6] bg-[#FAF8F5]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#146B32]" />
            <div>
              <h2 id="claim-lookup-title" className="font-serif text-lg font-semibold text-[#191816]">
                Check Your Claim Status
              </h2>
              <p className="text-xs text-[#625D55]">
                View approval status &amp; unlock finder contact details once approved
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close claim status modal"
            className="p-1.5 text-[#625D55] hover:text-[#191816] rounded-lg hover:bg-[#EFECE5] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-5">
          <form onSubmit={handleLookup} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="lookup-claim-code"
                  className="block text-xs font-medium text-[#191816] mb-1"
                >
                  Claim Code
                </label>
                <input
                  id="lookup-claim-code"
                  type="text"
                  required
                  value={claimCode}
                  onChange={(e) => setClaimCode(e.target.value)}
                  placeholder="CLM-XXXXXX"
                  className="w-full px-3 py-2 text-sm font-mono uppercase bg-[#FAF8F5] border border-[#E5DFD6] rounded-lg focus:outline-none focus:border-[#146B32]"
                />
              </div>

              <div>
                <label
                  htmlFor="lookup-reference-id"
                  className="block text-xs font-medium text-[#191816] mb-1"
                >
                  Student / Faculty Reference ID
                </label>
                <input
                  id="lookup-reference-id"
                  type="text"
                  required
                  value={claimantReference}
                  onChange={(e) => setClaimantReference(e.target.value)}
                  placeholder="Your USN or Faculty ID"
                  className="w-full px-3 py-2 text-sm bg-[#FAF8F5] border border-[#E5DFD6] rounded-lg focus:outline-none focus:border-[#146B32]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className={`${PRIMARY_ACTION_BUTTON_CLASS} w-full inline-flex items-center justify-center gap-2`}
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span>{isLoading ? 'Verifying...' : 'View Claim Status'}</span>
            </button>
          </form>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {result && statusMeta && (
            <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E5DFD6] space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-xs text-[#625D55]">{result.claimCode}</p>
                  <h3 className="font-serif text-base font-semibold text-[#191816]">
                    {result.itemName}
                  </h3>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${statusMeta.badge}`}
                >
                  {statusMeta.icon}
                  <span>{result.status}</span>
                </span>
              </div>

              <dl className="text-xs space-y-1.5 pt-2 border-t border-[#E5DFD6]">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#625D55]">Claimant</dt>
                  <dd className="font-medium text-[#191816]">
                    {result.claimantName} ({result.claimantReference})
                  </dd>
                </div>
                {result.itemLocation && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#625D55]">Campus Location</dt>
                    <dd className="font-medium text-[#191816]">{result.itemLocation}</dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-[#625D55]">Submitted</dt>
                  <dd className="tabular-nums text-[#191816]">
                    {new Date(result.submittedAt).toLocaleString('en-IN')}
                  </dd>
                </div>
                {result.approvedAt && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#625D55]">Approved On</dt>
                    <dd className="tabular-nums text-[#146B32] font-medium">
                      {new Date(result.approvedAt).toLocaleString('en-IN')}
                    </dd>
                  </div>
                )}
                {result.handoverConfirmedAt && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#625D55]">Handover Confirmed</dt>
                    <dd className="tabular-nums text-[#1D4ED8] font-medium">
                      {new Date(result.handoverConfirmedAt).toLocaleString('en-IN')} by{' '}
                      {result.handoverVerifiedBy}
                    </dd>
                  </div>
                )}
              </dl>

              {result.reviewNotes && (
                <div className="p-2.5 rounded-lg bg-white border border-[#E5DFD6] text-xs text-[#191816]">
                  <span className="font-semibold text-[#625D55]">Poster Note: </span>
                  {result.reviewNotes}
                </div>
              )}

              {/* Finder Contact Details Revealed ONLY After Poster Approval */}
              {result.status === 'Approved' && result.finderContact ? (
                <div className="p-3.5 rounded-lg bg-[#EDF6F0] border border-[#146B32]/30 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#146B32]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Claim Approved — Finder Contact Details Unlocked</span>
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-[#191816]">
                      {result.finderContact.contactName}
                    </p>
                    <p className="text-xs font-mono text-[#191816] mt-0.5 break-all">
                      {result.finderContact.contactInfo}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {emailMatch && (
                      <a
                        href={`mailto:${emailMatch[0]}?subject=${encodeURIComponent(
                          `Approved Claim ${result.claimCode} - ${result.itemName}`
                        )}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#146B32] hover:bg-[#0E4F24] rounded-lg"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Email</span>
                      </a>
                    )}
                    {phoneMatch && (
                      <a
                        href={`tel:${phoneMatch[0].replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#146B32] bg-white border border-[#146B32]/30 hover:bg-[#DFEFE5] rounded-lg"
                      >
                        <Phone className="w-3.5 h-3.5" />
                        <span>Call</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyContact}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#191816] bg-white border border-[#E5DFD6] hover:bg-[#EFECE5] rounded-lg cursor-pointer"
                    >
                      {copiedContact ? (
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
                result.status !== 'Rejected' && (
                  <div className="p-3 rounded-lg bg-white border border-[#E5DFD6] flex items-start gap-2 text-xs text-[#625D55]">
                    <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#B8520D]" />
                    <span>
                      The finder&apos;s contact information will appear here once they review and approve your claim.
                    </span>
                  </div>
                )
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
