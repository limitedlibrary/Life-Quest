'use strict';

// マスタードラフトに対する一括操作（複製・一括編集・多段階実績の自動生成）。
// Electronに依存しない純粋関数群。常に「新しい配列を返す」（引数の配列は変更しない）ため、
// エディター側は「プレビュー（変更内容の確認）→ユーザーが適用を確定」の順で安全に使える。

const { createId } = require('./id');
const { getCollectionSchema, setFieldValue, getFieldValue } = require('./schema');

const ID_PREFIX_BY_COLLECTION = { activities: 'act', quests: 'qst', achievements: 'ach', shopItems: 'shp' };

// 選択した行を複製する。複製後の行は新しいIDを持ち、名前に「のコピー」を付け、
// 作成日時・ルール変更日時など「その行自身の履歴」に関する項目はリセットする
// （複製は新しいマスターデータであり、複製元の履歴とは無関係なため）。
function duplicateRows(collectionName, rows, selectedIds) {
  const idSet = new Set(selectedIds);
  const added = [];
  const nextRows = [...rows];
  for (const row of rows) {
    if (!idSet.has(row.id)) continue;
    const copy = JSON.parse(JSON.stringify(row));
    copy.id = createId(ID_PREFIX_BY_COLLECTION[collectionName] || 'row');
    copy.name = `${row.name}のコピー`;
    delete copy.createdAt;
    delete copy.updatedAt;
    if ('ruleUpdatedAt' in copy) copy.ruleUpdatedAt = null;
    nextRows.push(copy);
    added.push({ id: copy.id, name: copy.name });
  }
  return { rows: nextRows, added };
}

// 選択した行の1つのフィールドを同じ値に一括設定する。
// 変更前と同じ値になる行はpreviewに含めない（実際に変化する行だけを見せる）。
function bulkSetField(collectionName, rows, selectedIds, fieldKey, value) {
  const schema = getCollectionSchema(collectionName);
  const idSet = new Set(selectedIds);
  const preview = [];
  const nextRows = rows.map((row) => {
    if (!idSet.has(row.id)) return row;
    const before = getFieldValue(schema, row, fieldKey);
    if (JSON.stringify(before) === JSON.stringify(value)) return row;
    const next = JSON.parse(JSON.stringify(row));
    setFieldValue(schema, next, fieldKey, value);
    preview.push({ id: row.id, name: row.name, field: fieldKey, from: before, to: getFieldValue(schema, next, fieldKey) });
    return next;
  });
  return { rows: nextRows, preview };
}

// 報酬MPの一括設定（quests / achievements で使う、virtualフィールド rewardMp 経由）。
function bulkSetRewardMp(collectionName, rows, selectedIds, mp) {
  return bulkSetField(collectionName, rows, selectedIds, 'rewardMp', Number(mp) || 0);
}

// カテゴリーの一括設定（activities / achievements / shopItems で使う）。
function bulkSetCategory(collectionName, rows, selectedIds, category) {
  return bulkSetField(collectionName, rows, selectedIds, 'category', category || '');
}

// 達成回数の一括設定（quests の targetCount）。
function bulkSetTargetCount(rows, selectedIds, targetCount) {
  const count = Number(targetCount) > 0 ? Number(targetCount) : 1;
  return bulkSetField('quests', rows, selectedIds, 'targetCount', count);
}

// 同じ活動を対象にした多段階の実績を一括生成する
// （例：「モデル作成数」が1/5/10/50/100に達するたびに別々の実績レコードを作る）。
// thresholds: [{ requiredCount, nameSuffix?, rewardMp? }, ...] または数値の配列。
function generateStagedAchievements({ baseName, description = '', icon = '🏆', category = '', activityId, hideUntilUnlocked = true, receiveMode = 'manual', thresholds = [] }) {
  const added = thresholds.map((stage) => {
    const requiredCount = typeof stage === 'object' ? Number(stage.requiredCount) : Number(stage);
    const nameSuffix = (typeof stage === 'object' && stage.nameSuffix) || `${requiredCount}回達成`;
    const rewardMp = (typeof stage === 'object' && Number(stage.rewardMp) > 0) ? Number(stage.rewardMp) : 0;
    return {
      id: createId('ach'),
      name: `${baseName}：${nameSuffix}`,
      description,
      icon,
      category,
      activityId,
      requiredCount: requiredCount > 0 ? requiredCount : 1,
      hideUntilUnlocked,
      reward: {
        enabled: rewardMp > 0,
        receiveMode,
        items: rewardMp > 0 ? [{ type: 'mp', amount: rewardMp }] : [],
      },
      archived: false,
      ruleUpdatedAt: null,
    };
  });
  return { added };
}

module.exports = {
  duplicateRows,
  bulkSetField,
  bulkSetRewardMp,
  bulkSetCategory,
  bulkSetTargetCount,
  generateStagedAchievements,
};
