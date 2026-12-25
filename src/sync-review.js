'use strict';

const CRITICAL_COLLECTIONS = new Set([
  'sales', 'settlements', 'returns', 'exchanges', 'defectiveStock',
  'purchases', 'purchaseReturns', 'inventoryMovements', 'inventoryLots',
  'stockUnits', 'barcodeBank', 'stocktakes', 'cashClosings', 'expenses', 'voids',
  'audit', 'barcodeAssignments', 'barcodeRecycling', 'barcodeRecycleQueue'
]);

function validateEnvelopeDetailed(entry) {
  const errors = [];
  if (!entry || typeof entry !== 'object') return { valid: false, errors: ['envelope-not-object'] };
  if (entry.format !== 'arzanpoosh-local-journal-entry-v1') errors.push('unsupported-entry-format');
  if (typeof entry.operationId !== 'string' || !entry.operationId) errors.push('missing-operation-id');
  if (typeof entry.deviceId !== 'string' || !entry.deviceId) errors.push('missing-device-id');
  if (!Number.isSafeInteger(entry.sequence) || entry.sequence <= 0) errors.push('invalid-sequence');
  const delta = entry.delta;
  if (!delta || typeof delta !== 'object') errors.push('missing-delta');
  else {
    if (delta.format !== 'arzanpoosh-local-delta-v2') errors.push('unsupported-delta-format');
    if (!delta.collections || typeof delta.collections !== 'object' || Array.isArray(delta.collections)) errors.push('invalid-collections');
    if (!delta.rootChanges || typeof delta.rootChanges !== 'object' || Array.isArray(delta.rootChanges)) errors.push('invalid-root-changes');
    if (!delta.rootBefore || typeof delta.rootBefore !== 'object' || Array.isArray(delta.rootBefore)) errors.push('invalid-root-before');
    if (!Array.isArray(delta.rootBeforeMissing)) errors.push('invalid-root-before-missing');
    if (!Array.isArray(delta.deletedRootKeys)) errors.push('invalid-deleted-root-keys');
    if (delta.collections && typeof delta.collections === 'object' && !Array.isArray(delta.collections)) {
      for (const [name, change] of Object.entries(delta.collections)) {
        if (!change || typeof change !== 'object') { errors.push('invalid-collection-change:' + name); continue; }
        if (change.mode === 'replace') {
          if (!Array.isArray(change.beforeItems) || !Array.isArray(change.items)) errors.push('invalid-replace-change:' + name);
        } else if (change.mode === 'by-id') {
          if (!Array.isArray(change.before) || !Array.isArray(change.upsert) || !Array.isArray(change.deleteIds)) errors.push('invalid-by-id-change:' + name);
        } else errors.push('unknown-collection-mode:' + name);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}
function validateEnvelope(entry) { return validateEnvelopeDetailed(entry).valid; }

function summarizeEntry(entry) {
  const delta = entry.delta || {};
  const collectionNames = Object.keys(delta.collections || {});
  const critical = collectionNames.filter(name => CRITICAL_COLLECTIONS.has(name));
  const unknownOrDescriptive = collectionNames.filter(name => !CRITICAL_COLLECTIONS.has(name));
  const rootKeys = [
    ...Object.keys(delta.rootChanges || {}),
    ...(Array.isArray(delta.deletedRootKeys) ? delta.deletedRootKeys : [])
  ];
  return {
    operationId: entry.operationId,
    deviceId: entry.deviceId,
    sequence: entry.sequence,
    criticalCollections: critical,
    otherCollections: unknownOrDescriptive,
    rootKeys,
    requiresManualReview: true,
    reason: critical.length || rootKeys.length
      ? 'financial-or-stock-data'
      : 'entity-changes-require-schema-aware-review'
  };
}

function analyzeBatch(entries, localDeviceId = '') {
  const byOperation = new Map();
  const invalid = [];
  const invalidDetails = [];
  const duplicateOperationIds = [];
  const sequenceOwners = new Map();
  const sequenceCollisions = [];
  const byDevice = new Map();

  for (const entry of Array.isArray(entries) ? entries : []) {
    const validation = validateEnvelopeDetailed(entry);
    if (!validation.valid) {
      const operationId = entry && entry.operationId ? String(entry.operationId) : '(unknown)';
      invalid.push(operationId);
      invalidDetails.push({ operationId, reasons: validation.errors });
      continue;
    }
    if (localDeviceId && entry.deviceId === localDeviceId) continue;
    if (byOperation.has(entry.operationId)) {
      duplicateOperationIds.push(entry.operationId);
      continue;
    }
    byOperation.set(entry.operationId, entry);
    const sequenceKey = entry.deviceId + ':' + entry.sequence;
    const owner = sequenceOwners.get(sequenceKey);
    if (owner && owner !== entry.operationId) sequenceCollisions.push({
      deviceId: entry.deviceId, sequence: entry.sequence, operationIds: [owner, entry.operationId]
    });
    else sequenceOwners.set(sequenceKey, entry.operationId);
    if (!byDevice.has(entry.deviceId)) byDevice.set(entry.deviceId, []);
    byDevice.get(entry.deviceId).push(entry.sequence);
  }

  const sequenceGaps = [];
  for (const [deviceId, values] of byDevice) {
    const sorted = Array.from(new Set(values)).sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] > sorted[i - 1] + 1) {
        sequenceGaps.push({
          deviceId, from: sorted[i - 1] + 1, to: sorted[i] - 1,
          count: sorted[i] - sorted[i - 1] - 1
        });
      }
    }
  }

  const summaries = Array.from(byOperation.values()).map(summarizeEntry);
  return {
    received: summaries.length,
    invalidCount: invalid.length,
    invalid,
    invalidDetails,
    duplicateOperationIds,
    sequenceCollisions,
    sequenceGaps,
    criticalCount: summaries.filter(x => x.criticalCollections.length > 0 || x.rootKeys.length > 0).length,
    reviewRequiredCount: summaries.length,
    entries: summaries,
    appliedCount: 0,
    automaticMergeAllowed: false
  };
}

const syncReviewApi = { validateEnvelope, validateEnvelopeDetailed, summarizeEntry, analyzeBatch, CRITICAL_COLLECTIONS: Array.from(CRITICAL_COLLECTIONS) };
if (typeof module === 'object' && module.exports) module.exports = syncReviewApi;
if (typeof globalThis !== 'undefined') globalThis.ArzanPooshSyncReview = syncReviewApi;
