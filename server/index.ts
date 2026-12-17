import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { connectDB, getIsConnected } from './db';
import { Item, ItemStatus, RecordKind } from './models/Item';
import { Claim, ClaimStatus } from './models/Claim';
import { ReturnHistory } from './models/ReturnHistory';
import { SAMPLE_ITEMS } from './sampleData';
import {
  createPosterToken,
  extractBearerToken,
  generatePosterPasscode,
  hashPasscode,
  verifyPasscode,
  verifyPosterToken
} from './posterAuth';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
// 20mb limit so base64 geotagged pictures don't exceed body limit
app.use(express.json({ limit: '20mb' }));
app.use(express.urlencoded({ extended: true, limit: '20mb' }));

// In-memory fallback repositories when MongoDB server is offline
let fallbackStore: Record<string, unknown>[] = [];
let fallbackClaims: Record<string, unknown>[] = [];
let fallbackReturns: Record<string, unknown>[] = [];

const VALID_STATUSES: ItemStatus[] = ['Active', 'Claimed', 'Returned', 'Archived'];
const VALID_KINDS: RecordKind[] = ['lost_report', 'find_request', 'found_report'];

/**
 * Strip private finder verification notes, passcode hashes, and (for found reports)
 * contactInfo so finder contact details stay hidden until a claim is approved.
 */
function sanitizePublicItem(
  item: Record<string, unknown>,
  claimStats?: { pendingCount: number; hasApprovedClaim: boolean }
): Record<string, unknown> {
  const {
    privateFinderNotes: _hiddenNotes,
    posterPasscodeHash: _hiddenHash,
    _id,
    __v,
    ...rest
  } = item;

  const rawGeotag = rest.geotag as
    | { latitude?: unknown; longitude?: unknown }
    | undefined;
  const hasValidGeotag =
    Boolean(rawGeotag) &&
    typeof rawGeotag?.latitude === 'number' &&
    Number.isFinite(rawGeotag.latitude) &&
    typeof rawGeotag?.longitude === 'number' &&
    Number.isFinite(rawGeotag.longitude);

  const normalizedRest: Record<string, unknown> = {
    ...rest,
    geotag: hasValidGeotag ? rest.geotag : undefined
  };

  const isFoundReport = normalizedRest.kind === 'found_report';
  const safeBase: Record<string, unknown> = isFoundReport
    ? {
        ...normalizedRest,
        contactInfo: undefined,
        contactHidden: true
      }
    : normalizedRest;

  if (claimStats) {
    return {
      ...safeBase,
      claimCount: claimStats.pendingCount,
      hasApprovedClaim: claimStats.hasApprovedClaim
    };
  }
  return safeBase;
}

/**
 * Mask student/faculty ID or email for public return logs so personal details are not exposed.
 */
