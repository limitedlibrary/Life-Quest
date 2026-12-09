'use strict';

// マスターデータ（活動・クエスト・実績・報酬交換所・報酬予算）の共通データ定義。
// エディターのテーブル表示・入力検証・CSV/JSON入出力のすべてが、この定義を参照する。
// Electronに依存しない、プレーンなJavaScriptのオブジェクト・関数のみで構成する
// （将来、別のゲームや別のUIからも再利用できるようにするため）。
//
// フィールド定義の主な項目：
//   key      : データ上のキー（virtual の場合は get/set 経由でネストした値を読み書きする）
//   label    : 画面・CSVヘッダーに表示する日本語名
//   type     : 'id' | 'string' | 'textarea' | 'number' | 'boolean' | 'select' | 'ref' | 'date'
//   required : 必須かどうか
//   default  : 新規行作成時の初期値
//   min/max  : number型の最小・最大値
//   options  : select型の選択可能な値 [{ value, label }]
//   ref      : ref型の参照先コレクション名
//   editable : false の場合、通常の編集操作では変更できない（id など）
//   virtual  : true の場合、get(row)/set(row,value) でネストした値（reward.items など）を
//              あたかも1つの列であるかのように読み書きする
//   invert   : boolean型で、画面上は「有効」として反転表示する（値はそのまま archived 等を保持）

function rewardMpField() {
  return {
    key: 'rewardMp',
    label: '報酬MP',
    type: 'number',
    min: 0,
    default: 0,
    virtual: true,
    get: (row) => {
      const items = (row.reward && row.reward.items) || [];
      const mp = items.find((i) => i.type === 'mp');
      return mp ? mp.amount : 0;
    },
    set: (row, value) => {
      const amount = Number(value) || 0;
      const enabled = amount > 0;
      row.reward = {
        enabled,
        receiveMode: (row.reward && row.reward.receiveMode) || 'manual',
        items: enabled ? [{ type: 'mp', amount }] : [],
      };
    },
  };
}

function receiveModeField() {
  return {
    key: 'receiveMode',
    label: '受け取り方法',
    type: 'select',
    default: 'manual',
    options: [
      { value: 'manual', label: '手動受け取り' },
      { value: 'auto', label: '自動受け取り' },
    ],
    virtual: true,
    get: (row) => (row.reward && row.reward.receiveMode) || 'manual',
    set: (row, value) => {
      const receiveMode = value === 'auto' ? 'auto' : 'manual';
      const items = (row.reward && row.reward.items) || [];
      row.reward = { enabled: (row.reward && row.reward.enabled) || false, receiveMode, items };
    },
  };
}

const COLLECTIONS = {
  activities: {
    label: '活動マスター',
    idPrefix: 'act',
    idField: 'id',
    fields: [
      { key: 'id', label: '活動ID', type: 'id', editable: false },
      { key: 'name', label: '活動名', type: 'string', required: true, default: '' },
      { key: 'description', label: '説明', type: 'textarea', default: '' },
      { key: 'category', label: 'カテゴリー', type: 'string', default: '' },
      { key: 'icon', label: 'アイコン', type: 'string', default: '⭐' },
      { key: 'unit', label: '単位', type: 'string', default: '回' },
      { key: 'incrementValue', label: '加算数', type: 'number', min: 1, required: true, default: 1 },
      { key: 'showInWidget', label: 'ウィジェットに表示', type: 'boolean', default: true },
      { key: 'archived', label: '有効', type: 'boolean', default: false, invert: true },
    ],
  },
  quests: {
    label: 'クエストマスター',
    idPrefix: 'qst',
    idField: 'id',
    fields: [
      { key: 'id', label: 'クエストID', type: 'id', editable: false },
      { key: 'name', label: 'クエスト名', type: 'string', required: true, default: '' },
      { key: 'description', label: '説明', type: 'textarea', default: '' },
      {
        key: 'type',
        label: 'クエスト種別',
        type: 'select',
        required: true,
        default: 'daily',
        options: [
          { value: 'daily', label: 'デイリー' },
          { value: 'weekly', label: 'ウィークリー' },
          { value: 'monthly', label: 'マンスリー' },
          { value: 'season', label: 'シーズン' },
          { value: 'main', label: 'メイン' },
        ],
      },
      { key: 'activityId', label: '対象活動', type: 'ref', ref: 'activities', required: true },
      { key: 'targetCount', label: '達成回数', type: 'number', min: 1, required: true, default: 1 },
      { key: 'startDate', label: '開始日', type: 'date', default: null },
      { key: 'endDate', label: '終了日', type: 'date', default: null },
      { key: 'icon', label: 'アイコン', type: 'string', default: '⚔️' },
      rewardMpField(),
      receiveModeField(),
      { key: 'archived', label: '有効', type: 'boolean', default: false, invert: true },
    ],
  },
  achievements: {
    label: '実績マスター',
    idPrefix: 'ach',
    idField: 'id',
    fields: [
      { key: 'id', label: '実績ID', type: 'id', editable: false },
      { key: 'name', label: '実績名', type: 'string', required: true, default: '' },
      { key: 'description', label: '説明', type: 'textarea', default: '' },
      { key: 'icon', label: 'アイコン', type: 'string', default: '🏆' },
      { key: 'category', label: 'カテゴリー', type: 'string', default: '' },
      { key: 'activityId', label: '対象活動', type: 'ref', ref: 'activities', required: true },
      { key: 'requiredCount', label: '解除条件（必要回数）', type: 'number', min: 1, required: true, default: 1 },
      { key: 'hideUntilUnlocked', label: '未解除時は隠す', type: 'boolean', default: true },
      rewardMpField(),
      receiveModeField(),
      { key: 'archived', label: '有効', type: 'boolean', default: false, invert: true },
    ],
  },
  shopItems: {
    label: '報酬交換所マスター',
    idPrefix: 'shp',
    idField: 'id',
    fields: [
      { key: 'id', label: '報酬ID', type: 'id', editable: false },
      { key: 'name', label: '報酬名', type: 'string', required: true, default: '' },
      { key: 'description', label: '説明', type: 'textarea', default: '' },
      { key: 'icon', label: 'アイコン', type: 'string', default: '🎁' },
      { key: 'category', label: 'カテゴリー', type: 'string', default: '' },
      { key: 'costMp', label: '必要MP', type: 'number', min: 1, required: true, default: 1 },
      {
        key: 'rewardType',
        label: '報酬種別',
        type: 'select',
        required: true,
        default: 'free',
        options: [
          { value: 'money', label: '金銭報酬' },
          { value: 'time', label: '時間報酬' },
          { value: 'free', label: '自由報酬' },
        ],
      },
      { key: 'moneyAmount', label: '金銭報酬額（円）', type: 'number', min: 0, default: 0, relevantWhen: { rewardType: 'money' } },
      { key: 'timeActivityName', label: '時間報酬の対象活動', type: 'string', default: '', relevantWhen: { rewardType: 'time' } },
      { key: 'timeMinutes', label: '追加時間（分）', type: 'number', min: 0, default: 0, relevantWhen: { rewardType: 'time' } },
      { key: 'redemptionLimit', label: '交換回数制限', type: 'number', min: 1, default: null, nullable: true },
      { key: 'enabled', label: '有効', type: 'boolean', default: true },
    ],
  },
};

