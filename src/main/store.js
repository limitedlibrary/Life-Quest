'use strict';

const fs = require('fs');
const path = require('path');

const { createId } = require('./logic/id');
const { createDefaultState } = require('./logic/defaults');
const {
  computeQuestProgress,
  computeAchievementStatus,
  computeAllRelevantPeriods,
} = require('./logic/progress');

const CURRENT_SCHEMA_VERSION = 1;

// スキーマバージョンごとの移行関数。旧バージョンのデータを安全に最新構造へ変換する。
// 今後バージョンが上がった場合は、ここに移行関数を追加していく。
const migrations = {
  // 例: 2: (data) => { ...data, newField: 'default' },
};

function migrate(data) {
  let version = data.schemaVersion || 1;
  while (version < CURRENT_SCHEMA_VERSION) {
    const step = migrations[version + 1];
    if (!step) break;
    data = step(data);
    version += 1;
  }
  data.schemaVersion = CURRENT_SCHEMA_VERSION;
  return data;
}

class Store {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.filePath = path.join(dataDir, 'life-quest-data.json');
    this.backupPath = path.join(dataDir, 'life-quest-data.bak.json');
    this.data = null;
  }

  // --- 永続化 ---------------------------------------------------------

  load() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    if (!fs.existsSync(this.filePath)) {
      this.data = createDefaultState();
      this._writeToDisk();
      return this.data;
    }
    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      let parsed = JSON.parse(raw);
      parsed = migrate(parsed);
      this.data = parsed;
    } catch (err) {
      // 本体が壊れていた場合はバックアップから復旧を試みる
      if (fs.existsSync(this.backupPath)) {
        try {
          const raw = fs.readFileSync(this.backupPath, 'utf-8');
          this.data = migrate(JSON.parse(raw));
        } catch (err2) {
          this.data = createDefaultState();
        }
      } else {
        this.data = createDefaultState();
      }
    }
    // 起動時に一度、活動履歴を基準とした状態の整合性を取り直す
    this.reconcile(new Date());
    this._writeToDisk();
    return this.data;
  }

  _writeToDisk() {
    this.data.updatedAt = new Date().toISOString();
    const tmpPath = `${this.filePath}.tmp`;
    const json = JSON.stringify(this.data, null, 2);
    // 既存ファイルをバックアップしてから、一時ファイル経由で原子的に書き込む（破損防止）
    if (fs.existsSync(this.filePath)) {
      try {
        fs.copyFileSync(this.filePath, this.backupPath);
      } catch (err) {
        // バックアップに失敗しても保存自体は続行する
      }
    }
    fs.writeFileSync(tmpPath, json, 'utf-8');
    fs.renameSync(tmpPath, this.filePath);
  }

  save() {
    this._writeToDisk();
  }

  getState() {
    return this.data;
  }

  // --- 整合性の再計算 ---------------------------------------------------
  // 活動履歴（activityLogs）だけを根拠に、全クエスト・実績の状態を再計算する。
  // ログの追加・削除・編集のたびに呼び出す。
  reconcile(now) {
    const at = now ? new Date(now) : new Date();
    const logs = this.data.activityLogs;
    const questEvents = [];
    const achievementEvents = [];

    for (const achievement of this.data.achievements) {
      if (achievement.archived) continue;
      const status = computeAchievementStatus(achievement, logs);
      const idx = this.data.achievementUnlocks.findIndex((u) => u.achievementId === achievement.id);
      if (status.isUnlocked && idx === -1) {
        const unlock = {
          id: createId('unl'),
          achievementId: achievement.id,
          unlockedAt: at.toISOString(),
          progressAtUnlock: status.current,
        };
        this.data.achievementUnlocks.push(unlock);
        achievementEvents.push({ type: 'achievement-unlocked', achievement, unlock });
      } else if (!status.isUnlocked && idx !== -1) {
        this.data.achievementUnlocks.splice(idx, 1);
      }
    }

    for (const quest of this.data.quests) {
      if (quest.archived) continue;
      const existingKeys = this.data.questCompletions
        .filter((c) => c.questId === quest.id)
        .map((c) => c.periodKey);
      const periods = computeAllRelevantPeriods(quest, logs, at, existingKeys);
      for (const progress of periods) {
        const idx = this.data.questCompletions.findIndex(
          (c) => c.questId === quest.id && c.periodKey === progress.periodKey
        );
        if (progress.isCompleted && idx === -1) {
          const completion = {
            id: createId('cmp'),
            questId: quest.id,
            periodKey: progress.periodKey,
            completedAt: at.toISOString(),
          };
          this.data.questCompletions.push(completion);
          questEvents.push({ type: 'quest-completed', quest, completion, progress });
        } else if (!progress.isCompleted && idx !== -1) {
          this.data.questCompletions.splice(idx, 1);
        }
      }
    }

    return { questEvents, achievementEvents };
  }

  // --- 活動カウンター ---------------------------------------------------

  listActivities({ includeArchived = false } = {}) {
    return this.data.activities.filter((a) => includeArchived || !a.archived);
  }

  createActivity(input) {
    const activity = {
      id: createId('act'),
      name: input.name,
      description: input.description || '',
      category: input.category || '',
      icon: input.icon || '⭐',
      unit: input.unit || '回',
      incrementValue: Number(input.incrementValue) > 0 ? Number(input.incrementValue) : 1,
      showInWidget: input.showInWidget !== false,
      archived: false,
      createdAt: new Date().toISOString(),
    };
    this.data.activities.push(activity);
    this._writeToDisk();
    return activity;
  }

  updateActivity(id, patch) {
    const activity = this.data.activities.find((a) => a.id === id);
    if (!activity) throw new Error('activity not found');
    const allowed = ['name', 'description', 'category', 'icon', 'unit', 'incrementValue', 'showInWidget', 'archived'];
    for (const key of allowed) {
      if (key in patch) activity[key] = patch[key];
    }
    if (activity.incrementValue <= 0) activity.incrementValue = 1;
    this.reconcile(new Date());
    this._writeToDisk();
    return activity;
  }

  // 完全削除：このカウンターと、紐づくクエスト・実績・ログ・解除記録もすべて削除する
  deleteActivity(id) {
    this.data.activities = this.data.activities.filter((a) => a.id !== id);
    this.data.activityLogs = this.data.activityLogs.filter((l) => l.activityId !== id);

    const removedQuestIds = this.data.quests.filter((q) => q.activityId === id).map((q) => q.id);
    this.data.quests = this.data.quests.filter((q) => q.activityId !== id);
    this.data.questCompletions = this.data.questCompletions.filter((c) => !removedQuestIds.includes(c.questId));

    const removedAchievementIds = this.data.achievements.filter((a) => a.activityId === id).map((a) => a.id);
    this.data.achievements = this.data.achievements.filter((a) => a.activityId !== id);
    this.data.achievementUnlocks = this.data.achievementUnlocks.filter(
      (u) => !removedAchievementIds.includes(u.achievementId)
    );

    this._writeToDisk();
  }

  // --- 活動履歴（記録） ---------------------------------------------------

  listLogs({ activityId, start, end } = {}) {
    let logs = this.data.activityLogs;
    if (activityId) logs = logs.filter((l) => l.activityId === activityId);
    if (start) logs = logs.filter((l) => new Date(l.timestamp) >= new Date(start));
    if (end) logs = logs.filter((l) => new Date(l.timestamp) < new Date(end));
    return [...logs].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  }

  addLog({ activityId, amount, note, timestamp }) {
    const activity = this.data.activities.find((a) => a.id === activityId);
    if (!activity) throw new Error('activity not found');
    const log = {
      id: createId('log'),
      activityId,
      amount: Number(amount) > 0 ? Number(amount) : activity.incrementValue,
      note: note || '',
      timestamp: timestamp ? new Date(timestamp).toISOString() : new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    this.data.activityLogs.push(log);
    const events = this.reconcile(new Date());
    this._writeToDisk();
    return { log, ...events };
  }

  updateLog(id, patch) {
    const log = this.data.activityLogs.find((l) => l.id === id);
    if (!log) throw new Error('log not found');
    if ('amount' in patch && Number(patch.amount) > 0) log.amount = Number(patch.amount);
    if ('note' in patch) log.note = patch.note;
    if ('timestamp' in patch) log.timestamp = new Date(patch.timestamp).toISOString();
    const events = this.reconcile(new Date());
    this._writeToDisk();
    return { log, ...events };
  }

  removeLog(id) {
    const before = this.data.activityLogs.length;
    this.data.activityLogs = this.data.activityLogs.filter((l) => l.id !== id);
    const removed = this.data.activityLogs.length < before;
    const events = this.reconcile(new Date());
    this._writeToDisk();
    return { removed, ...events };
  }

  // --- クエスト ---------------------------------------------------

  listQuests({ includeArchived = false } = {}) {
    return this.data.quests.filter((q) => includeArchived || !q.archived);
  }

  listQuestsWithProgress({ includeArchived = false, now } = {}) {
    const at = now ? new Date(now) : new Date();
    return this.listQuests({ includeArchived }).map((quest) => ({
      quest,
      progress: computeQuestProgress(quest, this.data.activityLogs, at),
    }));
  }

  createQuest(input) {
    const quest = {
      id: createId('qst'),
      name: input.name,
      description: input.description || '',
      type: input.type,
      activityId: input.activityId,
      targetCount: Number(input.targetCount) > 0 ? Number(input.targetCount) : 1,
      startDate: input.startDate || null,
      endDate: input.endDate || null,
      icon: input.icon || '⚔️',
      archived: false,
      createdAt: new Date().toISOString(),
    };
    this.data.quests.push(quest);
    this.reconcile(new Date());
    this._writeToDisk();
    return quest;
  }

  updateQuest(id, patch) {
    const quest = this.data.quests.find((q) => q.id === id);
    if (!quest) throw new Error('quest not found');
    const allowed = ['name', 'description', 'type', 'activityId', 'targetCount', 'startDate', 'endDate', 'icon', 'archived'];
    for (const key of allowed) {
      if (key in patch) quest[key] = patch[key];
    }
    if (quest.targetCount <= 0) quest.targetCount = 1;
    this.reconcile(new Date());
    this._writeToDisk();
    return quest;
  }

  deleteQuest(id) {
    this.data.quests = this.data.quests.filter((q) => q.id !== id);
    this.data.questCompletions = this.data.questCompletions.filter((c) => c.questId !== id);
    this._writeToDisk();
  }

  // --- 実績 ---------------------------------------------------

  listAchievements({ includeArchived = false } = {}) {
    return this.data.achievements.filter((a) => includeArchived || !a.archived);
  }

  listAchievementsWithProgress({ includeArchived = false } = {}) {
    return this.listAchievements({ includeArchived }).map((achievement) => {
      const status = computeAchievementStatus(achievement, this.data.activityLogs);
      const unlock = this.data.achievementUnlocks.find((u) => u.achievementId === achievement.id) || null;
      return { achievement, status, unlock };
    });
  }

  createAchievement(input) {
    const achievement = {
      id: createId('ach'),
      name: input.name,
      description: input.description || '',
      icon: input.icon || '🏆',
      category: input.category || '',
      activityId: input.activityId,
      requiredCount: Number(input.requiredCount) > 0 ? Number(input.requiredCount) : 1,
      hideUntilUnlocked: input.hideUntilUnlocked !== false,
      archived: false,
      createdAt: new Date().toISOString(),
    };
    this.data.achievements.push(achievement);
    this.reconcile(new Date());
    this._writeToDisk();
    return achievement;
  }

  updateAchievement(id, patch) {
    const achievement = this.data.achievements.find((a) => a.id === id);
    if (!achievement) throw new Error('achievement not found');
    const allowed = ['name', 'description', 'icon', 'category', 'activityId', 'requiredCount', 'hideUntilUnlocked', 'archived'];
    for (const key of allowed) {
      if (key in patch) achievement[key] = patch[key];
    }
    if (achievement.requiredCount <= 0) achievement.requiredCount = 1;
    this.reconcile(new Date());
    this._writeToDisk();
    return achievement;
  }

  deleteAchievement(id) {
    this.data.achievements = this.data.achievements.filter((a) => a.id !== id);
    this.data.achievementUnlocks = this.data.achievementUnlocks.filter((u) => u.achievementId !== id);
    this._writeToDisk();
  }

  // --- 設定 ---------------------------------------------------

  getSettings() {
    return this.data.settings;
  }

  updateSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    this._writeToDisk();
    return this.data.settings;
  }

  // --- バックアップ・復元 ---------------------------------------------------

  exportBackup() {
    return JSON.stringify(this.data, null, 2);
  }

  importBackup(jsonText) {
    const parsed = JSON.parse(jsonText);
    const migrated = migrate(parsed);
    this.data = migrated;
    this.reconcile(new Date());
    this._writeToDisk();
    return this.data;
  }
}

module.exports = { Store, CURRENT_SCHEMA_VERSION, migrate };
