import mongoose, { Schema, Document } from 'mongoose';

export type ClaimStatus = 'Pending' | 'Under Review' | 'Approved' | 'Rejected';

export interface IClaim extends Document {
  id: string;
  claimCode: string;
  itemId: string;
  itemName: string;
  claimantName: string;
  claimantReference: string;
  claimantContact?: string;
  ownershipExplanation: string;
  privateDetails: string;
  status: ClaimStatus;
  reviewNotes?: string;
  reviewedBy?: string;
  submittedAt: number;
  reviewedAt?: number;
  approvedAt?: number;
  handoverConfirmedAt?: number;
  handoverVerifiedBy?: string;
  handoverNotes?: string;
}

const ClaimSchema = new Schema<IClaim>(
  {
    id: { type: String, required: true, unique: true, index: true },
    claimCode: { type: String, required: true, unique: true, index: true },
    itemId: { type: String, required: true, index: true },
    itemName: { type: String, required: true, trim: true },
    claimantName: { type: String, required: true, trim: true },
    claimantReference: { type: String, required: true, trim: true },
    claimantContact: { type: String, trim: true },
    ownershipExplanation: { type: String, required: true, trim: true },
    privateDetails: { type: String, required: true, trim: true },
    status: {
      type: String,
      required: true,
      enum: ['Pending', 'Under Review', 'Approved', 'Rejected'],
      default: 'Pending',
      index: true
    },
    reviewNotes: { type: String, trim: true },
    reviewedBy: { type: String, trim: true },
    submittedAt: { type: Number, required: true, default: () => Date.now(), index: true },
    reviewedAt: { type: Number },
    approvedAt: { type: Number },
    handoverConfirmedAt: { type: Number },
    handoverVerifiedBy: { type: String, trim: true },
    handoverNotes: { type: String, trim: true }
  },
  {
    timestamps: false,
    toJSON: {
      transform: (_doc, ret: Record<string, unknown>) => {
        delete ret._id;
        delete ret.__v;
        return ret;
      }
    }
  }
);

// Prevent multiple conflicting claims from ever being Approved simultaneously for the same item
ClaimSchema.index(
  { itemId: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'Approved' }
  }
);

export const Claim: mongoose.Model<IClaim> =
  (mongoose.models.Claim as mongoose.Model<IClaim>) ||
  mongoose.model<IClaim>('Claim', ClaimSchema);
