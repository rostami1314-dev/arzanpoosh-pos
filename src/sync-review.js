'use strict';

const CRITICAL_COLLECTIONS = new Set([
  'sales', 'settlements', 'returns', 'exchanges', 'defectiveStock',
  'purchases', 'purchaseReturns', 'inventoryMovements', 'inventoryLots',
  'stockUnits', 'barcodeBank', 'stocktakes', 'cashClosings', 'expenses', 'voids',
  'audit', 'barcodeAssignments', 'barcodeRecycling', 'barcodeRecycleQueue'
]);

function validateEnvelope(entry) {
  return !!entry &&
    entry.format === 'arzanpoosh-local-journal-entry-v1' &&
    typeof entry.operationId === 'string' && entry.operationId.length > 0 &&
    typeof entry.deviceId === 'string' && entry.deviceId.length > 0 &&
    Number.isSafeInteger(entry.sequence) && entry.sequence > 0 &&
    entry.delta && entry.delta.format === 'arzanpoosh-local-delta-v2' &&
    entry.delta.collections && typeof entry.delta.collections === 'object' && !Array.isArray(entry.delta.collections) &&
    entry.delta.rootChanges && typeof entry.delta.rootChanges === 'object' && !Array.isArray(entry.delta.rootChanges) &&
    entry.delta.rootBefore && typeof entry.delta.rootBefore === 'object' && !Array.isArray(entry.delta.rootBefore) &&
    Array.isArray(entry.delta.rootBeforeMissing) && Array.isArray(entry.delta.deletedRootKeys) &&
    Object.values(entry.delta.collections).every(change => change && typeof change === 'object' &&
      (change.mode === 'replace' ? Array.isArray(change.beforeItems) && Array.isArray(change.items) :
       change.mode === 'by-id' && Array.isArray(change.before) && Array.isArray(change.upsert) && Array.isArray(change.deleteIds)));
}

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
  const duplicateOperationIds = [];
  const sequenceOwners = new Map();
  const sequenceCollisions = [];
  const byDevice = new Map();

  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!validateEnvelope(entry)) {
      invalid.push(entry && entry.operationId ? String(entry.operationId) : '(unknown)');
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

const api = { validateEnvelope, summarizeEntry, analyzeBatch, CRITICAL_COLLECTIONS: Array.from(CRITICAL_COLLECTIONS) };
if (typeof module === 'object' && module.exports) module.exports = api;
if (typeof globalThis !== 'undefined') globalThis.ArzanPooshSyncReview = api;
