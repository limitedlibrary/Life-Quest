'use strict';

const fs = require('fs');
const { ipcMain, dialog, app } = require('electron');

function notifyEvents(windows, { questEvents, achievementEvents, rewardEvents }) {
  if (questEvents && questEvents.length) {
    for (const ev of questEvents) windows.broadcast('events:notify', { type: 'quest-completed', payload: ev });
  }
  if (achievementEvents && achievementEvents.length) {
    for (const ev of achievementEvents) windows.broadcast('events:notify', { type: 'achievement-unlocked', payload: ev });
  }
  if (rewardEvents && rewardEvents.length) {
    for (const ev of rewardEvents) {
      // 「受け取り可能」になった時点(reward-granted)ではポップアップは出さず、
      // 実際に受け取った(reward-claimed)時点でのみゲーム的な演出を出す。
      if (ev.type === 'reward-claimed') {
        windows.broadcast('events:notify', { type: 'reward-claimed', payload: ev });
      }
    }
  }
}

function registerIpcHandlers({ store, windows }) {
  // --- 活動カウンター ---
  ipcMain.handle('activities:list', (_e, opts) => store.listActivities(opts || {}));
  ipcMain.handle('activities:create', (_e, input) => {
    const activity = store.createActivity(input);
    windows.broadcast('events:data-changed', null);
    return activity;
  });
  ipcMain.handle('activities:update', (_e, { id, patch }) => {
    const activity = store.updateActivity(id, patch);
    windows.broadcast('events:data-changed', null);
    return activity;
  });
  ipcMain.handle('activities:delete', (_e, id) => {
    store.deleteActivity(id);
    windows.broadcast('events:data-changed', null);
    return true;
  });

  // --- 活動履歴（記録） ---
  ipcMain.handle('logs:list', (_e, filter) => store.listLogs(filter || {}));
  ipcMain.handle('logs:add', (_e, input) => {
    const result = store.addLog(input);
    notifyEvents(windows, result);
    windows.broadcast('events:data-changed', null);
    return result;
  });
  ipcMain.handle('logs:update', (_e, { id, patch }) => {
    const result = store.updateLog(id, patch);
    notifyEvents(windows, result);
    windows.broadcast('events:data-changed', null);
    return result;
  });
  ipcMain.handle('logs:remove', (_e, id) => {
    const result = store.removeLog(id);
    windows.broadcast('events:data-changed', null);
    return result;
  });

  // --- クエスト ---
  ipcMain.handle('quests:list', (_e, opts) => store.listQuestsWithProgress(opts || {}));
  ipcMain.handle('quests:create', (_e, input) => {
    const quest = store.createQuest(input);
    windows.broadcast('events:data-changed', null);
    return quest;
  });
  ipcMain.handle('quests:update', (_e, { id, patch }) => {
    const quest = store.updateQuest(id, patch);
    windows.broadcast('events:data-changed', null);
    return quest;
  });
  ipcMain.handle('quests:delete', (_e, id) => {
    store.deleteQuest(id);
    windows.broadcast('events:data-changed', null);
    return true;
  });

  // --- 実績 ---
  ipcMain.handle('achievements:list', (_e, opts) => store.listAchievementsWithProgress(opts || {}));
  ipcMain.handle('achievements:create', (_e, input) => {
    const achievement = store.createAchievement(input);
    windows.broadcast('events:data-changed', null);
    return achievement;
  });
  ipcMain.handle('achievements:update', (_e, { id, patch }) => {
    const achievement = store.updateAchievement(id, patch);
    windows.broadcast('events:data-changed', null);
    return achievement;
  });
  ipcMain.handle('achievements:delete', (_e, id) => {
    store.deleteAchievement(id);
    windows.broadcast('events:data-changed', null);
    return true;
  });

  // --- 振り返り ---
  const review = require('./logic/review');
  ipcMain.handle('review:weekly', (_e, { now } = {}) => {
    const r = review.buildWeeklyReview(store.getState(), now);
    return { ...r, markdown: review.formatReviewMarkdown(r, store.getState().activities) };
  });
  ipcMain.handle('review:range', (_e, { start, end }) =>
    review.summarizeRange(store.getState(), new Date(start), new Date(end))
  );

  // --- 設定 ---
  ipcMain.handle('settings:get', () => store.getSettings());
  ipcMain.handle('settings:update', (_e, patch) => {
    const settings = store.updateSettings(patch);
    windows.broadcast('events:data-changed', null);
    return settings;
  });

  // --- ウィジェット・ウィンドウ制御 ---
  ipcMain.handle('widget:set-always-on-top', (_e, value) => {
    const widget = windows.getWidgetWindow();
    if (widget) widget.setAlwaysOnTop(value);
    store.updateSettings({ widgetAlwaysOnTop: value });
    return value;
  });

  ipcMain.handle('widget:save-bounds', (_e, bounds) => {
    store.updateSettings({ widgetBounds: bounds });
    return true;
  });

  ipcMain.handle('widget:hide', () => {
    const widget = windows.getWidgetWindow();
    if (widget) widget.hide();
    return true;
  });

  ipcMain.handle('window:open-main', () => {
    windows.openMainWindow();
    return true;
  });

  ipcMain.handle('app:get-version', () => app.getVersion());

  // --- MP ---
  ipcMain.handle('mp:summary', () => store.getMpSummary());
  ipcMain.handle('mp:transactions', (_e, opts) => store.listMpTransactions(opts || {}));
  ipcMain.handle('mp:adjust', (_e, input) => {
    const tx = store.adjustMp(input);
    windows.broadcast('events:data-changed', null);
    return tx;
  });

  // --- 報酬の受け取り ---
  ipcMain.handle('rewards:grants', (_e, opts) => store.listRewardGrants(opts || {}));
  ipcMain.handle('rewards:claim', (_e, grantId) => {
    const grant = store.claimReward(grantId);
    if (grant.status === 'claimed') {
      windows.broadcast('events:notify', { type: 'reward-claimed', payload: { grant } });
    }
    windows.broadcast('events:data-changed', null);
    return grant;
  });
  ipcMain.handle('rewards:claim-all', () => {
    const claimed = store.claimAllRewards();
    for (const grant of claimed) {
      windows.broadcast('events:notify', { type: 'reward-claimed', payload: { grant } });
    }
    windows.broadcast('events:data-changed', null);
    return claimed;
  });

  // --- 報酬交換所 ---
  ipcMain.handle('shop:list', (_e, opts) => store.listShopItems(opts || {}));
  ipcMain.handle('shop:create', (_e, input) => {
    const item = store.createShopItem(input);
    windows.broadcast('events:data-changed', null);
    return item;
  });
  ipcMain.handle('shop:update', (_e, { id, patch }) => {
    const item = store.updateShopItem(id, patch);
    windows.broadcast('events:data-changed', null);
    return item;
  });
  ipcMain.handle('shop:delete', (_e, id) => {
    store.deleteShopItem(id);
    windows.broadcast('events:data-changed', null);
    return true;
  });
  ipcMain.handle('shop:redeem', (_e, { itemId, requestId } = {}) => {
    const redemption = store.redeemShopItem(itemId, requestId);
    windows.broadcast('events:data-changed', null);
    return redemption;
  });

  // --- 所持報酬（交換履歴） ---
  ipcMain.handle('redemptions:list', (_e, opts) => store.listRedemptions(opts || {}));
  ipcMain.handle('redemptions:mark-used', (_e, id) => {
    const redemption = store.markRedemptionUsed(id);
    windows.broadcast('events:data-changed', null);
    return redemption;
  });
  ipcMain.handle('redemptions:cancel', (_e, id) => {
    const redemption = store.cancelRedemption(id);
    windows.broadcast('events:data-changed', null);
    return redemption;
  });

  // --- 金銭報酬の予算 ---
  ipcMain.handle('budget:get', () => store.getRewardBudgetConfig());
  ipcMain.handle('budget:update', (_e, patch) => {
    const budget = store.updateRewardBudgetConfig(patch);
    windows.broadcast('events:data-changed', null);
    return budget;
  });
  ipcMain.handle('budget:summary', (_e, { now } = {}) => store.getBudgetSummary(now));

  // --- 整合性エラー ---
  ipcMain.handle('integrity:list', (_e, opts) => store.listIntegrityIssues(opts || {}));
  ipcMain.handle('integrity:resolve', (_e, id) => {
    const issue = store.resolveIntegrityIssue(id);
    windows.broadcast('events:data-changed', null);
    return issue;
  });

  // --- Ver.0.2 サンプル報酬の追加 ---
  ipcMain.handle('samples:apply-rewards', () => {
    const result = store.applyRewardSamples();
    windows.broadcast('events:data-changed', null);
    return result;
  });

  // --- バックアップ・復元 ---
  ipcMain.handle('backup:export', async () => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'バックアップの保存先',
      defaultPath: `life-quest-backup-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { ok: false };
    fs.writeFileSync(filePath, store.exportBackup(), 'utf-8');
    return { ok: true, filePath };
  });

  ipcMain.handle('backup:import', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: '復元するバックアップファイルを選択',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths || !filePaths[0]) return { ok: false };
    try {
      const text = fs.readFileSync(filePaths[0], 'utf-8');
      store.importBackup(text);
      windows.broadcast('events:data-changed', null);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  registerEditorIpcHandlers({ store, windows });
}

// --- Life Quest Editor（マスターデータ管理） -----------------------------------------
// エディターは必ず「ドラフトの取得→編集→検証→反映」の順で本体データへ反映する。
// master:apply が成功した場合のみ events:data-changed をブロードキャストし、
// ゲーム本体（main/widget）と他のエディターウィンドウへ変更を伝える。
function registerEditorIpcHandlers({ store, windows }) {
  const batchOps = require('./logic/batchOps');
  const importExport = require('./logic/importExport');
  const { simulateBalance } = require('./logic/simulation');
  const { COLLECTIONS, BUDGET_SCHEMA } = require('./logic/schema');

  ipcMain.handle('editor:open', () => {
    windows.openEditorWindow();
    return true;
  });

  // レンダラー（エディターのテーブルUI）へ渡すスキーマ定義。virtualフィールドのget/set関数は
  // IPC（構造化複製）を越えられないため、JSON化で自然に取り除かれる（レンダラー側では
  // schemaClient.jsが同じ規則をJavaScriptとして再実装し、見た目上は同じ振る舞いになる）。
  ipcMain.handle('master:get-schema', () => JSON.parse(JSON.stringify({ collections: COLLECTIONS, budget: BUDGET_SCHEMA })));

  ipcMain.handle('master:get-draft', () => store.getMasterDraft());
  ipcMain.handle('master:get-version', () => store.getMasterVersion());
  ipcMain.handle('master:validate', (_e, draft) => store.validateMaster(draft));
  ipcMain.handle('master:diff', (_e, draft) => store.diffMaster(draft));
  ipcMain.handle('master:simulate', (_e, draft) => simulateBalance(draft));

  ipcMain.handle('master:apply', (_e, { draft, expectedVersion } = {}) => {
    const result = store.applyMasterDraft(draft, expectedVersion);
    if (result.ok) {
      windows.broadcast('events:data-changed', null);
    }
    return result;
  });

  // --- 一括操作（複製・一括編集・多段階実績の生成） ---
  ipcMain.handle('master:batch-duplicate', (_e, { collection, rows, selectedIds }) =>
    batchOps.duplicateRows(collection, rows, selectedIds)
  );
  ipcMain.handle('master:batch-set-field', (_e, { collection, rows, selectedIds, field, value }) =>
    batchOps.bulkSetField(collection, rows, selectedIds, field, value)
  );
  ipcMain.handle('master:batch-set-reward-mp', (_e, { collection, rows, selectedIds, mp }) =>
    batchOps.bulkSetRewardMp(collection, rows, selectedIds, mp)
  );
  ipcMain.handle('master:batch-set-category', (_e, { collection, rows, selectedIds, category }) =>
    batchOps.bulkSetCategory(collection, rows, selectedIds, category)
  );
  ipcMain.handle('master:batch-set-target-count', (_e, { rows, selectedIds, targetCount }) =>
    batchOps.bulkSetTargetCount(rows, selectedIds, targetCount)
  );
  ipcMain.handle('master:batch-generate-staged-achievements', (_e, spec) =>
    batchOps.generateStagedAchievements(spec)
  );

  // --- JSON入出力（マスターデータ全体） ---
  ipcMain.handle('master:export-json', async (_e, draft) => {
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'マスターデータの保存先（JSON）',
      defaultPath: `life-quest-master-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePath) return { ok: false };
    fs.writeFileSync(filePath, importExport.exportMasterJson(draft), 'utf-8');
    return { ok: true, filePath };
  });

  ipcMain.handle('master:import-json', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: '読み込むマスターデータ（JSON）を選択',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (canceled || !filePaths || !filePaths[0]) return { ok: false };
    const text = fs.readFileSync(filePaths[0], 'utf-8');
    const draft = importExport.importMasterJson(text);
    return { ok: true, draft };
  });

  // --- CSV入出力（コレクション単位） ---
  const CSV_COLLECTION_LABELS = { activities: '活動', quests: 'クエスト', achievements: '実績', shopItems: '報酬交換所' };

  ipcMain.handle('master:export-csv', async (_e, { collection, rows }) => {
    const label = CSV_COLLECTION_LABELS[collection] || collection;
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: `${label}マスターの保存先（CSV）`,
      defaultPath: `life-quest-${collection}-${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (canceled || !filePath) return { ok: false };
    fs.writeFileSync(filePath, importExport.exportCollectionCsv(collection, rows), 'utf-8');
    return { ok: true, filePath };
  });

  ipcMain.handle('master:csv-template', async (_e, { collection }) => {
    const label = CSV_COLLECTION_LABELS[collection] || collection;
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: `${label}マスターの空テンプレートの保存先（CSV）`,
      defaultPath: `life-quest-${collection}-template.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (canceled || !filePath) return { ok: false };
    fs.writeFileSync(filePath, importExport.csvTemplate(collection), 'utf-8');
    return { ok: true, filePath };
  });

  ipcMain.handle('master:import-csv', async (_e, { collection, currentRows }) => {
    const label = CSV_COLLECTION_LABELS[collection] || collection;
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: `読み込む${label}マスター（CSV）を選択`,
      properties: ['openFile'],
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    });
    if (canceled || !filePaths || !filePaths[0]) return { ok: false };
    const text = fs.readFileSync(filePaths[0], 'utf-8');
    const result = importExport.importCollectionCsv(collection, text, currentRows);
    return { ok: true, ...result };
  });
}

module.exports = { registerIpcHandlers };