function maskReference(reference: string): string {
  const clean = reference.trim();
  if (!clean) return 'Verified Owner';
  if (clean.includes('@')) {
    const [local, domain] = clean.split('@');
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@${domain}`;
  }
  if (clean.length <= 4) {
    return `${clean[0]}***`;
  }
  return `${clean.slice(0, 3)}***${clean.slice(-3)}`;
}

function formatPublicReturnRecord(record: Record<string, unknown>): Record<string, unknown> {
  const { _id, __v, ...rest } = record;
  const orig = (rest.originalReportDetails || {}) as Record<string, unknown>;

  return {
    id: rest.id,
    itemId: rest.itemId,
    itemName: rest.itemName,
    originalReportDetails: {
      kind: orig.kind,
      description: orig.description,
      location: orig.location,
      dateReported: orig.dateReported,
      finderName: orig.finderName,
      imageUrl: orig.imageUrl,
      illustrationType: orig.illustrationType
    },
    claimantReference: maskReference(String(rest.claimantReference || '')),
    approvalDate: rest.approvalDate,
    returnConfirmationDate: rest.returnConfirmationDate,
    verifiedBy: rest.verifiedBy
  };
}

function generateClaimCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `CLM-${suffix}`;
}

// Health Check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    database: getIsConnected() ? 'mongodb' : 'in-memory-fallback',
    timestamp: new Date().toISOString()
  });
});

// ============================================================================
// ITEMS CRUD ROUTES
// ============================================================================

/**
 * POST /api/items
 * Create a new lost report, found report, or find request.
 * For found reports, sets/generates a poster passcode and returns a posterToken
 * so the poster can review and approve claims directly on their item.
 */
app.post('/api/items', async (req: Request, res: Response) => {
  try {
    const {
      kind,
      name,
      description,
      location,
      locationCoordinates,
      dateLost,
      contactName,
      contactInfo,
      privateFinderNotes,
      posterPasscode,
      imageUrl,
      geotag,
      status,
      illustrationType,
      id
    } = req.body;

    if (!name || !description || !location || !dateLost || !contactName || !contactInfo) {
      return res.status(400).json({
        error:
          'Missing required fields: name, description, location, dateLost, contactName, and contactInfo are required.'
      });
    }

    const itemKind: RecordKind = VALID_KINDS.includes(kind) ? kind : 'lost_report';
    const itemStatus: ItemStatus = VALID_STATUSES.includes(status) ? status : 'Active';
    const prefix =
      itemKind === 'found_report' ? 'found' : itemKind === 'find_request' ? 'req' : 'lost';
    const itemId =
      id || `vtu-${prefix}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const now = Date.now();

    const plainPasscode =
      itemKind === 'found_report'
        ? posterPasscode && String(posterPasscode).trim().length >= 4
          ? String(posterPasscode).trim()
          : generatePosterPasscode()
        : undefined;

    const newItemData: Record<string, unknown> = {
      id: itemId,
      kind: itemKind,
      name: String(name).trim(),
      description: String(description).trim(),
      status: itemStatus,
      imageUrl: imageUrl || undefined,
      geotag: geotag || undefined,
      location: String(location).trim(),
      locationCoordinates: locationCoordinates || { latitude: 15.7778, longitude: 74.4645 },
      dateLost: String(dateLost).trim(),
      contactName: String(contactName).trim(),
      contactInfo: String(contactInfo).trim(),
      privateFinderNotes:
        itemKind === 'found_report' && privateFinderNotes
          ? String(privateFinderNotes).trim()
          : undefined,
      posterPasscodeHash: plainPasscode ? hashPasscode(plainPasscode) : undefined,
      illustrationType: illustrationType || 'electronics',
      createdAt: now
    };

    const posterSession =
      itemKind === 'found_report' ? createPosterToken(itemId, String(contactName)) : null;

    if (getIsConnected()) {
      const created = await Item.create(newItemData);
      const sanitized = sanitizePublicItem(created.toJSON() as Record<string, unknown>, {
        pendingCount: 0,
        hasApprovedClaim: false
      });
      return res.status(201).json({
        ...sanitized,
        ...(plainPasscode ? { posterPasscode: plainPasscode } : {}),
        ...(posterSession ? { posterToken: posterSession.token } : {})
      });
    } else {
      fallbackStore.unshift(newItemData);
      const sanitized = sanitizePublicItem(newItemData, {
        pendingCount: 0,
        hasApprovedClaim: false
      });
      return res.status(201).json({
        ...sanitized,
        ...(plainPasscode ? { posterPasscode: plainPasscode } : {}),
        ...(posterSession ? { posterToken: posterSession.token } : {})
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error creating item:', message);
    return res.status(500).json({ error: 'Failed to create item', details: message });
  }
});

/**
 * GET /api/items
 * Public items listing (privateFinderNotes, posterPasscodeHash, and found_report contactInfo stripped).
 */
app.get('/api/items', async (req: Request, res: Response) => {
  try {
    const { location, category, keyword, q, status, kind } = req.query;
    const searchTerm = (keyword || q || '') as string;

    if (getIsConnected()) {
      const query: Record<string, unknown> = {};

      if (kind && VALID_KINDS.includes(kind as RecordKind)) {
        query.kind = kind;
      }
      if (location && location !== 'All Locations') {
        query.location = location;
      }
      if (category && category !== 'All Categories') {
        query.illustrationType = category;
      }
      if (status && VALID_STATUSES.includes(status as ItemStatus)) {
        query.status = status;
      }
      if (searchTerm.trim()) {
        const regex = new RegExp(searchTerm.trim(), 'i');
        query.$or = [{ name: regex }, { description: regex }];
      }

      const items = await Item.find(query)
        .select('-privateFinderNotes -posterPasscodeHash')
        .sort({ createdAt: -1 })
        .lean();
      const itemIds = items.map((i) => i.id);
      const claims = itemIds.length
        ? await Claim.find({ itemId: { $in: itemIds } }).select('itemId status').lean()
        : [];

      const statsMap = new Map<string, { pendingCount: number; hasApprovedClaim: boolean }>();
      for (const c of claims) {
        const current = statsMap.get(c.itemId) || { pendingCount: 0, hasApprovedClaim: false };
        if (c.status === 'Pending' || c.status === 'Under Review') {
          current.pendingCount += 1;
        }
        if (c.status === 'Approved') {
          current.hasApprovedClaim = true;
        }
        statsMap.set(c.itemId, current);
      }

      const sanitized = items.map((item) =>
        sanitizePublicItem(
          item as unknown as Record<string, unknown>,
          statsMap.get(item.id) || { pendingCount: 0, hasApprovedClaim: false }
        )
      );
      return res.json(sanitized);
    } else {
      let filtered = [...fallbackStore];

      if (kind && VALID_KINDS.includes(kind as RecordKind)) {
        filtered = filtered.filter((i) => i.kind === kind);
      }
      if (location && location !== 'All Locations') {
        filtered = filtered.filter((i) => i.location === location);
      }
      if (category && category !== 'All Categories') {
        filtered = filtered.filter((i) => i.illustrationType === category);
      }
      if (status && VALID_STATUSES.includes(status as ItemStatus)) {
        filtered = filtered.filter((i) => i.status === status);
      }
      if (searchTerm.trim()) {
        const term = searchTerm.trim().toLowerCase();
        filtered = filtered.filter(
          (i) =>
            String(i.name || '').toLowerCase().includes(term) ||
            String(i.description || '').toLowerCase().includes(term)
        );
      }

      filtered.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));

      const sanitized = filtered.map((item) => {
        const related = fallbackClaims.filter((c) => c.itemId === item.id);
        const pendingCount = related.filter(
          (c) => c.status === 'Pending' || c.status === 'Under Review'
        ).length;
        const hasApprovedClaim = related.some((c) => c.status === 'Approved');
        return sanitizePublicItem(item, { pendingCount, hasApprovedClaim });
      });

      return res.json(sanitized);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error fetching items:', message);
    return res.status(500).json({ error: 'Failed to fetch items', details: message });
  }
});

/**
 * GET /api/items/:id
 * Fetch individual public item details (sensitive fields & found_report contactInfo stripped).
 */
app.get('/api/items/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;

    if (getIsConnected()) {
      const item = await Item.findOne({ id })
        .select('-privateFinderNotes -posterPasscodeHash')
        .lean();
      if (!item) {
        return res.status(404).json({ error: `Item with id '${id}' not found` });
      }
      const claims = await Claim.find({ itemId: id }).select('status').lean();
      const pendingCount = claims.filter(
        (c) => c.status === 'Pending' || c.status === 'Under Review'
      ).length;
      const hasApprovedClaim = claims.some((c) => c.status === 'Approved');
      return res.json(
        sanitizePublicItem(item as unknown as Record<string, unknown>, {
          pendingCount,
          hasApprovedClaim
        })
      );
    } else {
      const item = fallbackStore.find((i) => i.id === id);
      if (!item) {
        return res.status(404).json({ error: `Item with id '${id}' not found` });
      }
      const claims = fallbackClaims.filter((c) => c.itemId === id);
      const pendingCount = claims.filter(
        (c) => c.status === 'Pending' || c.status === 'Under Review'
      ).length;
      const hasApprovedClaim = claims.some((c) => c.status === 'Approved');
      return res.json(sanitizePublicItem(item, { pendingCount, hasApprovedClaim }));
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error fetching item ${req.params.id}:`, message);
    return res.status(500).json({ error: 'Failed to fetch item', details: message });
  }
});

/**
 * PATCH /api/items/:id/status
 * Update item status. Found items require the report poster's token and must use
 * the claim approval / handover flow for Claimed/Returned transitions.
 */
app.patch('/api/items/:id/status', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!status || !VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        error: `Invalid status. Must be one of: ${VALID_STATUSES.join(', ')}`
      });
    }

    const posterSession = verifyPosterToken(extractBearerToken(req), id);

    if (getIsConnected()) {
      const existing = await Item.findOne({ id }).lean();
      if (!existing) {
        return res.status(404).json({ error: `Item with id '${id}' not found` });
      }

      if (existing.kind === 'found_report') {
        if (!posterSession) {
          return res.status(401).json({
            error: 'Only the report poster can update status on this found-item listing.'
          });
        }
        if (status === 'Claimed' || status === 'Returned') {
          return res.status(400).json({
            error:
              'Please approve a claim and confirm handover inside the item claims panel to mark as Claimed or Returned.'
          });
        }
        if (status === 'Active' && existing.status === 'Returned') {
          return res.status(400).json({
            error: 'Returned items with a completed return history cannot be reopened as Active.'
          });
        }
      }

      const updated = await Item.findOneAndUpdate(
        { id },
        { $set: { status } },
        { new: true, lean: true }
      ).select('-privateFinderNotes -posterPasscodeHash');

      return res.json(sanitizePublicItem(updated as unknown as Record<string, unknown>));
    } else {
      const index = fallbackStore.findIndex((i) => i.id === id);
      if (index === -1) {
        return res.status(404).json({ error: `Item with id '${id}' not found` });
      }

      const existing = fallbackStore[index];
      if (existing.kind === 'found_report') {
        if (!posterSession) {
          return res.status(401).json({
            error: 'Only the report poster can update status on this found-item listing.'
          });
        }
        if (status === 'Claimed' || status === 'Returned') {
          return res.status(400).json({
            error:
              'Please approve a claim and confirm handover inside the item claims panel to mark as Claimed or Returned.'
          });
        }
        if (status === 'Active' && existing.status === 'Returned') {
          return res.status(400).json({
            error: 'Returned items with a completed return history cannot be reopened as Active.'
          });
        }
      }

      fallbackStore[index] = {
        ...fallbackStore[index],
        status
      };

      return res.json(sanitizePublicItem(fallbackStore[index]));
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error updating status for item ${req.params.id}:`, message);
    return res.status(500).json({ error: 'Failed to update item status', details: message });
  }
});

