'use strict';

// マスタードラフト（エディターでの編集結果）と、現在のマスターデータを比較する純粋関数群。
// Electronに依存しない。エディターの「反映前の確認」表示と、CSV/JSONインポートの
// 「新規追加・更新・無効化の事前表示」の両方から使う。

const { listCollectionNames, getCollectionSchema, getFieldValue } = require('./schema');

function shallowFieldDiff(schema, oldRow, newRow) {
  const changes = [];
  for (const field of schema.fields) {
    if (field.key === 'id') continue;
    const oldValue = getFieldValue(schema, oldRow, field.key);
    const newValue = getFieldValue(schema, newRow, field.key);
    if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
      changes.push({ field: field.key, label: field.label, from: oldValue, to: newValue });
    }
  }
  return changes;
}

// liveRows: 現在のマスターデータ（配列）, draftRows: エディターでの編集結果（配列）
function diffCollection(collectionName, liveRows, draftRows) {
  const schema = getCollectionSchema(collectionName);
  const liveById = new Map(liveRows.map((r) => [r.id, r]));
  const draftById = new Map(draftRows.map((r) => [r.id, r]));

  const added = [];
  const updated = [];
  const removed = [];

  for (const [id, draftRow] of draftById) {
    const liveRow = liveById.get(id);
    if (!liveRow) {
      added.push({ id, name: draftRow.name, row: draftRow });
    } else {
      const changes = shallowFieldDiff(schema, liveRow, draftRow);
      if (changes.length > 0) {
        updated.push({ id, name: draftRow.name, changes });
      }
    }
  }
  for (const [id, liveRow] of liveById) {
    if (!draftById.has(id)) {
      removed.push({ id, name: liveRow.name });
    }
  }

  return { collection: collectionName, added, updated, removed };
}

function diffBudget(liveBudget, draftBudget) {
  if (!liveBudget || !draftBudget) return { collection: 'rewardBudget', changes: [] };
  const changes = [];
  for (const key of ['monthlyBudgetYen', 'mpToYenRate', 'carryOverUnused']) {
    if (liveBudget[key] !== draftBudget[key]) {
      changes.push({ field: key, from: liveBudget[key], to: draftBudget[key] });
    }
  }
  return { collection: 'rewardBudget', changes };
}

// live: { activities, quests, achievements, shopItems, rewardBudget }
// draft: 同じ形
function diffMasterDraft(live, draft) {
  const collections = listCollectionNames().map((name) => diffCollection(name, live[name] || [], draft[name] || []));
  const budget = diffBudget(live.rewardBudget, draft.rewardBudget);
  const totalAdded = collections.reduce((acc, c) => acc + c.added.length, 0);
  const totalUpdated = collections.reduce((acc, c) => acc + c.updated.length, 0);
  const totalRemoved = collections.reduce((acc, c) => acc + c.removed.length, 0);
  return {
    collections,
    budget,
    totalAdded,
    totalUpdated,
    totalRemoved,
    hasChanges: totalAdded > 0 || totalUpdated > 0 || totalRemoved > 0 || budget.changes.length > 0,
  };
}

module.exports = { diffCollection, diffBudget, diffMasterDraft };
