'use strict';

// contextIsolation 有効下での唯一の橋渡し。レンダラーには Node/Electron への直接アクセスを与えず、
// ここで許可した呼び出し（invoke）とイベント購読（on）だけを window.api として公開する。

const { contextBridge, ipcRenderer } = require('electron');

const invokeChannels = new Set([
  'activities:list',
  'activities:create',
  'activities:update',
  'activities:delete',
  'logs:list',
  'logs:add',
  'logs:update',
  'logs:remove',
  'quests:list',
  'quests:create',
  'quests:update',
  'quests:delete',
  'achievements:list',
  'achievements:create',
  'achievements:update',
  'achievements:delete',
  'review:weekly',
  'review:range',
  'settings:get',
  'settings:update',
  'widget:set-always-on-top',
  'widget:save-bounds',
  'widget:hide',
  'window:open-main',
  'app:get-version',
  'backup:export',
  'backup:import',
  'mp:summary',
  'mp:transactions',
  'mp:adjust',
  'rewards:grants',
  'rewards:claim',
  'rewards:claim-all',
  'shop:list',
  'shop:create',
  'shop:update',
  'shop:delete',
  'shop:redeem',
  'redemptions:list',
  'redemptions:mark-used',
  'redemptions:cancel',
  'budget:get',
  'budget:update',
  'budget:summary',
  'integrity:list',
  'integrity:resolve',
  'samples:apply-rewards',
  'editor:open',
  'master:get-schema',
  'master:get-draft',
  'master:get-version',
  'master:validate',
  'master:diff',
  'master:simulate',
  'master:apply',
  'master:batch-duplicate',
  'master:batch-set-field',
  'master:batch-set-reward-mp',
  'master:batch-set-category',
  'master:batch-set-target-count',
  'master:batch-generate-staged-achievements',
  'master:export-json',
  'master:import-json',
  'master:export-csv',
  'master:csv-template',
  'master:import-csv',
]);

const eventChannels = new Set(['events:notify', 'events:data-changed']);

function invoke(channel, payload) {
  if (!invokeChannels.has(channel)) {
    return Promise.reject(new Error(`channel not allowed: ${channel}`));
  }
  return ipcRenderer.invoke(channel, payload);
}

function on(channel, callback) {
  if (!eventChannels.has(channel)) {
    throw new Error(`channel not allowed: ${channel}`);
  }
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('api', {
  activities: {
    list: (opts) => invoke('activities:list', opts),
    create: (input) => invoke('activities:create', input),
    update: (id, patch) => invoke('activities:update', { id, patch }),
    remove: (id) => invoke('activities:delete', id),
  },
  logs: {
    list: (filter) => invoke('logs:list', filter),
    add: (input) => invoke('logs:add', input),
    update: (id, patch) => invoke('logs:update', { id, patch }),
    remove: (id) => invoke('logs:remove', id),
  },
  quests: {
    list: (opts) => invoke('quests:list', opts),
    create: (input) => invoke('quests:create', input),
    update: (id, patch) => invoke('quests:update', { id, patch }),
    remove: (id) => invoke('quests:delete', id),
  },
  achievements: {
    list: (opts) => invoke('achievements:list', opts),
    create: (input) => invoke('achievements:create', input),
    update: (id, patch) => invoke('achievements:update', { id, patch }),
    remove: (id) => invoke('achievements:delete', id),
  },
  review: {
    weekly: (now) => invoke('review:weekly', { now }),
    range: (start, end) => invoke('review:range', { start, end }),
  },
  settings: {
    get: () => invoke('settings:get'),
    update: (patch) => invoke('settings:update', patch),
  },
  widget: {
    setAlwaysOnTop: (value) => invoke('widget:set-always-on-top', value),
    saveBounds: (bounds) => invoke('widget:save-bounds', bounds),
    hide: () => invoke('widget:hide'),
  },
  window: {
    openMain: () => invoke('window:open-main'),
  },
  backup: {
    export: () => invoke('backup:export'),
    import: () => invoke('backup:import'),
  },
  mp: {
    summary: () => invoke('mp:summary'),
    transactions: (opts) => invoke('mp:transactions', opts),
    adjust: (input) => invoke('mp:adjust', input),
  },
  rewards: {
    grants: (opts) => invoke('rewards:grants', opts),
    claim: (grantId) => invoke('rewards:claim', grantId),
    claimAll: () => invoke('rewards:claim-all'),
  },
  shop: {
    list: (opts) => invoke('shop:list', opts),
    create: (input) => invoke('shop:create', input),
    update: (id, patch) => invoke('shop:update', { id, patch }),
    remove: (id) => invoke('shop:delete', id),
    redeem: (itemId, requestId) => invoke('shop:redeem', { itemId, requestId }),
  },
  redemptions: {
    list: (opts) => invoke('redemptions:list', opts),
    markUsed: (id) => invoke('redemptions:mark-used', id),
    cancel: (id) => invoke('redemptions:cancel', id),
  },
  budget: {
    get: () => invoke('budget:get'),
    update: (patch) => invoke('budget:update', patch),
    summary: (now) => invoke('budget:summary', { now }),
  },
  integrity: {
    list: (opts) => invoke('integrity:list', opts),
    resolve: (id) => invoke('integrity:resolve', id),
  },
  samples: {
    applyRewards: () => invoke('samples:apply-rewards'),
  },
  app: {
    getVersion: () => invoke('app:get-version'),
  },
  editor: {
    open: () => invoke('editor:open'),
  },
  master: {
    getSchema: () => invoke('master:get-schema'),
    getDraft: () => invoke('master:get-draft'),
    getVersion: () => invoke('master:get-version'),
    validate: (draft) => invoke('master:validate', draft),
    diff: (draft) => invoke('master:diff', draft),
    simulate: (draft) => invoke('master:simulate', draft),
    apply: (draft, expectedVersion) => invoke('master:apply', { draft, expectedVersion }),
    batchDuplicate: (collection, rows, selectedIds) =>
      invoke('master:batch-duplicate', { collection, rows, selectedIds }),
    batchSetField: (collection, rows, selectedIds, field, value) =>
      invoke('master:batch-set-field', { collection, rows, selectedIds, field, value }),
    batchSetRewardMp: (collection, rows, selectedIds, mp) =>
      invoke('master:batch-set-reward-mp', { collection, rows, selectedIds, mp }),
    batchSetCategory: (collection, rows, selectedIds, category) =>
      invoke('master:batch-set-category', { collection, rows, selectedIds, category }),
    batchSetTargetCount: (rows, selectedIds, targetCount) =>
      invoke('master:batch-set-target-count', { rows, selectedIds, targetCount }),
    batchGenerateStagedAchievements: (spec) => invoke('master:batch-generate-staged-achievements', spec),
    exportJson: (draft) => invoke('master:export-json', draft),
    importJson: () => invoke('master:import-json'),
    exportCsv: (collection, rows) => invoke('master:export-csv', { collection, rows }),
    csvTemplate: (collection) => invoke('master:csv-template', { collection }),
    importCsv: (collection, currentRows) => invoke('master:import-csv', { collection, currentRows }),
  },
  on: (channel, callback) => on(channel, callback),
});