/**
 * DELETE /api/items/:id
 * Remove a listing (requires posterToken for found_report items).
 */
app.delete('/api/items/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const posterSession = verifyPosterToken(extractBearerToken(req), id);

    if (getIsConnected()) {
      const existing = await Item.findOne({ id }).lean();
      if (!existing) {
        return res.status(404).json({ error: `Item with id '${id}' not found` });
      }
      if (existing.kind === 'found_report' && !posterSession) {
        return res.status(401).json({
          error: 'Poster authorization required to delete this found-item report.'
        });
      }
      await Item.findOneAndDelete({ id });
      await Claim.deleteMany({ itemId: id });
      return res.json({
        success: true,
        message: 'Item deleted successfully',
        id
      });
    } else {
      const index = fallbackStore.findIndex((i) => i.id === id);
      if (index === -1) {
        return res.status(404).json({ error: `Item with id '${id}' not found` });
      }
      if (fallbackStore[index].kind === 'found_report' && !posterSession) {
        return res.status(401).json({
          error: 'Poster authorization required to delete this found-item report.'
        });
      }
      fallbackStore.splice(index, 1);
      fallbackClaims = fallbackClaims.filter((c) => c.itemId !== id);
      return res.json({
        success: true,
        message: 'Item deleted successfully',
        id
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error deleting item ${req.params.id}:`, message);
    return res.status(500).json({ error: 'Failed to delete item', details: message });
  }
});

// ============================================================================
// POSTER UNLOCK & CLAIM REVIEW ROUTES (NO SEPARATE ADMIN PORTAL)
// ============================================================================

/**
 * POST /api/items/:id/poster-unlock
 * Verify the report management passcode for a found-item listing and return a posterToken.
 */
app.post('/api/items/:id/poster-unlock', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { passcode } = req.body || {};

    if (!passcode || !String(passcode).trim()) {
      return res.status(400).json({ error: 'Report management passcode is required.' });
    }

    if (getIsConnected()) {
      const item = await Item.findOne({ id }).lean();
      if (!item) {
        return res.status(404).json({ error: 'Item report not found.' });
      }
      if (item.kind !== 'found_report') {
        return res.status(400).json({ error: 'Only found-item reports support claim review.' });
      }
      if (!verifyPasscode(String(passcode), item.posterPasscodeHash)) {
        return res.status(401).json({ error: 'Invalid report management passcode.' });
      }
      const { token, expiresAt } = createPosterToken(item.id, item.contactName);
      return res.json({
        posterToken: token,
        posterName: item.contactName,
        itemId: item.id,
        expiresAt
      });
    } else {
      const item = fallbackStore.find((i) => i.id === id);
      if (!item) {
        return res.status(404).json({ error: 'Item report not found.' });
      }
      if (item.kind !== 'found_report') {
        return res.status(400).json({ error: 'Only found-item reports support claim review.' });
      }
      if (!verifyPasscode(String(passcode), String(item.posterPasscodeHash || ''))) {
        return res.status(401).json({ error: 'Invalid report management passcode.' });
      }
      const { token, expiresAt } = createPosterToken(String(item.id), String(item.contactName));
      return res.json({
        posterToken: token,
        posterName: String(item.contactName),
        itemId: String(item.id),
        expiresAt
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error unlocking poster controls:', message);
    return res.status(500).json({ error: 'Failed to verify passcode', details: message });
  }
});

/**
 * GET /api/items/:id/claims
 * Poster-only: fetch all claims submitted for this item, along with the poster's
 * private verification clue so the poster can verify ownership proofs.
 */
app.get('/api/items/:id/claims', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const posterSession = verifyPosterToken(extractBearerToken(req), id);
    if (!posterSession) {
      return res.status(401).json({
        error: 'Poster authorization required to view claims for this item.'
      });
    }

    if (getIsConnected()) {
      const item = await Item.findOne({ id }).lean();
      if (!item) {
        return res.status(404).json({ error: 'Item report not found.' });
      }
      const claims = await Claim.find({ itemId: id }).sort({ submittedAt: -1 }).lean();
      const cleanClaims = claims.map((c) => {
        const { _id, __v, ...rest } = c as unknown as Record<string, unknown>;
        return rest;
      });
      return res.json({
        claims: cleanClaims,
        privateFinderNotes: item.privateFinderNotes,
        contactInfo: item.contactInfo
      });
    } else {
      const item = fallbackStore.find((i) => i.id === id);
      if (!item) {
        return res.status(404).json({ error: 'Item report not found.' });
      }
      const claims = fallbackClaims
        .filter((c) => c.itemId === id)
        .sort((a, b) => Number(b.submittedAt || 0) - Number(a.submittedAt || 0));

      return res.json({
        claims,
        privateFinderNotes: item.privateFinderNotes,
        contactInfo: item.contactInfo
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error fetching item claims:', message);
    return res.status(500).json({ error: 'Failed to fetch item claims', details: message });
  }
});

/**
 * PATCH /api/items/:id/claims/:claimId/review
 * Poster-only: review a claim (Under Review, Approved, Rejected).
 * Prevents multiple conflicting claims from being approved for the same item.
 */
app.patch('/api/items/:id/claims/:claimId/review', async (req: Request, res: Response) => {
  try {
    const { id, claimId } = req.params;
    const posterSession = verifyPosterToken(extractBearerToken(req), id);
    if (!posterSession) {
      return res.status(401).json({
        error: 'Only the report poster can approve or reject claims for this item.'
      });
    }

    const { decision, reviewNotes } = req.body || {};
    if (!decision || !['Under Review', 'Approved', 'Rejected'].includes(decision)) {
      return res.status(400).json({
        error: 'Invalid decision. Must be Under Review, Approved, or Rejected.'
      });
    }

    const now = Date.now();
    const notesStr = reviewNotes !== undefined ? String(reviewNotes).trim() : undefined;

    if (getIsConnected()) {
      const claim = await Claim.findOne({ id: claimId, itemId: id });
      if (!claim) {
        return res.status(404).json({ error: 'Claim record not found for this item.' });
      }
      if (claim.handoverConfirmedAt) {
        return res.status(409).json({
          error: 'This claim has already completed handover and return confirmation.'
        });
      }

      const item = await Item.findOne({ id });
      if (!item) {
        return res.status(404).json({ error: 'Associated item listing not found.' });
      }

      if (decision === 'Approved') {
        if (item.status !== 'Active') {
          return res.status(409).json({
            error: `Cannot approve claim: item is already marked as '${item.status}'.`
          });
        }

        const existingApproved = await Claim.findOne({
          itemId: id,
          status: 'Approved',
          id: { $ne: claim.id }
        }).lean();

        if (existingApproved) {
          return res.status(409).json({
            error: `Conflict prevented: Claim ${existingApproved.claimCode} is already approved for this item.`
          });
        }

        claim.status = 'Approved';
        claim.reviewedAt = now;
        claim.approvedAt = now;
        claim.reviewedBy = item.contactName;
        if (notesStr !== undefined) claim.reviewNotes = notesStr;

        try {
          await claim.save();
        } catch (saveErr: unknown) {
          const msg = saveErr instanceof Error ? saveErr.message : String(saveErr);
          if (msg.includes('E11000')) {
            return res.status(409).json({
              error: 'Conflict prevented: another claim was just approved for this item.'
            });
          }
          throw saveErr;
        }

        // Automatically reject all other open claims for this same item
        await Claim.updateMany(
          {
            itemId: id,
            id: { $ne: claim.id },
            status: { $in: ['Pending', 'Under Review'] }
          },
          {
            $set: {
              status: 'Rejected',
              reviewedAt: now,
              reviewedBy: item.contactName,
              reviewNotes:
                'Automatically closed: another ownership claim was approved by the finder.'
            }
          }
        );

        item.status = 'Claimed';
        await item.save();

        return res.json({
          claim: claim.toJSON(),
          itemStatus: item.status
        });
      } else {
        if (claim.status === 'Approved' && decision === 'Rejected') {
          item.status = 'Active';
          await item.save();
        }

        claim.status = decision as ClaimStatus;
        claim.reviewedAt = now;
        claim.reviewedBy = item.contactName;
        if (notesStr !== undefined) claim.reviewNotes = notesStr;
        await claim.save();

        return res.json({
          claim: claim.toJSON(),
          itemStatus: item.status
        });
      }
    } else {
      const claimIndex = fallbackClaims.findIndex((c) => c.id === claimId && c.itemId === id);
      if (claimIndex === -1) {
        return res.status(404).json({ error: 'Claim record not found for this item.' });
      }

      const claim = fallbackClaims[claimIndex];
      if (claim.handoverConfirmedAt) {
        return res.status(409).json({
          error: 'This claim has already completed handover and return confirmation.'
        });
      }

      const itemIndex = fallbackStore.findIndex((i) => i.id === id);
      if (itemIndex === -1) {
        return res.status(404).json({ error: 'Associated item listing not found.' });
      }

      const item = fallbackStore[itemIndex];
      const posterName = String(item.contactName);

      if (decision === 'Approved') {
        if (item.status !== 'Active') {
          return res.status(409).json({
            error: `Cannot approve claim: item is already marked as '${String(item.status)}'.`
          });
        }

        const existingApproved = fallbackClaims.find(
          (c) => c.itemId === id && c.status === 'Approved' && c.id !== claim.id
        );
        if (existingApproved) {
          return res.status(409).json({
            error: `Conflict prevented: Claim ${String(existingApproved.claimCode)} is already approved for this item.`
          });
        }

        fallbackClaims[claimIndex] = {
          ...claim,
          status: 'Approved',
          reviewedAt: now,
          approvedAt: now,
          reviewedBy: posterName,
          ...(notesStr !== undefined ? { reviewNotes: notesStr } : {})
        };

        fallbackClaims = fallbackClaims.map((c) => {
          if (
            c.itemId === id &&
            c.id !== claim.id &&
            (c.status === 'Pending' || c.status === 'Under Review')
          ) {
            return {
              ...c,
              status: 'Rejected',
              reviewedAt: now,
              reviewedBy: posterName,
              reviewNotes:
                'Automatically closed: another ownership claim was approved by the finder.'
            };
          }
          return c;
        });

        fallbackStore[itemIndex] = { ...item, status: 'Claimed' };

        return res.json({
          claim: fallbackClaims[claimIndex],
          itemStatus: 'Claimed'
        });
      } else {
        if (claim.status === 'Approved' && decision === 'Rejected') {
          fallbackStore[itemIndex] = { ...item, status: 'Active' };
        }

        fallbackClaims[claimIndex] = {
          ...claim,
          status: decision,
          reviewedAt: now,
          reviewedBy: posterName,
          ...(notesStr !== undefined ? { reviewNotes: notesStr } : {})
        };

        return res.json({
          claim: fallbackClaims[claimIndex],
          itemStatus: fallbackStore[itemIndex].status
        });
      }
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error reviewing claim:', message);
    return res.status(500).json({ error: 'Failed to review claim', details: message });
  }
});

/**
 * POST /api/items/:id/claims/:claimId/confirm-return
 * Poster-only: confirm physical handover of an Approved claim,
 * mark item status as Returned, and create a permanent ReturnHistory record.
 */
app.post('/api/items/:id/claims/:claimId/confirm-return', async (req: Request, res: Response) => {
  try {
    const { id, claimId } = req.params;
    const posterSession = verifyPosterToken(extractBearerToken(req), id);
    if (!posterSession) {
      return res.status(401).json({
        error: 'Only the report poster can confirm item handover and return.'
      });
    }

    const { handoverNotes } = req.body || {};
    const now = Date.now();
    const returnId = `vtu-return-${now}-${Math.random().toString(36).substring(2, 7)}`;

    if (getIsConnected()) {
      const claim = await Claim.findOne({ id: claimId, itemId: id });
      if (!claim) {
        return res.status(404).json({ error: 'Claim record not found for this item.' });
      }
      if (claim.status !== 'Approved') {
        return res.status(400).json({
          error: 'Only an Approved claim can be confirmed for handover and return.'
        });
      }
      if (claim.handoverConfirmedAt) {
        return res.status(409).json({
          error: 'Handover has already been confirmed for this claim.'
        });
      }

      const item = await Item.findOne({ id });
      if (!item) {
        return res.status(404).json({ error: 'Associated item listing not found.' });
      }
      if (item.status === 'Returned') {
        return res.status(409).json({
          error: 'This item has already been marked as Returned.'
        });
      }

      const verifierName = item.contactName;
      claim.handoverConfirmedAt = now;
      claim.handoverVerifiedBy = verifierName;
      if (handoverNotes) claim.handoverNotes = String(handoverNotes).trim();
      await claim.save();

      item.status = 'Returned';
      await item.save();

      const returnEntry = await ReturnHistory.create({
        id: returnId,
        itemId: item.id,
        claimId: claim.id,
        itemName: item.name,
        originalReportDetails: {
          kind: item.kind,
          description: item.description,
          location: item.location,
          dateReported: item.dateLost,
          finderName: item.contactName,
          finderContact: item.contactInfo,
          imageUrl: item.imageUrl,
          illustrationType: item.illustrationType
        },
        claimantName: claim.claimantName,
        claimantReference: claim.claimantReference,
        approvalDate: claim.approvedAt || claim.reviewedAt || now,
        returnConfirmationDate: now,
        verifiedBy: verifierName,
        handoverNotes: handoverNotes ? String(handoverNotes).trim() : undefined
      });

      return res.status(201).json({
        claim: claim.toJSON(),
        itemStatus: item.status,
        returnRecord: formatPublicReturnRecord(returnEntry.toJSON() as Record<string, unknown>)
      });
    } else {
      const claimIndex = fallbackClaims.findIndex((c) => c.id === claimId && c.itemId === id);
      if (claimIndex === -1) {
        return res.status(404).json({ error: 'Claim record not found for this item.' });
      }
      const claim = fallbackClaims[claimIndex];
      if (claim.status !== 'Approved') {
        return res.status(400).json({
          error: 'Only an Approved claim can be confirmed for handover and return.'
        });
      }
      if (claim.handoverConfirmedAt) {
        return res.status(409).json({
          error: 'Handover has already been confirmed for this claim.'
        });
      }

      const itemIndex = fallbackStore.findIndex((i) => i.id === id);
      if (itemIndex === -1) {
        return res.status(404).json({ error: 'Associated item listing not found.' });
      }
      const item = fallbackStore[itemIndex];
      if (item.status === 'Returned') {
        return res.status(409).json({
          error: 'This item has already been marked as Returned.'
        });
      }

      const verifierName = String(item.contactName);
      fallbackClaims[claimIndex] = {
        ...claim,
        handoverConfirmedAt: now,
        handoverVerifiedBy: verifierName,
        ...(handoverNotes ? { handoverNotes: String(handoverNotes).trim() } : {})
      };
      fallbackStore[itemIndex] = { ...item, status: 'Returned' };

      const returnEntry: Record<string, unknown> = {
        id: returnId,
        itemId: item.id,
        claimId: claim.id,
        itemName: item.name,
        originalReportDetails: {
          kind: item.kind,
          description: item.description,
          location: item.location,
          dateReported: item.dateLost,
          finderName: item.contactName,
          finderContact: item.contactInfo,
          imageUrl: item.imageUrl,
          illustrationType: item.illustrationType
        },
        claimantName: claim.claimantName,
        claimantReference: claim.claimantReference,
        approvalDate: Number(claim.approvedAt || claim.reviewedAt || now),
        returnConfirmationDate: now,
        verifiedBy: verifierName,
        ...(handoverNotes ? { handoverNotes: String(handoverNotes).trim() } : {})
      };
      fallbackReturns.unshift(returnEntry);

      return res.status(201).json({
        claim: fallbackClaims[claimIndex],
        itemStatus: 'Returned',
        returnRecord: formatPublicReturnRecord(returnEntry)
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error confirming handover return:', message);
    return res.status(500).json({ error: 'Failed to confirm return', details: message });
  }
});

// ============================================================================
// CLAIM SUBMISSION & CLAIMANT LOOKUP ROUTES
// ============================================================================

/**
 * POST /api/claims
 * Submit a claim for an Active found-item listing.
 */
app.post('/api/claims', async (req: Request, res: Response) => {
  try {
    const {
      itemId,
      claimantName,
      claimantReference,
      claimantContact,
      ownershipExplanation,
      privateDetails
    } = req.body || {};

    if (
      !itemId ||
      !claimantName ||
      !String(claimantName).trim() ||
      !claimantReference ||
      !String(claimantReference).trim() ||
      !ownershipExplanation ||
      !String(ownershipExplanation).trim() ||
      !privateDetails ||
      !String(privateDetails).trim()
    ) {
      return res.status(400).json({
        error:
          'All ownership verification fields are required: claimant name, student/faculty ID or account reference, ownership explanation, and private ownership details.'
      });
    }

    const normalizedRef = String(claimantReference).trim();
    const now = Date.now();
    const claimId = `vtu-claim-${now}-${Math.random().toString(36).substring(2, 7)}`;
    const claimCode = generateClaimCode();

    if (getIsConnected()) {
      const item = await Item.findOne({ id: itemId }).lean();
      if (!item) {
        return res.status(404).json({ error: 'Found item listing not found.' });
      }
      if (item.kind !== 'found_report') {
        return res.status(400).json({ error: 'Only found-item listings can be claimed.' });
      }
      if (item.status !== 'Active') {
        return res.status(409).json({
          error: `This item cannot be claimed because its status is currently '${item.status}'.`
        });
      }

      const existingApproved = await Claim.findOne({ itemId, status: 'Approved' }).lean();
      if (existingApproved) {
        return res.status(409).json({
          error: 'Another claim has already been approved for this item.'
        });
      }

      const duplicateClaim = await Claim.findOne({
        itemId,
        claimantReference: {
          $regex: new RegExp(`^${normalizedRef.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
        },
        status: { $in: ['Pending', 'Under Review', 'Approved'] }
      }).lean();

      if (duplicateClaim) {
        return res.status(409).json({
          error: `An active claim (${duplicateClaim.claimCode}) already exists for this reference ID.`
        });
      }

      const created = await Claim.create({
        id: claimId,
        claimCode,
        itemId: item.id,
        itemName: item.name,
        claimantName: String(claimantName).trim(),
        claimantReference: normalizedRef,
        claimantContact: claimantContact ? String(claimantContact).trim() : undefined,
        ownershipExplanation: String(ownershipExplanation).trim(),
        privateDetails: String(privateDetails).trim(),
        status: 'Pending',
        submittedAt: now
      });

      return res.status(201).json({
        id: created.id,
        claimCode: created.claimCode,
        itemId: created.itemId,
        itemName: created.itemName,
        status: created.status,
        submittedAt: created.submittedAt
      });
    } else {
      const item = fallbackStore.find((i) => i.id === itemId);
      if (!item) {
        return res.status(404).json({ error: 'Found item listing not found.' });
      }
      if (item.kind !== 'found_report') {
        return res.status(400).json({ error: 'Only found-item listings can be claimed.' });
      }
      if (item.status !== 'Active') {
        return res.status(409).json({
          error: `This item cannot be claimed because its status is currently '${String(item.status)}'.`
        });
      }

      const existingApproved = fallbackClaims.find(
        (c) => c.itemId === itemId && c.status === 'Approved'
      );
      if (existingApproved) {
        return res.status(409).json({
          error: 'Another claim has already been approved for this item.'
        });
      }

      const duplicateClaim = fallbackClaims.find(
        (c) =>
          c.itemId === itemId &&
          String(c.claimantReference || '').toLowerCase() === normalizedRef.toLowerCase() &&
          ['Pending', 'Under Review', 'Approved'].includes(String(c.status))
      );
      if (duplicateClaim) {
        return res.status(409).json({
          error: `An active claim (${String(duplicateClaim.claimCode)}) already exists for this reference ID.`
        });
      }

      const newClaim: Record<string, unknown> = {
        id: claimId,
        claimCode,
        itemId: String(item.id),
        itemName: String(item.name),
        claimantName: String(claimantName).trim(),
        claimantReference: normalizedRef,
        claimantContact: claimantContact ? String(claimantContact).trim() : undefined,
        ownershipExplanation: String(ownershipExplanation).trim(),
        privateDetails: String(privateDetails).trim(),
        status: 'Pending',
        submittedAt: now
      };
      fallbackClaims.unshift(newClaim);

      return res.status(201).json({
        id: claimId,
        claimCode,
        itemId: String(item.id),
        itemName: String(item.name),
        status: 'Pending',
        submittedAt: now
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error submitting claim:', message);
    return res.status(500).json({ error: 'Failed to submit claim', details: message });
  }
});

/**
 * GET /api/claims/lookup?claimCode=...&claimantReference=...(&itemId=...)
 * Allows ONLY the relevant claimant (holding both their claimCode and reference ID)
 * to check their claim status. ONLY reveals the finder's contact details once the
 * report poster has Approved their claim!
 */
app.get('/api/claims/lookup', async (req: Request, res: Response) => {
  try {
    const claimCode = String(req.query.claimCode || '').trim().toUpperCase();
    const claimantReference = String(req.query.claimantReference || '').trim();
    const itemIdFilter = req.query.itemId ? String(req.query.itemId).trim() : null;

    if (!claimCode || !claimantReference) {
      return res.status(400).json({
        error: 'Both Claim Code and Student/Faculty Reference ID are required.'
      });
    }

    if (getIsConnected()) {
      const claim = await Claim.findOne({ claimCode }).lean();
      if (
        !claim ||
        claim.claimantReference.trim().toLowerCase() !== claimantReference.toLowerCase() ||
        (itemIdFilter && claim.itemId !== itemIdFilter)
      ) {
        return res.status(404).json({
          error: 'No matching claim found for that Claim Code and Reference ID.'
        });
      }

      const item = await Item.findOne({ id: claim.itemId }).lean();
      const isApproved = claim.status === 'Approved';

      return res.json({
        id: claim.id,
        claimCode: claim.claimCode,
        itemId: claim.itemId,
        itemName: claim.itemName,
        itemLocation: item?.location,
        itemStatus: item?.status,
        claimantName: claim.claimantName,
        claimantReference: claim.claimantReference,
        status: claim.status,
        reviewNotes: claim.reviewNotes,
        submittedAt: claim.submittedAt,
        reviewedAt: claim.reviewedAt,
        approvedAt: claim.approvedAt,
        handoverConfirmedAt: claim.handoverConfirmedAt,
        handoverVerifiedBy: claim.handoverVerifiedBy,
        ...(isApproved && item
          ? {
              finderContact: {
                contactName: item.contactName,
                contactInfo: item.contactInfo,
                location: item.location
              }
            }
          : {})
      });
    } else {
      const claim = fallbackClaims.find(
        (c) =>
          String(c.claimCode || '').toUpperCase() === claimCode &&
          String(c.claimantReference || '').trim().toLowerCase() ===
            claimantReference.toLowerCase() &&
          (!itemIdFilter || c.itemId === itemIdFilter)
      );
      if (!claim) {
        return res.status(404).json({
          error: 'No matching claim found for that Claim Code and Reference ID.'
        });
      }

      const item = fallbackStore.find((i) => i.id === claim.itemId);
      const isApproved = claim.status === 'Approved';

      return res.json({
        id: claim.id,
        claimCode: claim.claimCode,
        itemId: claim.itemId,
        itemName: claim.itemName,
        itemLocation: item?.location,
        itemStatus: item?.status,
        claimantName: claim.claimantName,
        claimantReference: claim.claimantReference,
        status: claim.status,
        reviewNotes: claim.reviewNotes,
        submittedAt: claim.submittedAt,
        reviewedAt: claim.reviewedAt,
        approvedAt: claim.approvedAt,
        handoverConfirmedAt: claim.handoverConfirmedAt,
        handoverVerifiedBy: claim.handoverVerifiedBy,
        ...(isApproved && item
          ? {
              finderContact: {
                contactName: item.contactName,
                contactInfo: item.contactInfo,
                location: item.location
              }
            }
          : {})
      });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error looking up claim:', message);
    return res.status(500).json({ error: 'Failed to look up claim status', details: message });
  }
});

// ============================================================================
// RETURN HISTORY ROUTES
// ============================================================================

/**
 * GET /api/returns
 * Fetch sanitized return history for the "Successfully Returned Items" section.
 * Never exposes sensitive ownership answers, raw claimant IDs, or personal contacts.
 */
app.get('/api/returns', async (_req: Request, res: Response) => {
  try {
    if (getIsConnected()) {
      const records = await ReturnHistory.find().sort({ returnConfirmationDate: -1 }).lean();
      return res.json(
        records.map((r) => formatPublicReturnRecord(r as unknown as Record<string, unknown>))
      );
    } else {
      const sorted = [...fallbackReturns].sort(
        (a, b) => Number(b.returnConfirmationDate || 0) - Number(a.returnConfirmationDate || 0)
      );
      return res.json(sorted.map((r) => formatPublicReturnRecord(r)));
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error fetching return history:', message);
    return res.status(500).json({ error: 'Failed to fetch return history', details: message });
  }
});

/**
 * POST /api/seed
 * Seed or reset sample campus items in MongoDB / memory store.
 */
app.post('/api/seed', async (_req: Request, res: Response) => {
  try {
    if (getIsConnected()) {
      for (const sample of SAMPLE_ITEMS) {
        await Item.findOneAndUpdate({ id: sample.id }, sample, { upsert: true, new: true });
      }
      const all = await Item.find()
        .select('-privateFinderNotes -posterPasscodeHash')
        .sort({ createdAt: -1 })
        .lean();
      return res.json({
        success: true,
        count: all.length,
        items: all.map((it) => sanitizePublicItem(it as unknown as Record<string, unknown>))
      });
    } else {
      fallbackStore = [];
      fallbackClaims = [];
      fallbackReturns = [];
      return res.json({ success: true, count: 0, items: [] });
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error seeding items:', message);
    return res.status(500).json({ error: 'Failed to seed sample items', details: message });
  }
});

// Serve frontend static files if built (Production deployment)
const distPath = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (req: Request, res: Response, next) => {
    if (req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// Start Server and Connect DB
connectDB().finally(() => {
  app.listen(PORT, () => {
    console.log(`[Express] Backend server running on http://localhost:${PORT}`);
    console.log(`[Express] Endpoints active:`);
    console.log(`  - POST   /api/items, GET /api/items, GET /api/items/:id`);
    console.log(`  - PATCH  /api/items/:id/status, DELETE /api/items/:id`);
    console.log(`  - POST   /api/items/:id/poster-unlock, GET /api/items/:id/claims`);
    console.log(`  - PATCH  /api/items/:id/claims/:claimId/review`);
    console.log(`  - POST   /api/items/:id/claims/:claimId/confirm-return`);
    console.log(`  - POST   /api/claims, GET /api/claims/lookup, GET /api/returns`);
  });
});

export default app;
