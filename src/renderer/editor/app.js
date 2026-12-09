'use strict';

import { loadSchema } from './schemaClient.js';
import { renderCollectionView } from './views/collectionView.js';
import { renderBudgetView } from './views/budgetView.js';
import { renderSimulationView } from './views/simulationView.js';
import { escapeHtml, openModal, closeModal, alertDialog, confirmDialog, callOrAlert, showToast } from './util.js';

const COLLECTION_TABS = ['activities', 'quests', 'achievements', 'shopItems'];
const CSV_COLLECTION_LABELS = { activities: '活動', quests: 'クエスト', achievements: '実績', shopItems: '報酬交換所' };

const state = {
  schemaBundle: null,
  draft: null,
  baseVersion: null,
  dirty: false,
  activeTab: 'activities',
  viewStates: {},
  undoStacks: {},
};

function getViewState(collectionName) {
  if (!state.viewStates[collectionName]) {
    state.viewStates[collectionName] = { searchText: '', sortKey: null, sortDir: 'asc', selectedIds: new Set() };
  }
  return state.viewStates[collectionName];
}

function pushUndo(key) {
  if (!state.undoStacks[key]) state.undoStacks[key] = [];
  const stack = state.undoStacks[key];
  stack.push(JSON.parse(JSON.stringify(state.draft[key])));
  if (stack.length > 50) stack.shift();
}

function canUndo(key) {
  return !!(state.undoStacks[key] && state.undoStacks[key].length > 0);
}

function undo(key) {
  const stack = state.undoStacks[key];
  if (!stack || stack.length === 0) return false;
  state.draft[key] = stack.pop();
  markDirty();
  return true;
}

function markDirty() {
  state.dirty = true;
  document.getElementById('dirty-indicator').classList.remove('hidden');
}

function clearDirty() {
  state.dirty = false;
  document.getElementById('dirty-indicator').classList.add('hidden');
}

const ctx = {
  get schemaBundle() {
    return state.schemaBundle;
  },
  get draft() {
    return state.draft;
  },
  getViewState,
  pushUndo,
  canUndo,
  undo,
  markDirty,
  renderActiveTab: () => renderActiveTab(),
};

function renderActiveTab() {
  const body = document.getElementById('editor-content-body');
  const csvToolbar = document.getElementById('collection-csv-toolbar');

  document.querySelectorAll('.tab-item').forEach((el) => el.classList.toggle('active', el.dataset.tab === state.activeTab));

  if (COLLECTION_TABS.includes(state.activeTab)) {
    csvToolbar.classList.remove('hidden');
    csvToolbar.innerHTML = `
      <span class="hint">CSV（${CSV_COLLECTION_LABELS[state.activeTab]}マスター）：</span>
      <button class="btn small" id="csv-export">書き出す</button>
      <button class="btn small" id="csv-template">空テンプレートを保存</button>
      <button class="btn small" id="csv-import">読み込む</button>
    `;
    csvToolbar.querySelector('#csv-export').onclick = () => exportCsv(state.activeTab);
    csvToolbar.querySelector('#csv-template').onclick = () => downloadCsvTemplate(state.activeTab);
    csvToolbar.querySelector('#csv-import').onclick = () => importCsv(state.activeTab);
    renderCollectionView(body, { collectionName: state.activeTab, ctx });
  } else if (state.activeTab === 'rewardBudget') {
    csvToolbar.classList.add('hidden');
    csvToolbar.innerHTML = '';
    renderBudgetView(body, { ctx });
  } else if (state.activeTab === 'simulation') {
    csvToolbar.classList.add('hidden');
    csvToolbar.innerHTML = '';
    renderSimulationView(body, { ctx });
  }
}

async function exportCsv(collectionName) {
  const result = await callOrAlert(() => window.api.master.exportCsv(collectionName, state.draft[collectionName]));
  if (result && result.ok) showToast(`CSVを書き出しました: ${result.filePath}`);
}

