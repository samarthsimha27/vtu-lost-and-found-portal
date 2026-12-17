import mongoose, { Schema, Document } from 'mongoose';
import { CampusLocation, IllustrationType, RecordKind } from './Item';

export interface IReturnHistory extends Document {
  id: string;
  itemId: string;
  claimId: string;
  itemName: string;
  originalReportDetails: {
    kind: RecordKind;
    description: string;
    location: CampusLocation;
    dateReported: string;
    finderName: string;
    finderContact: string;
    imageUrl?: string;
    illustrationType: IllustrationType;
  };
  claimantName: string;
  claimantReference: string;
  approvalDate: number;
  returnConfirmationDate: number;
  verifiedBy: string;
  handoverNotes?: string;
}

const ReturnHistorySchema = new Schema<IReturnHistory>(
  {
    id: { type: String, required: true, unique: true, index: true },
    itemId: { type: String, required: true, unique: true, index: true },
    claimId: { type: String, required: true, index: true },
    itemName: { type: String, required: true, trim: true },
    originalReportDetails: {
      kind: { type: String, required: true, enum: ['lost_report', 'find_request', 'found_report'] },
      description: { type: String, required: true, trim: true },
      location: { type: String, required: true },
      dateReported: { type: String, required: true },
      finderName: { type: String, required: true, trim: true },
      finderContact: { type: String, required: true, trim: true },
      imageUrl: { type: String },
      illustrationType: {
        type: String,
        required: true,
        enum: ['calculator', 'id_card', 'notebook', 'electronics', 'keys', 'drafter', 'watch']
      }
    },
    claimantName: { type: String, required: true, trim: true },
    claimantReference: { type: String, required: true, trim: true },
    approvalDate: { type: Number, required: true },
    returnConfirmationDate: { type: Number, required: true, index: true },
    verifiedBy: { type: String, required: true, trim: true },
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

export const ReturnHistory: mongoose.Model<IReturnHistory> =
  (mongoose.models.ReturnHistory as mongoose.Model<IReturnHistory>) ||
  mongoose.model<IReturnHistory>('ReturnHistory', ReturnHistorySchema);
