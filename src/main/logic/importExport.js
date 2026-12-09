'use strict';

// マスターデータのJSON/CSVエクスポート・インポート。Electronに依存しない純粋関数群。
// JSONは全マスターデータ（活動・クエスト・実績・報酬交換所・報酬予算）を1ファイルにまとめて
// 入出力する。CSVはコレクション（活動/クエスト/実績/報酬交換所）単位で、Excelで開けるよう
// UTF-8 BOM付き・CRLF区切りで出力する。
//
// いずれの関数も「新しいデータ（ドラフト・行配列）を返す」だけで、ライブなマスターデータには
// 一切触れない。実際の反映は、呼び出し側がStore.applyMasterDraft()を呼ぶことで行う
// （検証・バックアップ・反映を1つの不可分な操作にするため）。

const { createId } = require('./id');
const { getCollectionSchema, getFieldValue, setFieldValue } = require('./schema');

const MASTER_FORMAT_VERSION = 1;
const ID_PREFIX_BY_COLLECTION = { activities: 'act', quests: 'qst', achievements: 'ach', shopItems: 'shp' };

// --- JSON（マスターデータ全体） ---------------------------------------------------

function exportMasterJson(draft) {
  const payload = {
    formatVersion: MASTER_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    activities: draft.activities || [],
    quests: draft.quests || [],
    achievements: draft.achievements || [],
    shopItems: draft.shopItems || [],
    rewardBudget: draft.rewardBudget || null,
  };
  return JSON.stringify(payload, null, 2);
}

// JSONファイルからマスタードラフトを読み込む。formatVersionが無い、または
// このアプリが対応していない（未来の）バージョンの場合はエラーにする。
// 返り値はあくまで「ドラフト」であり、呼び出し側が検証・反映前のプレビュー表示・
// Store.applyMasterDraft()を行う必要がある。
function importMasterJson(jsonText) {
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`JSONの解析に失敗しました: ${err.message}`);
  }
  if (parsed.formatVersion == null) {
    throw new Error('データ形式バージョン（formatVersion）が見つかりません。Life Questからエクスポートしたファイルを使用してください。');
  }
  if (parsed.formatVersion > MASTER_FORMAT_VERSION) {
    throw new Error(`このバージョンのLife Questでは未対応のデータ形式です（formatVersion: ${parsed.formatVersion}）。アプリを更新してください。`);
  }
  return {
    activities: Array.isArray(parsed.activities) ? parsed.activities : [],
    quests: Array.isArray(parsed.quests) ? parsed.quests : [],
    achievements: Array.isArray(parsed.achievements) ? parsed.achievements : [],
    shopItems: Array.isArray(parsed.shopItems) ? parsed.shopItems : [],
    rewardBudget: parsed.rewardBudget || null,
  };
}

// --- CSV（コレクション単位） ---------------------------------------------------

function csvEscapeCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
  return str;
}

function buildCsvRow(cells) {
  return `${cells.map(csvEscapeCell).join(',')}\r\n`;
}

