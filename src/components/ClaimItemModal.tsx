import React, { useState } from 'react';
import {
  X,
  ShieldCheck,
  Lock,
  CheckCircle2,
  Copy,
  Check,
  AlertCircle,
  Loader2
} from 'lucide-react';
import { ClaimReceipt, LostItemRecord } from '../types';
import { submitClaim } from '../api/claimsApi';
import { PRIMARY_ACTION_BUTTON_CLASS } from './Navbar';

interface ClaimItemModalProps {
  item: LostItemRecord | null;
  onClose: () => void;
  onClaimSubmitted?: (receipt: ClaimReceipt) => void;
}

export const ClaimItemModal: React.FC<ClaimItemModalProps> = ({
  item,
  onClose,
  onClaimSubmitted
}) => {
  const [claimantName, setClaimantName] = useState('');
  const [claimantReference, setClaimantReference] = useState('');
  const [claimantContact, setClaimantContact] = useState('');
  const [ownershipExplanation, setOwnershipExplanation] = useState('');
  const [privateDetails, setPrivateDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ClaimReceipt | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  if (!item) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !claimantName.trim() ||
      !claimantReference.trim() ||
      !ownershipExplanation.trim() ||
      !privateDetails.trim()
    ) {
      setErrorMessage('Please fill in all required ownership verification fields.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      const createdReceipt = await submitClaim({
        itemId: item.id,
        claimantName: claimantName.trim(),
        claimantReference: claimantReference.trim(),
        claimantContact: claimantContact.trim() || undefined,
        ownershipExplanation: ownershipExplanation.trim(),
        privateDetails: privateDetails.trim()
      });
      setReceipt(createdReceipt);
      if (onClaimSubmitted) {
        onClaimSubmitted(createdReceipt);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to submit claim.';
      setErrorMessage(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyCode = async () => {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(receipt.claimCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setCopiedCode(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="claim-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#191816]/60 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-xl bg-white border border-[#E5DFD6] rounded-xl overflow-hidden my-auto max-h-[92vh] flex flex-col shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#E5DFD6] bg-[#FAF8F5]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#146B32]" />
            <div>
              <h2
                id="claim-modal-title"
                className="font-serif text-lg font-semibold text-[#191816]"
              >
                {receipt ? 'Claim Request Submitted' : 'Claim This Item'}
              </h2>
              <p className="text-xs text-[#625D55]">
                {item.name} · {item.location}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close claim dialog"
            className="p-1.5 text-[#625D55] hover:text-[#191816] rounded-lg hover:bg-[#EFECE5] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 sm:p-6">
          {receipt ? (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-[#EDF6F0] border border-[#146B32]/25 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#146B32] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-[#146B32]">
                    Ownership Verification Request Logged
                  </h3>
                  <p className="mt-1 text-xs sm:text-sm text-[#191816] leading-relaxed">
                    Your claim is now <strong className="font-semibold">Pending</strong> review by the person who posted this found-item report. Once they approve your claim, their contact details will be unlocked so you can collect your item.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E5DFD6] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider font-semibold text-[#625D55]">
                      Your Private Claim Tracking Code
                    </p>
                    <p className="mt-0.5 font-mono text-xl font-bold text-[#191816] tracking-wider">
                      {receipt.claimCode}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-[#E5DFD6] hover:bg-[#EFECE5] rounded-lg cursor-pointer"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#146B32]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#625D55]" />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                </div>

                <dl className="pt-3 border-t border-[#E5DFD6] text-xs space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#625D55]">Item Claimed</dt>
                    <dd className="font-medium text-[#191816]">{receipt.itemName}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#625D55]">Reference ID Used</dt>
                    <dd className="font-mono text-[#191816]">{claimantReference}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#625D55]">Current Status</dt>
                    <dd className="font-semibold text-[#B8520D]">{receipt.status}</dd>
                  </div>
                </dl>
              </div>

              <p className="text-xs text-[#625D55] leading-relaxed">
                Keep both your <strong>Claim Code</strong> and <strong>Reference ID</strong> private. You can check your claim progress anytime via <em>Check My Claim</em>.
              </p>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className={PRIMARY_ACTION_BUTTON_CLASS}
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Privacy Notice */}
              <div className="p-3.5 rounded-lg bg-[#FDF3EB] border border-[#DF6A18]/25 flex items-start gap-2.5 text-xs text-[#191816]">
                <Lock className="w-4 h-4 text-[#B8520D] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Confidential Verification:</strong> Your ownership answers and ID reference are never shown publicly. Only the person who posted this report can review them, and their contact details will be revealed to you once your claim is approved.
                </p>
              </div>

              {errorMessage && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 flex items-start gap-2 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="claimant-name"
                    className="block text-xs font-medium text-[#191816] mb-1.5"
                  >
                    Claimant Full Name <span className="text-[#B8520D]">*</span>
                  </label>
                  <input
                    id="claimant-name"
                    type="text"
                    required
                    value={claimantName}
                    onChange={(e) => setClaimantName(e.target.value)}
                    placeholder="e.g. Rohan Kulkarni"
                    className="w-full px-3.5 py-2 text-sm bg-[#FAF8F5] border border-[#E5DFD6] rounded-lg text-[#191816] focus:outline-none focus:border-[#146B32]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="claimant-reference"
                    className="block text-xs font-medium text-[#191816] mb-1.5"
                  >
                    Student USN / Faculty ID / Account Ref{' '}
                    <span className="text-[#B8520D]">*</span>
                  </label>
                  <input
                    id="claimant-reference"
                    type="text"
                    required
                    value={claimantReference}
                    onChange={(e) => setClaimantReference(e.target.value)}
                    placeholder="e.g. 2VX22CS045 or FAC-108"
                    className="w-full px-3.5 py-2 text-sm bg-[#FAF8F5] border border-[#E5DFD6] rounded-lg text-[#191816] focus:outline-none focus:border-[#146B32]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="claimant-contact"
                  className="block text-xs font-medium text-[#191816] mb-1.5"
                >
                  Contact Phone or University Email (Optional)
                </label>
                <input
                  id="claimant-contact"
                  type="text"
                  value={claimantContact}
                  onChange={(e) => setClaimantContact(e.target.value)}
                  placeholder="Phone number or VTU email for handover coordination"
                  className="w-full px-3.5 py-2 text-sm bg-[#FAF8F5] border border-[#E5DFD6] rounded-lg text-[#191816] focus:outline-none focus:border-[#146B32]"
                />
              </div>

              <div>
                <label
                  htmlFor="ownership-explanation"
                  className="block text-xs font-medium text-[#191816] mb-1.5"
                >
                  Why do you believe this item belongs to you?{' '}
                  <span className="text-[#B8520D]">*</span>
                </label>
                <textarea
                  id="ownership-explanation"
                  rows={3}
                  required
                  value={ownershipExplanation}
                  onChange={(e) => setOwnershipExplanation(e.target.value)}
                  placeholder="Explain when and where on campus you misplaced it and how it matches your item..."
                  className="w-full px-3.5 py-2 text-sm bg-[#FAF8F5] border border-[#E5DFD6] rounded-lg text-[#191816] focus:outline-none focus:border-[#146B32]"
                />
              </div>

              <div>
                <label
                  htmlFor="private-ownership-details"
                  className="block text-xs font-medium text-[#191816] mb-1.5"
                >
                  Additional Ownership Details Not Shown in the Public Listing{' '}
                  <span className="text-[#B8520D]">*</span>
                </label>
                <textarea
                  id="private-ownership-details"
                  rows={3}
                  required
                  value={privateDetails}
                  onChange={(e) => setPrivateDetails(e.target.value)}
                  placeholder="Provide proof only the owner would know: serial number, lock screen photo, inner pocket contents, scratches, engraved initials, sticker, or exact accessories..."
                  className="w-full px-3.5 py-2 text-sm bg-[#FAF8F5] border border-[#E5DFD6] rounded-lg text-[#191816] focus:outline-none focus:border-[#146B32]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-[#E5DFD6]">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs sm:text-sm font-medium text-[#625D55] hover:text-[#191816] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`${PRIMARY_ACTION_BUTTON_CLASS} inline-flex items-center gap-2 disabled:opacity-60`}
                >
                  {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isSubmitting ? 'Submitting Claim...' : 'Submit Claim for Review'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
