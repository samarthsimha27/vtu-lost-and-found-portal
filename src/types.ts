export const CAMPUS_LOCATIONS = [
  'Sports Complex',
  'Basketball Court',
  'Ground',
  'Boys’ Mess',
  'Girls’ Mess',
  'Administrative Department',
  'Regional Office / CUE Department',
  'Mechanical and MEA Department',
  'Kateel Canteen',
  'Vidya Bhavan'
] as const;

export type CampusLocation = (typeof CAMPUS_LOCATIONS)[number];

export interface GeoCoordinates {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
}

export interface CampusLocationRecord {
  id: string;
  name: CampusLocation;
  defaultCoordinates: GeoCoordinates;
}

/**
 * Reusable geotagged image structure designed for both form attachments
 * and future Leaflet map marker + image popup integration.
 */
export interface GeotaggedImage {
  imageUrl: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  capturedAt: string; // ISO-8601 timestamp
  source: 'camera' | 'upload';
}

export type IllustrationType =
  | 'calculator'
  | 'id_card'
  | 'notebook'
  | 'electronics'
  | 'keys'
  | 'drafter'
  | 'watch';

export type RecordKind = 'lost_report' | 'find_request' | 'found_report';

export type ItemStatus = 'Active' | 'Claimed' | 'Returned' | 'Archived';

export type ClaimStatus = 'Pending' | 'Under Review' | 'Approved' | 'Rejected';

export interface LostItemRecord {
  id: string;
  kind: RecordKind;
  name: string;
  description: string;
  status: ItemStatus;
  imageUrl?: string;
  geotag?: {
    latitude: number;
    longitude: number;
    accuracy?: number | null;
    capturedAt?: string;
  };
  location: CampusLocation;
  locationCoordinates: GeoCoordinates;
  dateLost: string; // YYYY-MM-DD
  contactName: string;
  /** Publicly omitted on found_report listings until a claim is approved */
  contactInfo?: string;
  contactHidden?: boolean;
  /** Optional private clue provided at posting time; never exposed on public endpoints */
  privateFinderNotes?: string;
  /** Write-only passcode provided when posting a found item */
  posterPasscode?: string;
  createdAt: number;
  illustrationType: IllustrationType;
  /** Non-sensitive aggregate claim counters */
  claimCount?: number;
  hasApprovedClaim?: boolean;
}

export interface CreateItemResponse extends LostItemRecord {
  posterPasscode?: string;
  posterToken?: string;
}

export interface ClaimSubmissionPayload {
  itemId: string;
  claimantName: string;
  claimantReference: string;
  claimantContact?: string;
  ownershipExplanation: string;
  privateDetails: string;
}

export interface ClaimReceipt {
  id: string;
  claimCode: string;
  itemId: string;
  itemName: string;
  status: ClaimStatus;
  submittedAt: number;
}

export interface ClaimLookupResult {
  id: string;
  claimCode: string;
  itemId: string;
  itemName: string;
  itemLocation?: CampusLocation;
  itemStatus?: ItemStatus;
  claimantName: string;
  claimantReference: string;
  status: ClaimStatus;
  reviewNotes?: string;
  submittedAt: number;
  reviewedAt?: number;
  approvedAt?: number;
  handoverConfirmedAt?: number;
  handoverVerifiedBy?: string;
  /** Revealed ONLY to the approved claimant */
  finderContact?: {
    contactName: string;
    contactInfo: string;
    location: CampusLocation;
  };
}

export interface ItemClaimRecord {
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

export interface PosterClaimsResponse {
  claims: ItemClaimRecord[];
  privateFinderNotes?: string;
  contactInfo?: string;
}

export interface ReturnHistoryRecord {
  id: string;
  itemId: string;
  claimId?: string;
  itemName: string;
  originalReportDetails: {
    kind: RecordKind;
    description: string;
    location: CampusLocation;
    dateReported: string;
    finderName: string;
    imageUrl?: string;
    illustrationType: IllustrationType;
  };
  claimantName?: string;
  claimantReference: string;
  approvalDate: number;
  returnConfirmationDate: number;
  verifiedBy: string;
  handoverNotes?: string;
}

/**
 * Normalized marker payload prepared for future Leaflet integration.
 */
export interface MapMarkerPayload {
  id: string;
  kind: RecordKind;
  title: string;
  status: ItemStatus;
  locationName: CampusLocation;
  coordinates: GeoCoordinates;
  hasExactGeotag: boolean;
  imageUrl?: string;
  capturedAt?: string;
  dateLost: string;
}
