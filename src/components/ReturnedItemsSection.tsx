import React from 'react';
import { Award, CheckCircle2, MapPin, Calendar, ShieldCheck, UserCheck } from 'lucide-react';
import { ReturnHistoryRecord } from '../types';
import { ItemIllustration } from './ItemIllustration';
import { formatDisplayDate } from './ItemDetailModal';

interface ReturnedItemsSectionProps {
  records: ReturnHistoryRecord[];
  isLoading?: boolean;
}

function formatDateTime(ts: number): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export const ReturnedItemsSection: React.FC<ReturnedItemsSectionProps> = ({
  records,
  isLoading
}) => {
  return (
    <section
      id="successfully-returned-items"
      aria-label="Successfully Returned Items"
      className="border-t border-[#E5DFD6] bg-white"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-12">
        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-6 border-b border-[#E5DFD6]">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#EBF3FF] text-[#1D4ED8] border border-[#3B82F6]/25 mb-2">
              <Award className="w-3.5 h-3.5" />
              <span>Verified Handover Ledger</span>
            </div>
            <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#191816] tracking-tight">
              Successfully Returned Items
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#625D55]">
              Campus items verified by the report poster and physically returned to their rightful owners. Sensitive ownership answers remain strictly confidential.
            </p>
          </div>

          <div className="text-xs font-mono tabular-nums text-[#625D55] shrink-0">
            Total Verified Returns:{' '}
            <strong className="text-[#191816] text-sm">{records.length}</strong>
          </div>
        </div>

        {/* Records Grid */}
        {isLoading ? (
          <div className="py-10 text-center text-sm text-[#625D55]">
            Loading verified return history...
          </div>
        ) : records.length > 0 ? (
          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {records.map((rec) => (
              <article
                key={rec.id}
                className="bg-[#FAF8F5] border border-[#E5DFD6] rounded-xl overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="relative border-b border-[#E5DFD6] bg-white">
                    <ItemIllustration
                      type={rec.originalReportDetails.illustrationType}
                      imageUrl={rec.originalReportDetails.imageUrl}
                      alt={rec.itemName}
                      className="h-40 w-full"
                    />
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#EBF3FF] text-[#1D4ED8] border border-[#3B82F6]/30 shadow-xs">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Returned</span>
                    </span>
                  </div>

                  <div className="p-5 space-y-3">
                    <div>
                      <h3 className="font-serif text-lg font-semibold text-[#191816] leading-snug">
                        {rec.itemName}
                      </h3>
                      <p className="mt-1 text-xs text-[#625D55] line-clamp-2 leading-relaxed">
                        {rec.originalReportDetails.description}
                      </p>
                    </div>

                    {/* Original Report & Verification Metadata */}
                    <dl className="pt-3 border-t border-[#E5DFD6] text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#625D55] inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-[#146B32]" />
                          <span>Found At</span>
                        </dt>
                        <dd className="font-medium text-[#191816] text-right">
                          {rec.originalReportDetails.location}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#625D55] inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          <span>Reported Date</span>
                        </dt>
                        <dd className="tabular-nums text-[#191816]">
                          {formatDisplayDate(rec.originalReportDetails.dateReported)}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#625D55]">Found By</dt>
                        <dd className="font-medium text-[#191816] text-right">
                          {rec.originalReportDetails.finderName}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#625D55] inline-flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5 text-[#146B32]" />
                          <span>Claimant Ref</span>
                        </dt>
                        <dd className="font-mono text-[#191816]">{rec.claimantReference}</dd>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#625D55]">Claim Approved</dt>
                        <dd className="tabular-nums text-[#191816]">
                          {formatDateTime(rec.approvalDate)}
                        </dd>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-[#625D55]">Return Confirmed</dt>
                        <dd className="tabular-nums font-semibold text-[#1D4ED8]">
                          {formatDateTime(rec.returnConfirmationDate)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                </div>

                <div className="px-5 py-3 border-t border-[#E5DFD6] bg-white flex items-center justify-between text-xs text-[#625D55]">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#146B32]">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Return verified by {rec.verifiedBy}</span>
                  </span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-6 py-10 px-6 bg-[#FAF8F5] border border-dashed border-[#CFC7B8] rounded-xl text-center max-w-xl mx-auto">
            <p className="font-serif text-base font-semibold text-[#191816]">
              No completed returns recorded yet
            </p>
            <p className="mt-1 text-xs sm:text-sm text-[#625D55] leading-relaxed">
              Once a found item is claimed, verified by a campus administrator, and physically handed back to its owner, it will appear in this verified return ledger.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