// 報酬予算は単一レコード（活動・クエストのような配列ではない）だが、
// 同じ仕組み（フィールド定義・検証）を使い回せるようにコレクションと同じ形で定義する。
const BUDGET_SCHEMA = {
  label: '報酬予算設定',
  fields: [
    { key: 'monthlyBudgetYen', label: '月間予算（円）', type: 'number', min: 0, required: true, default: 3000 },
    { key: 'mpToYenRate', label: 'MP→円 目安レート', type: 'number', min: 0.01, required: true, default: 1 },
    { key: 'carryOverUnused', label: '未使用分を翌月に繰り越す', type: 'boolean', default: true },
  ],
};

function listCollectionNames() {
  return Object.keys(COLLECTIONS);
}

function getCollectionSchema(name) {
  const schema = COLLECTIONS[name];
  if (!schema) throw new Error(`unknown master collection: ${name}`);
  return schema;
}

// invert: true の項目（例: archived を「有効」として反転表示する）は、画面・CSV等の
// 「利用者が見る値」と「データ上の値」を、この関数とsetFieldValue()の2箇所でだけ反転する。
// 呼び出し側（CSV入出力・一括編集・将来のテーブルUI）はすべてこの関数経由で読み書きするため、
// invertの反転処理をそれぞれの呼び出し側で個別に実装する必要はない。
function getFieldValue(schema, row, key) {
  const field = schema.fields.find((f) => f.key === key);
  if (!field) return undefined;
  const value = field.virtual ? field.get(row) : row[key];
  return field.invert && typeof value === 'boolean' ? !value : value;
}

function setFieldValue(schema, row, key, value) {
  const field = schema.fields.find((f) => f.key === key);
  if (!field) return;
  const stored = field.invert && typeof value === 'boolean' ? !value : value;
  if (field.virtual) {
    field.set(row, stored);
    return;
  }
  row[key] = stored;
}

// 他のマスターデータを参照するref型フィールドの選択肢（名前付き）を作る。
// draft: { activities, quests, achievements, shopItems } 形式のマスタードラフト
function getRefOptions(collectionName, draft) {
  const rows = (draft && draft[collectionName]) || [];
  return rows.map((row) => ({
    id: row.id,
    label: `${row.icon ? row.icon + ' ' : ''}${row.name}${row.archived ? '（無効）' : ''}`,
  }));
}

function createBlankRow(collectionName) {
  const schema = getCollectionSchema(collectionName);
  const row = {};
  for (const field of schema.fields) {
    if (field.virtual) continue;
    if (field.key === 'id') continue;
    row[field.key] = field.default !== undefined ? field.default : null;
  }
  return row;
}

module.exports = {
  COLLECTIONS,
  BUDGET_SCHEMA,
  listCollectionNames,
  getCollectionSchema,
  getFieldValue,
  setFieldValue,
  getRefOptions,
  createBlankRow,
};