// Excel等が作る、引用符で囲まれた改行・カンマ入りセルに対応する簡易CSVパーサー。
function parseCsv(text) {
  let body = text;
  if (body.charCodeAt(0) === 0xfeff) body = body.slice(1); // UTF-8 BOM除去
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (inQuotes) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      // CRLFのCRは無視する（続くLFで改行確定）
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

function buildHeaderMap(schema) {
  const map = new Map();
  for (const field of schema.fields) {
    map.set(field.label, field.key);
    map.set(field.key, field.key);
  }
  return map;
}

// コレクション（活動/クエスト/実績/報酬交換所）をCSV文字列に出力する。
// 空の行配列を渡すと、ヘッダー行のみの「空のテンプレート」になる。
function exportCollectionCsv(collectionName, rows) {
  const schema = getCollectionSchema(collectionName);
  let csv = '﻿' + buildCsvRow(schema.fields.map((f) => f.label));
  for (const row of rows) {
    const cells = schema.fields.map((f) => {
      const value = getFieldValue(schema, row, f.key);
      if (f.type === 'boolean') return value ? '1' : '0';
      return value == null ? '' : value;
    });
    csv += buildCsvRow(cells);
  }
  return csv;
}

function csvTemplate(collectionName) {
  return exportCollectionCsv(collectionName, []);
}

// CSVのセル文字列を、フィールド定義に合わせた値に変換する。
// 不正な数値はそのまま文字列で返す（検証（validateMasterDraft）がエラーとして検出する）。
function coerceCsvValue(field, rawText, fallback) {
  const text = rawText == null ? '' : String(rawText).trim();
  if (field.type === 'boolean') {
    if (text === '') return fallback != null ? fallback : !!field.default;
    return ['1', 'true', 'TRUE', 'yes', 'はい', '有効'].includes(text);
  }
  if (field.type === 'number') {
    if (text === '') return field.nullable ? null : fallback != null ? fallback : field.default;
    const num = Number(text);
    return Number.isFinite(num) ? num : text;
  }
  if (text === '' && field.nullable) return null;
  return text;
}

// CSVをコレクションに取り込む。既存データとの関係は次の通り：
// - ID列の値が既存レコードのIDと一致する → そのレコードを「更新」する。CSVに存在しない列は
//   既存の値をそのまま保持する（マージであり、全体の置き換えではない）。
// - ID列が空、または既存レコードに一致しない → 「新規追加」のレコードとして扱う
//   （IDが空の場合は新しいIDを割り振る。IDが指定されていて一致しない場合は、そのIDをそのまま使う）。
// - CSVに出てこない既存レコードは、そのまま変更されない（CSVは追加・更新のみを行う）。
function importCollectionCsv(collectionName, csvText, currentRows) {
  const schema = getCollectionSchema(collectionName);
  const headerMap = buildHeaderMap(schema);
  const parsedRows = parseCsv(csvText);
  if (parsedRows.length === 0) return { rows: currentRows, added: [], updated: [] };

  const headerRow = parsedRows[0].map((h) => h.trim());
  const columnKeys = headerRow.map((h) => headerMap.get(h) || null);
  const idColIndex = columnKeys.indexOf('id');
  if (idColIndex === -1) {
    throw new Error('CSVにID列が見つかりません。エクスポートしたファイル、またはテンプレートを編集して使用してください。');
  }

  const rowsById = new Map(currentRows.map((r) => [r.id, r]));
  const added = [];
  const updated = [];

  for (let r = 1; r < parsedRows.length; r++) {
    const cells = parsedRows[r];
    if (cells.every((c) => c.trim() === '')) continue; // 完全な空行は無視する

    let id = (cells[idColIndex] || '').trim();
    const existing = id ? rowsById.get(id) : null;
    const base = existing ? JSON.parse(JSON.stringify(existing)) : {};
    if (!id) id = createId(ID_PREFIX_BY_COLLECTION[collectionName] || 'row');
    base.id = id;

    for (let c = 0; c < columnKeys.length; c++) {
      const key = columnKeys[c];
      if (!key || key === 'id') continue;
      const field = schema.fields.find((f) => f.key === key);
      if (!field) continue;
      const fallback = existing ? getFieldValue(schema, existing, key) : undefined;
      setFieldValue(schema, base, key, coerceCsvValue(field, cells[c], fallback));
    }

    if (!existing) {
      for (const field of schema.fields) {
        if (field.key === 'id' || field.virtual) continue;
        if (columnKeys.includes(field.key)) continue;
        if (base[field.key] === undefined) base[field.key] = field.default !== undefined ? field.default : null;
      }
    }

    rowsById.set(id, base);
    if (existing) updated.push({ id, name: base.name });
    else added.push({ id, name: base.name });
  }

  return { rows: Array.from(rowsById.values()), added, updated };
}

module.exports = {
  MASTER_FORMAT_VERSION,
  exportMasterJson,
  importMasterJson,
  exportCollectionCsv,
  csvTemplate,
  importCollectionCsv,
  parseCsv,
};
