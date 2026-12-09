'use strict';

// マスタードラフト（活動・クエスト・実績・報酬交換所・報酬予算）の検証ロジック。
// Electronに依存しない、プレーンな純粋関数群。エディターの「反映前チェック」と、
// JSON/CSVインポート時の検証の両方から共通して使う。

const { getCollectionSchema, getFieldValue, listCollectionNames, BUDGET_SCHEMA } = require('./schema');

function pushIssue(issues, issue) {
  issues.push(issue);
}

function validateRow(collectionName, schema, row, idSet, issues) {
  const rowLabel = row.name || row.id || '(名称未設定)';

  if (!row.id) {
    pushIssue(issues, { severity: 'error', collection: collectionName, rowId: row.id, field: 'id', message: `IDがありません（${rowLabel}）` });
  } else if (idSet.has(row.id)) {
    pushIssue(issues, { severity: 'error', collection: collectionName, rowId: row.id, field: 'id', message: `IDが重複しています: ${row.id}` });
  } else {
    idSet.add(row.id);
  }

  for (const field of schema.fields) {
    if (field.key === 'id') continue;
    const value = getFieldValue(schema, row, field.key);

    if (field.required && (value === null || value === undefined || value === '')) {
      pushIssue(issues, {
        severity: 'error',
        collection: collectionName,
        rowId: row.id,
        field: field.key,
        message: `「${field.label}」は必須です（${rowLabel}）`,
      });
      continue;
    }

    if (value === null || value === undefined) continue;

    if (field.type === 'number') {
      const num = Number(value);
      if (!Number.isFinite(num)) {
        pushIssue(issues, {
          severity: 'error',
          collection: collectionName,
          rowId: row.id,
          field: field.key,
          message: `「${field.label}」は数値で入力してください（${rowLabel}）`,
        });
      } else {
        if (field.min != null && num < field.min) {
          pushIssue(issues, {
            severity: 'error',
            collection: collectionName,
            rowId: row.id,
            field: field.key,
            message: `「${field.label}」は${field.min}以上にしてください（${rowLabel}、現在値: ${num}）`,
          });
        }
        if (field.max != null && num > field.max) {
          pushIssue(issues, {
            severity: 'error',
            collection: collectionName,
            rowId: row.id,
            field: field.key,
            message: `「${field.label}」は${field.max}以下にしてください（${rowLabel}、現在値: ${num}）`,
          });
        }
      }
    }

    if (field.type === 'select' && field.options) {
      const valid = field.options.some((o) => o.value === value);
      if (!valid) {
        pushIssue(issues, {
          severity: 'error',
          collection: collectionName,
          rowId: row.id,
          field: field.key,
          message: `「${field.label}」の値が不正です: ${value}（${rowLabel}）`,
        });
      }
    }

    if (field.type === 'ref') {
      issues.__pendingRefChecks = issues.__pendingRefChecks || [];
      issues.__pendingRefChecks.push({ collectionName, row, field, value, rowLabel });
    }
  }

  // 報酬交換所：報酬種別ごとの追加チェック
  if (collectionName === 'shopItems') {
    if (row.rewardType === 'money' && !(Number(row.moneyAmount) > 0)) {
      pushIssue(issues, {
        severity: 'error',
        collection: collectionName,
        rowId: row.id,
        field: 'moneyAmount',
        message: `金銭報酬には1円以上の金額が必要です（${rowLabel}）`,
      });
    }
    if (row.rewardType === 'time') {
      if (!(Number(row.timeMinutes) > 0)) {
        pushIssue(issues, {
          severity: 'error',
          collection: collectionName,
          rowId: row.id,
          field: 'timeMinutes',
          message: `時間報酬には1分以上の追加時間が必要です（${rowLabel}）`,
        });
      }
      if (!row.timeActivityName) {
        pushIssue(issues, {
          severity: 'error',
          collection: collectionName,
          rowId: row.id,
          field: 'timeActivityName',
          message: `時間報酬には対象活動名が必要です（${rowLabel}）`,
        });
      }
    }
    if (row.redemptionLimit != null && !(Number(row.redemptionLimit) >= 1)) {
      pushIssue(issues, {
        severity: 'error',
        collection: collectionName,
        rowId: row.id,
        field: 'redemptionLimit',
        message: `交換回数制限は1以上の整数、または未設定にしてください（${rowLabel}）`,
      });
    }
  }
}

// draft: { activities, quests, achievements, shopItems, rewardBudget }
function validateMasterDraft(draft) {
  const issues = [];
  issues.__pendingRefChecks = [];

  for (const collectionName of listCollectionNames()) {
    const schema = getCollectionSchema(collectionName);
    const rows = draft[collectionName] || [];
    const idSet = new Set();
    for (const row of rows) {
      validateRow(collectionName, schema, row, idSet, issues);
    }
  }

  // ref型フィールドの参照切れチェック（全コレクションのID一覧が揃った後に行う）
  const idsByCollection = {};
  for (const collectionName of listCollectionNames()) {
    idsByCollection[collectionName] = new Set((draft[collectionName] || []).map((r) => r.id));
  }
  for (const check of issues.__pendingRefChecks) {
    const targetIds = idsByCollection[check.field.ref];
    if (!targetIds || !targetIds.has(check.value)) {
      pushIssue(issues, {
        severity: 'error',
        collection: check.collectionName,
        rowId: check.row.id,
        field: check.field.key,
        message: `「${check.field.label}」が参照している${check.field.ref === 'activities' ? '活動' : check.field.ref}が見つかりません（${check.rowLabel}、参照先ID: ${check.value}）`,
      });
    } else {
      // 参照先が無効化（アーカイブ）されている場合は警告のみ（動作は継続できる）
      const targetRows = draft[check.field.ref] || [];
      const target = targetRows.find((r) => r.id === check.value);
      if (target && target.archived) {
        pushIssue(issues, {
          severity: 'warning',
          collection: check.collectionName,
          rowId: check.row.id,
          field: check.field.key,
          message: `「${check.field.label}」が無効化（アーカイブ）済みのデータを参照しています（${check.rowLabel}）`,
        });
      }
    }
  }
  delete issues.__pendingRefChecks;

  // 報酬予算設定
  if (draft.rewardBudget) {
    for (const field of BUDGET_SCHEMA.fields) {
      const value = draft.rewardBudget[field.key];
      if (field.required && (value === null || value === undefined)) {
        pushIssue(issues, { severity: 'error', collection: 'rewardBudget', rowId: null, field: field.key, message: `「${field.label}」は必須です` });
        continue;
      }
      if (field.type === 'number' && value != null) {
        const num = Number(value);
        if (!Number.isFinite(num) || (field.min != null && num < field.min)) {
          pushIssue(issues, {
            severity: 'error',
            collection: 'rewardBudget',
            rowId: null,
            field: field.key,
            message: `「${field.label}」は${field.min}以上の数値にしてください`,
          });
        }
      }
    }
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  return { issues, errorCount, warningCount, valid: errorCount === 0 };
}

module.exports = { validateMasterDraft };