async function downloadCsvTemplate(collectionName) {
  const result = await callOrAlert(() => window.api.master.csvTemplate(collectionName));
  if (result && result.ok) showToast(`空のテンプレートを保存しました: ${result.filePath}`);
}

async function importCsv(collectionName) {
  const result = await callOrAlert(() => window.api.master.importCsv(collectionName, state.draft[collectionName]));
  if (!result || !result.ok) return;
  if (result.added.length === 0 && result.updated.length === 0) {
    await alertDialog('変更はありませんでした（空のCSV、または既存データと同一の内容でした）。');
    return;
  }
  const summary = [
    result.added.length > 0 ? `新規追加：${result.added.length}件\n${result.added.map((r) => `・${r.name}`).join('\n')}` : '',
    result.updated.length > 0 ? `更新：${result.updated.length}件\n${result.updated.map((r) => `・${r.name}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
  const confirmed = await confirmDialog(`CSVの内容をドラフトに取り込みます。\n\n${summary}`, '取り込む');
  if (!confirmed) return;
  pushUndo(collectionName);
  state.draft[collectionName] = result.rows;
  markDirty();
  renderActiveTab();
  showToast('CSVを取り込みました（まだゲーム本体には反映されていません）');
}

async function exportMasterJson() {
  const result = await callOrAlert(() => window.api.master.exportJson(state.draft));
  if (result && result.ok) showToast(`マスターデータ(JSON)を書き出しました: ${result.filePath}`);
}

async function importMasterJson() {
  const result = await callOrAlert(() => window.api.master.importJson());
  if (!result || !result.ok) return;
  const confirmed = await confirmDialog(
    '読み込んだJSONの内容で、現在編集中のドラフト全体を置き換えます（まだゲーム本体には反映されません）。続けますか？',
    '置き換える'
  );
  if (!confirmed) return;
  for (const key of [...COLLECTION_TABS, 'rewardBudget']) pushUndo(key);
  state.draft.activities = result.draft.activities;
  state.draft.quests = result.draft.quests;
  state.draft.achievements = result.draft.achievements;
  state.draft.shopItems = result.draft.shopItems;
  if (result.draft.rewardBudget) state.draft.rewardBudget = result.draft.rewardBudget;
  markDirty();
  renderActiveTab();
  showToast('JSONを取り込みました');
}

function renderIssuesModal(title, validation) {
  const rows = validation.issues
    .map(
      (issue) =>
        `<li class="issue-${issue.severity}">[${issue.severity === 'error' ? 'エラー' : '警告'}] ${escapeHtml(issue.message)}</li>`
    )
    .join('');
  openModal(title, `
    <p>エラー ${validation.errorCount}件 / 警告 ${validation.warningCount}件</p>
    <ul class="issue-list">${rows || '<li>問題は見つかりませんでした。</li>'}</ul>
    <div class="form-actions"><button class="btn primary" id="issues-ok">閉じる</button></div>
  `, {
    wide: true,
    onMount: (body) => {
      body.querySelector('#issues-ok').onclick = () => closeModal();
    },
  });
}

async function runValidateOnly() {
  const validation = await window.api.master.validate(state.draft);
  renderIssuesModal('検証結果', validation);
}

function renderDiffSummary(diff) {
  const parts = diff.collections
    .filter((c) => c.added.length || c.updated.length || c.removed.length)
    .map(
      (c) => `
        <div class="diff-block">
          <h4>${escapeHtml(c.collection)}</h4>
          ${c.added.length ? `<p>追加 ${c.added.length}件：${c.added.map((r) => escapeHtml(r.name)).join('、')}</p>` : ''}
          ${c.updated.length ? `<p>更新 ${c.updated.length}件：${c.updated.map((r) => escapeHtml(r.name)).join('、')}</p>` : ''}
          ${c.removed.length ? `<p>削除（履歴があれば自動的に無効化） ${c.removed.length}件：${c.removed.map((r) => escapeHtml(r.name)).join('、')}</p>` : ''}
        </div>
      `
    )
    .join('');
  const budgetPart = diff.budget.changes.length
    ? `<div class="diff-block"><h4>報酬予算設定</h4>${diff.budget.changes.map((c) => `<p>${escapeHtml(c.field)}: ${escapeHtml(c.from)} → ${escapeHtml(c.to)}</p>`).join('')}</div>`
    : '';
  return parts + budgetPart || '<p>変更はありません。</p>';
}

async function runApply() {
  const validation = await window.api.master.validate(state.draft);
  if (validation.errorCount > 0) {
    renderIssuesModal('反映できません（入力内容にエラーがあります）', validation);
    return;
  }

  const diff = await window.api.master.diff(state.draft);
  if (!diff.hasChanges) {
    await alertDialog('ゲーム本体に反映する変更はありません。');
    return;
  }

  openModal('ゲームへの反映内容の確認', `
    <p class="hint">反映前に、必ず全体のバックアップが保存されます。過去の活動履歴・達成履歴・MP・報酬の記録は変更されません。</p>
    <div class="diff-summary">${renderDiffSummary(diff)}</div>
    ${validation.warningCount > 0 ? `<p class="issue-warning">⚠️ 警告 ${validation.warningCount}件があります（反映は可能です）。</p>` : ''}
    <div class="form-actions">
      <button class="btn" id="apply-cancel">キャンセル</button>
      <button class="btn primary" id="apply-confirm">この内容でゲームに反映する</button>
    </div>
  `, {
    wide: true,
    onMount: (body) => {
      body.querySelector('#apply-cancel').onclick = () => closeModal();
      body.querySelector('#apply-confirm').onclick = async () => {
        closeModal();
        const result = await callOrAlert(() => window.api.master.apply(state.draft, state.baseVersion));
        if (!result) return;
        if (result.conflict) {
          const reload = await confirmDialog(
            '編集中に別の場所（個別編集画面や別のエディターウィンドウ）でマスターデータが変更されたため、反映できませんでした。最新のデータを読み込み直しますか？（このエディターでの未反映の変更は失われます）',
            '読み込み直す'
          );
          if (reload) await reloadDraft();
          return;
        }
        if (!result.ok) {
          renderIssuesModal('反映できません（入力内容にエラーがあります）', result.validation);
          return;
        }
        await reloadDraft();
        showToast('ゲーム本体に反映しました');
      };
    },
  });
}

async function reloadDraft() {
  state.draft = await window.api.master.getDraft();
  state.baseVersion = state.draft.version;
  state.undoStacks = {};
  Object.values(state.viewStates).forEach((vs) => vs.selectedIds.clear());
  clearDirty();
  renderActiveTab();
}

async function init() {
  state.schemaBundle = await loadSchema();
  state.draft = await window.api.master.getDraft();
  state.baseVersion = state.draft.version;
  document.getElementById('editor-version').textContent = `マスターデータ version: ${state.baseVersion}`;

  document.querySelectorAll('.tab-item').forEach((el) => {
    el.addEventListener('click', () => {
      state.activeTab = el.dataset.tab;
      renderActiveTab();
    });
  });

  document.getElementById('btn-import-json').addEventListener('click', importMasterJson);
  document.getElementById('btn-export-json').addEventListener('click', exportMasterJson);
  document.getElementById('btn-validate').addEventListener('click', runValidateOnly);
  document.getElementById('btn-apply').addEventListener('click', runApply);

  window.addEventListener('beforeunload', (e) => {
    if (state.dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // ゲーム本体（main/widget）側でマスターデータが変更された場合、バージョン表示を更新する
  // （実際の競合検出は反映(apply)時にmasterVersionの比較で行う）。
  window.api.on('events:data-changed', async () => {
    try {
      const liveVersion = await window.api.master.getVersion();
      document.getElementById('editor-version').textContent = `マスターデータ version: ${state.baseVersion}` + (liveVersion !== state.baseVersion ? `（本体は version: ${liveVersion} に更新されています）` : '');
    } catch (err) {
      // 無視（表示上のヒントにすぎない）
    }
  });

  renderActiveTab();
}

init();
