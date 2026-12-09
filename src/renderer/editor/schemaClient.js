'use strict';

// メインプロセス側 src/main/logic/schema.js の共通スキーマ定義を、エディターのレンダラーから
// 使うための薄いクライアント。virtualフィールド（報酬MP・受け取り方法）のget/set関数は
// IPC（構造化複製）を越えられないため、ここで同じ規則をJavaScriptとして再実装する
// （メインプロセス側の定義が「真実」であり、ここは表示・編集の都合に合わせた写しにすぎない。
//   実際の反映・検証は常にメインプロセス側のvalidate.js / store.jsを経由する）。

export const ID_PREFIX_BY_COLLECTION = { activities: 'act', quests: 'qst', achievements: 'ach', shopItems: 'shp' };

let cachedSchema = null;

export async function loadSchema() {
  if (!cachedSchema) cachedSchema = await window.api.master.getSchema();
  return cachedSchema;
}

export function getCollectionSchema(schemaBundle, name) {
  return schemaBundle.collections[name];
}

function getVirtualValue(row, key) {
  if (key === 'rewardMp') {
    const items = (row.reward && row.reward.items) || [];
    const mp = items.find((i) => i.type === 'mp');
    return mp ? mp.amount : 0;
  }
  if (key === 'receiveMode') {
    return (row.reward && row.reward.receiveMode) || 'manual';
  }
  return undefined;
}

function setVirtualValue(row, key, value) {
  if (key === 'rewardMp') {
    const amount = Number(value) || 0;
    const enabled = amount > 0;
    row.reward = {
      enabled,
      receiveMode: (row.reward && row.reward.receiveMode) || 'manual',
      items: enabled ? [{ type: 'mp', amount }] : [],
    };
    return;
  }
  if (key === 'receiveMode') {
    const receiveMode = value === 'auto' ? 'auto' : 'manual';
    const items = (row.reward && row.reward.items) || [];
    row.reward = { enabled: (row.reward && row.reward.enabled) || false, receiveMode, items };
  }
}

export function getFieldValue(schema, row, key) {
  const field = schema.fields.find((f) => f.key === key);
  if (!field) return undefined;
  const value = field.virtual ? getVirtualValue(row, key) : row[key];
  return field.invert && typeof value === 'boolean' ? !value : value;
}

export function setFieldValue(schema, row, key, value) {
  const field = schema.fields.find((f) => f.key === key);
  if (!field) return;
  const stored = field.invert && typeof value === 'boolean' ? !value : value;
  if (field.virtual) {
    setVirtualValue(row, key, stored);
    return;
  }
  row[key] = stored;
}

// ref型フィールドの選択肢（名前付き）。draftは { activities, quests, achievements, shopItems } 形式。
export function getRefOptions(draft, collectionName) {
  const rows = (draft && draft[collectionName]) || [];
  return rows.map((row) => ({
    id: row.id,
    label: `${row.icon ? row.icon + ' ' : ''}${row.name}${row.archived ? '（無効）' : ''}`,
  }));
}

export function createBlankRow(schema) {
  const row = {};
  for (const field of schema.fields) {
    if (field.virtual || field.key === 'id') continue;
    row[field.key] = field.default !== undefined ? field.default : null;
  }
  return row;
}

export function createId(prefix) {
  return `${prefix}_${crypto.randomUUID()}`;
}
