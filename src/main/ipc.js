'use strict';

const fs = require('fs');
const { ipcMain, dialog, app } = require('electron');

function notifyEvents(windows, { questEvents, achievementEvents }) {
  if (questEvents && questEvents.length) {
    for (const ev of questEvents) windows.broadcast('events:notify', { type: 'quest-completed', payload: ev });
  }
  if (achievementEvents && achievementEvents.length) {
    for (const ev of achievementEvents) windows.broadcast('events:notify', { type: 'achievement-unlocked', payload: ev });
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
}

module.exports = { registerIpcHandlers };
