'use strict';

const fs = require('fs');
const path = require('path');

const { createId } = require('./logic/id');
const { createDefaultState, buildRewardSampleSpecs, createSampleShopItems } = require('./logic/defaults');
const {
  computeQuestProgress,
  computeAchievementStatus,
  computeAllRelevantPeriods,
  sumLogsInRange,
  sumLogsTotal,
} = require('./logic/progress');
const { computeMpSummary, sumMpInRewardItems } = require('./logic/mp');
const { computeBudgetSummary } = require('./logic/budget');
const { formatMonthKey, rangeFromPeriodKey } = require('./logic/periods');
const { validateMasterDraft } = require('./logic/validate');
const { diffMasterDraft } = require('./logic/masterDiff');

const CURRENT_SCHEMA_VERSION = 3;

function defaultRewardConfig() {
  return { enabled: false, receiveMode: 'manual', items: [] };
}

// Ver.0.2ではUI上はMPのみを編集させるが、将来の報酬種別追加に備えてitems配列構造を保つ。
function normalizeRewardConfig(input) {
  if (!input) return defaultRewardConfig();
  const items = Array.isArray(input.items)
    ? input.items
        .filter((i) => i && i.type && Number(i.amount) > 0)
        .map((i) => ({ type: i.type, amount: Number(i.amount) }))
    : [];
  return {
    enabled: !!input.enabled && items.length > 0,
    receiveMode: input.receiveMode === 'auto' ? 'auto' : 'manual',
    items,
  };
}

// スキーマバージョンごとの移行関数。旧バージョンのデータを安全に最新構造へ変換する。
// 今後バージョンが上がった場合は、ここに移行関数を追加していく。
const migrations = {
  // Ver.0.1 -> Ver.0.2: 報酬・MP・交換所・予算のデータ構造を追加する。
  // 既存の活動履歴・クエスト・実績・設定はそのまま維持し、報酬は既定で無効（未設定）のまま追加する。
  2: (data) => {
    data.mpTransactions = data.mpTransactions || [];
    data.rewardGrants = data.rewardGrants || [];
    data.rewardShopItems = data.rewardShopItems || [];
    data.redemptions = data.redemptions || [];
    data.integrityIssues = data.integrityIssues || [];
    data.rewardBudget = data.rewardBudget || {
      monthlyBudgetYen: 3000,
      mpToYenRate: 1,
      carryOverUnused: true,
    };
    for (const quest of data.quests || []) {
      if (!quest.reward) quest.reward = defaultRewardConfig();
    }
    for (const achievement of data.achievements || []) {
      if (!achievement.reward) achievement.reward = defaultRewardConfig();
    }
    if (data.settings && data.settings.fontScale == null) {
      data.settings.fontScale = 1;
    }
    return data;
  },

  // Ver.0.2 -> Ver.0.3: マスターデータ管理・エディター基盤を追加する。
  // 既存の活動・クエスト・実績・活動履歴・MP取引・報酬履歴はそのまま維持する。
  // 過去の達成記録・解除記録には、当時のルール（達成回数・対象活動）のスナップショットを
  // 付与する（移行時点では過去の正確な値が分からないため、現在の設定値で近似する。
  // 以後は常に正確なスナップショットが記録されるため、この近似が影響するのは
  // 移行前からの既存データのみ）。
  3: (data) => {
    data.masterVersion = data.masterVersion || 1;
    data.masterSnapshots = data.masterSnapshots || [];

    // null = 一度も達成条件を編集していない（Ver.0.1/0.2の挙動と同じく、制限なしに
    // 過去の期間を遡って達成扱いにできる）。移行前からの既存クエスト・実績は、
    // 移行時点では「まだ一度も編集されていない」ものとして扱う。
    for (const quest of data.quests || []) {
      if (!('ruleUpdatedAt' in quest)) quest.ruleUpdatedAt = null;
    }
    for (const achievement of data.achievements || []) {
      if (!('ruleUpdatedAt' in achievement)) achievement.ruleUpdatedAt = null;
    }

    const nowIso = new Date().toISOString();
    const questById = new Map((data.quests || []).map((q) => [q.id, q]));
    for (const completion of data.questCompletions || []) {
      if (completion.targetCountSnapshot != null && completion.periodStart) continue;
      const quest = questById.get(completion.questId);
      completion.activityIdSnapshot = quest ? quest.activityId : completion.activityIdSnapshot || null;
      completion.targetCountSnapshot = quest ? quest.targetCount : completion.targetCountSnapshot || 1;
      if (!completion.periodStart || !completion.periodEnd) {
        try {
          const range = rangeFromPeriodKey(quest ? quest.type : 'daily', completion.periodKey, quest);
          completion.periodStart = range.start.toISOString();
          completion.periodEnd = range.end.toISOString();
        } catch (err) {
          completion.periodStart = completion.periodStart || nowIso;
          completion.periodEnd = completion.periodEnd || nowIso;
        }
      }
    }

    const achievementById = new Map((data.achievements || []).map((a) => [a.id, a]));
    for (const unlock of data.achievementUnlocks || []) {
      if (unlock.requiredCountAtUnlock != null && unlock.activityIdAtUnlock) continue;
      const achievement = achievementById.get(unlock.achievementId);
      unlock.requiredCountAtUnlock = achievement ? achievement.requiredCount : unlock.requiredCountAtUnlock || 1;
      unlock.activityIdAtUnlock = achievement ? achievement.activityId : unlock.activityIdAtUnlock || null;
    }

    for (const redemption of data.redemptions || []) {
      if (!('requestId' in redemption)) redemption.requestId = null;
    }

    // 予算の変更履歴が無い場合は、現在の設定を「ずっと有効だった」とみなして1件だけ記録する。
    // これにより、移行直後に予算設定を変更しても、移行前からの過去の繰り越し計算には影響しない。
    if (!data.rewardBudgetHistory || data.rewardBudgetHistory.length === 0) {
      const budget = data.rewardBudget || { monthlyBudgetYen: 3000, mpToYenRate: 1, carryOverUnused: true };
      data.rewardBudgetHistory = [
        {
          effectiveMonthKey: '0001-01',
          monthlyBudgetYen: budget.monthlyBudgetYen,
          mpToYenRate: budget.mpToYenRate,
          carryOverUnused: budget.carryOverUnused,
        },
      ];
    }

    return data;
  },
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
      if ((parsed.schemaVersion || 1) < CURRENT_SCHEMA_VERSION) {
        // 退避（バックアップ）に失敗した場合は、データ移行そのものを中止する
        // （Ver.0.2で確認された不具合：バックアップ失敗時も移行が続行され、
        //   移行前の状態に戻す手段がないまま新しい構造で上書きされてしまっていた）。
        // 中止した場合は、以下のcatchブロックと同じ「本体破損時の復旧」経路に合流し、
        // 直前の自動バックアップ（.bak.json）からの復旧、またはそれも無ければ初期状態の生成を行う。
        this._writePreMigrationBackup(raw, parsed.schemaVersion || 1);
      }
      parsed = migrate(parsed);
      this.data = parsed;
    } catch (err) {
      // 本体が壊れていた場合、または移行前バックアップに失敗した場合は、
      // 直前の自動バックアップから復旧を試みる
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

  // バージョンアップでデータを移行する前に、移行前の生データをそのまま退避しておく。
  // 退避に失敗した場合は例外を投げ、呼び出し元（load）で移行自体を中止させる。
  _writePreMigrationBackup(raw, fromVersion) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(this.dataDir, `life-quest-data.v${fromVersion}.${stamp}.json`);
    fs.writeFileSync(backupPath, raw, 'utf-8');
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

  // マスターデータ（活動・クエスト・実績・報酬交換所・報酬予算の「定義」側）が変化するたびに
  // 呼ぶ。エディターが起動時に読み込んだマスターデータのバージョンと、現在のバージョンを比較
  // することで、個別編集画面とエディターの間での変更の競合（上書き）を検出できるようにする。
  _bumpMasterVersion() {
    this.data.masterVersion = (this.data.masterVersion || 1) + 1;
  }

  getMasterVersion() {
    return this.data.masterVersion || 1;
  }

  // --- マスターデータ：エディター用ドラフト・検証・反映 -----------------------------
  // エディターは必ずこのgetMasterDraft()で取得した複製（ドラフト）を編集し、ゲーム本体の
  // データには一切触れない。applyMasterDraft()を呼んで初めて、検証・バックアップ・反映が
  // 1つの不可分な操作として実行される（途中でエラーが起きた場合はライブデータは変更されない）。

  getMasterDraft() {
    return {
      version: this.getMasterVersion(),
      activities: JSON.parse(JSON.stringify(this.data.activities)),
      quests: JSON.parse(JSON.stringify(this.data.quests)),
      achievements: JSON.parse(JSON.stringify(this.data.achievements)),
      shopItems: JSON.parse(JSON.stringify(this.data.rewardShopItems)),
      rewardBudget: JSON.parse(JSON.stringify(this.data.rewardBudget)),
    };
  }

  validateMaster(draft) {
    return validateMasterDraft(draft);
  }

  // 現在のライブなマスターデータと指定したドラフトを比較する（反映前のプレビュー用）。
  diffMaster(draft) {
    return diffMasterDraft(
      {
        activities: this.data.activities,
        quests: this.data.quests,
        achievements: this.data.achievements,
        shopItems: this.data.rewardShopItems,
        rewardBudget: this.data.rewardBudget,
      },
      draft
    );
  }

  // 反映直前の全体バックアップ。書き込みに失敗した場合は例外をそのまま投げ、
  // applyMasterDraft()はまだ何もライブデータを変更していない時点で中断する
  // （Ver.0.2のバックアップ失敗時に移行が続行されてしまう不具合と同じ理由で、
  //   ここでも「バックアップが取れなければ反映しない」を徹底する）。
  _writeMasterBackup() {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(this.dataDir, `life-quest-master-backup.${stamp}.json`);
    fs.writeFileSync(backupPath, JSON.stringify(this.data, null, 2), 'utf-8');
    return backupPath;
  }

  // マスターデータを削除すると過去の履歴から参照が切れてしまう場合は、完全削除ではなく
  // 無効化（archived/enabled:false）にとどめる（過去の活動履歴・報酬の保護）。
  _isActivityReferencedInHistory(id) {
    return this.data.activityLogs.some((l) => l.activityId === id);
  }

  _isQuestReferencedInHistory(id) {
    return (
      this.data.questCompletions.some((c) => c.questId === id) ||
      this.data.rewardGrants.some((g) => g.sourceType === 'quest' && g.sourceId === id)
    );
  }

  _isAchievementReferencedInHistory(id) {
    return (
      this.data.achievementUnlocks.some((u) => u.achievementId === id) ||
      this.data.rewardGrants.some((g) => g.sourceType === 'achievement' && g.sourceId === id)
    );
  }

  _isShopItemReferencedInHistory(id) {
    return this.data.redemptions.some((r) => r.rewardItemId === id);
  }

  // エディターでの編集結果（ドラフト）を検証し、問題がなければ本体のマスターデータへ
  // 一括で反映する。expectedVersionはドラフトを読み込んだ時点のmasterVersion。
  // 反映時点の実際のバージョンと異なる場合は、エディター起動中に別の場所（個別編集画面や
  // 別のエディターのウィンドウ）でマスターデータが変更されたことを意味するため、
  // 反映せずに競合として返す（互いの変更を無言で上書きしない）。
  applyMasterDraft(draft, expectedVersion) {
    const currentVersion = this.getMasterVersion();
    if (expectedVersion != null && expectedVersion !== currentVersion) {
      return { ok: false, conflict: true, currentVersion };
    }

    const validation = validateMasterDraft(draft);
    if (!validation.valid) {
      return { ok: false, conflict: false, validation };
    }

    const diff = this.diffMaster(draft);

    // バックアップに失敗した場合、ここで例外が投げられて呼び出し元に伝わり、
    // 以降のライブデータ更新は一切行われない。
    const backupPath = this._writeMasterBackup();

    const snapshot = {
      id: createId('msnap'),
      version: currentVersion,
      appliedAt: new Date().toISOString(),
      data: {
        activities: this.data.activities,
        quests: this.data.quests,
        achievements: this.data.achievements,
        shopItems: this.data.rewardShopItems,
        rewardBudget: this.data.rewardBudget,
      },
    };

    const nowIso = new Date().toISOString();

    // --- 活動 ---
    const liveActivityById = new Map(this.data.activities.map((a) => [a.id, a]));
    const draftActivityIds = new Set((draft.activities || []).map((a) => a.id));
    const nextActivities = (draft.activities || []).map((row) => {
      const live = liveActivityById.get(row.id);
      return { ...row, createdAt: (live && live.createdAt) || row.createdAt || nowIso };
    });
    for (const [id, live] of liveActivityById) {
      if (draftActivityIds.has(id)) continue;
      if (this._isActivityReferencedInHistory(id)) nextActivities.push({ ...live, archived: true });
    }

    // --- クエスト ---
    const QUEST_RULE_FIELDS = ['type', 'activityId', 'targetCount', 'startDate', 'endDate'];
    const liveQuestById = new Map(this.data.quests.map((q) => [q.id, q]));
    const draftQuestIds = new Set((draft.quests || []).map((q) => q.id));
    const nextQuests = (draft.quests || []).map((row) => {
      const live = liveQuestById.get(row.id);
      const reward = normalizeRewardConfig(row.reward);
      if (!live) {
        return { ...row, reward, createdAt: row.createdAt || nowIso, ruleUpdatedAt: row.ruleUpdatedAt !== undefined ? row.ruleUpdatedAt : null };
      }
      const ruleChanged = QUEST_RULE_FIELDS.some((key) => row[key] !== live[key]);
      return { ...row, reward, createdAt: live.createdAt, ruleUpdatedAt: ruleChanged ? nowIso : live.ruleUpdatedAt };
    });
    for (const [id, live] of liveQuestById) {
      if (draftQuestIds.has(id)) continue;
      if (this._isQuestReferencedInHistory(id)) nextQuests.push({ ...live, archived: true });
    }

    // --- 実績 ---
    const ACHIEVEMENT_RULE_FIELDS = ['activityId', 'requiredCount'];
    const liveAchievementById = new Map(this.data.achievements.map((a) => [a.id, a]));
    const draftAchievementIds = new Set((draft.achievements || []).map((a) => a.id));
    const nextAchievements = (draft.achievements || []).map((row) => {
      const live = liveAchievementById.get(row.id);
      const reward = normalizeRewardConfig(row.reward);
      if (!live) {
        return { ...row, reward, createdAt: row.createdAt || nowIso, ruleUpdatedAt: row.ruleUpdatedAt !== undefined ? row.ruleUpdatedAt : null };
      }
      const ruleChanged = ACHIEVEMENT_RULE_FIELDS.some((key) => row[key] !== live[key]);
      return { ...row, reward, createdAt: live.createdAt, ruleUpdatedAt: ruleChanged ? nowIso : live.ruleUpdatedAt };
    });
    for (const [id, live] of liveAchievementById) {
      if (draftAchievementIds.has(id)) continue;
      if (this._isAchievementReferencedInHistory(id)) nextAchievements.push({ ...live, archived: true });
    }

    // --- 報酬交換所 ---
    const liveShopItemById = new Map(this.data.rewardShopItems.map((i) => [i.id, i]));
    const draftShopItemIds = new Set((draft.shopItems || []).map((i) => i.id));
    const nextShopItems = (draft.shopItems || []).map((row) => {
      const live = liveShopItemById.get(row.id);
      return { ...row, createdAt: (live && live.createdAt) || row.createdAt || nowIso, updatedAt: nowIso };
    });
    for (const [id, live] of liveShopItemById) {
      if (draftShopItemIds.has(id)) continue;
      if (this._isShopItemReferencedInHistory(id)) nextShopItems.push({ ...live, enabled: false });
    }

    // --- 報酬予算（今月以降に適用。過去の繰り越し計算はrewardBudgetHistoryで保護される） ---
    const monthKey = formatMonthKey(new Date());
    const nextBudget = { ...this.data.rewardBudget, ...(draft.rewardBudget || {}) };
    if (nextBudget.monthlyBudgetYen < 0) nextBudget.monthlyBudgetYen = 0;
    if (nextBudget.mpToYenRate <= 0) nextBudget.mpToYenRate = 1;
    const historyEntry = {
      effectiveMonthKey: monthKey,
      monthlyBudgetYen: nextBudget.monthlyBudgetYen,
      mpToYenRate: nextBudget.mpToYenRate,
      carryOverUnused: nextBudget.carryOverUnused,
    };
    const existingHistoryEntry = this.data.rewardBudgetHistory.find((h) => h.effectiveMonthKey === monthKey);
    if (existingHistoryEntry) {
      Object.assign(existingHistoryEntry, historyEntry);
    } else {
      this.data.rewardBudgetHistory.push(historyEntry);
    }

    this.data.masterSnapshots.push(snapshot);
    if (this.data.masterSnapshots.length > 20) {
      this.data.masterSnapshots.splice(0, this.data.masterSnapshots.length - 20);
    }

    this.data.activities = nextActivities;
    this.data.quests = nextQuests;
    this.data.achievements = nextAchievements;
    this.data.rewardShopItems = nextShopItems;
    this.data.rewardBudget = nextBudget;

    this._bumpMasterVersion();
    this.reconcile(new Date());
    this._writeToDisk();

    return { ok: true, conflict: false, diff, backupPath, newVersion: this.getMasterVersion() };
  }

  // --- 整合性の再計算 ---------------------------------------------------
  // 活動履歴（activityLogs）だけを根拠に、全クエスト・実績の状態を再計算する。
  // ログの追加・削除・編集のたびに呼び出す。
  reconcile(now) {
    const at = now ? new Date(now) : new Date();
    const logs = this.data.activityLogs;
    const questEvents = [];
    const achievementEvents = [];
    const rewardEvents = [];

    // --- 実績 ---------------------------------------------------
    for (const achievement of this.data.achievements) {
      if (achievement.archived) continue;
      const idx = this.data.achievementUnlocks.findIndex((u) => u.achievementId === achievement.id);
      if (idx !== -1) {
        // 既に解除済み：解除した時点のルール（対象活動・必要回数）のスナップショットを使って、
        // まだ条件を満たしているかどうかだけを再確認する。実績の設定を後から変更しても、
        // この再確認には一切影響しない（ルール変更によって過去の解除・報酬が遡って
        // 取り消されることを防ぐ）。活動履歴の編集・削除（誤記録の取り消しなど）は、
        // このスナップショット活動の合計が変わることで正しく反映される。
        const unlock = this.data.achievementUnlocks[idx];
        const current = sumLogsTotal(logs, unlock.activityIdAtUnlock);
        if (current < unlock.requiredCountAtUnlock) {
          this.data.achievementUnlocks.splice(idx, 1);
          this._revokeGrant('achievement', achievement.id, null, at);
        }
        continue;
      }
      // 未解除：まだ一度も確定していないため、現在（最新）のルールで新規解除を判定する。
      const status = computeAchievementStatus(achievement, logs);
      if (status.isUnlocked) {
        const unlock = {
          id: createId('unl'),
          achievementId: achievement.id,
          unlockedAt: at.toISOString(),
          progressAtUnlock: status.current,
          requiredCountAtUnlock: achievement.requiredCount,
          activityIdAtUnlock: achievement.activityId,
        };
        this.data.achievementUnlocks.push(unlock);
        achievementEvents.push({ type: 'achievement-unlocked', achievement, unlock });
        const grantEvent = this._grantReward('achievement', achievement.id, null, achievement.reward, at);
        if (grantEvent) rewardEvents.push(grantEvent);
      }
    }

    // --- クエスト ---------------------------------------------------
    for (const quest of this.data.quests) {
      if (quest.archived) continue;

      // 既存の達成記録：それぞれの達成時点のルール（対象活動・達成回数・対象期間）の
      // スナップショットを使って、まだ条件を満たしているかどうかだけを再確認する。
      // クエストの設定を後から変更しても、この再確認には一切影響しない。
      const existingCompletions = this.data.questCompletions.filter((c) => c.questId === quest.id);
      for (const completion of existingCompletions) {
        const current = sumLogsInRange(
          logs,
          completion.activityIdSnapshot,
          new Date(completion.periodStart),
          new Date(completion.periodEnd)
        );
        if (current < completion.targetCountSnapshot) {
          const removeIdx = this.data.questCompletions.findIndex((c) => c.id === completion.id);
          if (removeIdx !== -1) this.data.questCompletions.splice(removeIdx, 1);
          this._revokeGrant('quest', quest.id, completion.periodKey, at);
        }
      }

      // 新規達成の判定：現在（最新）のルールを使うが、既に終わってしまった過去の期間を
      // ルール変更（達成回数を下げるなど）によって遡って達成扱いにはしない
      // （クエストの条件変更は、原則として次回の対象期間から適用する）。
      const stillExistingKeys = this.data.questCompletions
        .filter((c) => c.questId === quest.id)
        .map((c) => c.periodKey);
      const periods = computeAllRelevantPeriods(quest, logs, at, stillExistingKeys);
      // ruleUpdatedAt が設定されているのは「達成条件を一度でも編集したことがある」クエストのみ
      // （新規作成時や移行直後は null）。一度も編集されていなければ、Ver.0.1/0.2と同じく
      // 制限なしに過去の期間を（バックデートしたログ記録などで）遡って達成扱いにできる。
      const ruleUpdatedAtMs = quest.ruleUpdatedAt ? new Date(quest.ruleUpdatedAt).getTime() : null;
      for (const progress of periods) {
        if (stillExistingKeys.includes(progress.periodKey)) continue;
        if (!progress.isCompleted) continue;
        if (ruleUpdatedAtMs != null && new Date(progress.periodEnd).getTime() <= ruleUpdatedAtMs) continue;
        const completion = {
          id: createId('cmp'),
          questId: quest.id,
          periodKey: progress.periodKey,
          completedAt: at.toISOString(),
          targetCountSnapshot: quest.targetCount,
          activityIdSnapshot: quest.activityId,
          periodStart: progress.periodStart,
          periodEnd: progress.periodEnd,
        };
        this.data.questCompletions.push(completion);
        questEvents.push({ type: 'quest-completed', quest, completion, progress });
        const grantEvent = this._grantReward('quest', quest.id, progress.periodKey, quest.reward, at);
        if (grantEvent) rewardEvents.push(grantEvent);
      }
    }

    return { questEvents, achievementEvents, rewardEvents };
  }

  // --- 報酬の自動付与・取り消し ---------------------------------------------------
  // クエスト達成・実績解除のたびに呼ばれる。同じ(sourceType, sourceId, periodKey)に対して
  // 有効な（pending/claimed の）グラントが既に存在する場合は、二重付与しない。
  _grantReward(sourceType, sourceId, periodKey, rewardConfig, now) {
    if (!rewardConfig || !rewardConfig.enabled) return null;
    const items = (rewardConfig.items || []).filter((i) => Number(i.amount) > 0);
    if (items.length === 0) return null;

    const hasActiveGrant = this.data.rewardGrants.some(
      (g) =>
        g.sourceType === sourceType &&
        g.sourceId === sourceId &&
        g.periodKey === periodKey &&
        (g.status === 'pending' || g.status === 'claimed')
    );
    if (hasActiveGrant) return null;

    const grant = {
      id: createId('grt'),
      sourceType,
      sourceId,
      periodKey,
      rewards: items.map((i) => ({ type: i.type, amount: Number(i.amount) })),
      receiveMode: rewardConfig.receiveMode === 'auto' ? 'auto' : 'manual',
      status: 'pending',
      grantedAt: now.toISOString(),
      claimedAt: null,
      revokedAt: null,
    };
    this.data.rewardGrants.push(grant);

    if (grant.receiveMode === 'auto') {
      this._claimGrant(grant, now);
      return { type: 'reward-claimed', grant, auto: true };
    }
    return { type: 'reward-granted', grant };
  }

  // claimed 状態への遷移とMP付与取引を同時に行う（手動受け取り・自動受け取り共通）
  _claimGrant(grant, now) {
    grant.status = 'claimed';
    grant.claimedAt = (now || new Date()).toISOString();
    const mpAmount = sumMpInRewardItems(grant.rewards);
    if (mpAmount > 0) {
      this._addMpTransaction({
        type: grant.sourceType === 'quest' ? 'quest-reward' : 'achievement-reward',
        amount: mpAmount,
        reason: this._describeGrant(grant),
        questId: grant.sourceType === 'quest' ? grant.sourceId : null,
        achievementId: grant.sourceType === 'achievement' ? grant.sourceId : null,
        timestamp: grant.claimedAt,
      });
    }
  }

  _describeGrant(grant) {
    if (grant.sourceType === 'quest') {
      const quest = this.data.quests.find((q) => q.id === grant.sourceId);
      return `クエスト報酬: ${quest ? quest.name : '(削除済みクエスト)'}`;
    }
    const achievement = this.data.achievements.find((a) => a.id === grant.sourceId);
    return `実績報酬: ${achievement ? achievement.name : '(削除済み実績)'}`;
  }

  // 活動履歴の修正などで達成条件を満たさなくなった場合に呼ばれる。
  // pending（未受け取り）なら単に無効化する。claimed（受け取り済み）なら、
  // 所持MPが足りていれば取り消し取引を記録して revoked にする。
  // 既に使い切っていて取り消せない場合はマイナスにせず、整合性エラーとして記録する。
  _revokeGrant(sourceType, sourceId, periodKey, now) {
    const grant = this.data.rewardGrants.find(
      (g) =>
        g.sourceType === sourceType &&
        g.sourceId === sourceId &&
        g.periodKey === periodKey &&
        (g.status === 'pending' || g.status === 'claimed')
    );
    if (!grant) return;

    if (grant.status === 'pending') {
      grant.status = 'revoked';
      grant.revokedAt = (now || new Date()).toISOString();
      return;
    }

    const mpAmount = sumMpInRewardItems(grant.rewards);
    if (mpAmount === 0) {
      grant.status = 'revoked';
      grant.revokedAt = (now || new Date()).toISOString();
      return;
    }

    const summary = computeMpSummary(this.data.mpTransactions);
    if (summary.balance >= mpAmount) {
      this._addMpTransaction({
        type: 'reward-revoke',
        amount: -mpAmount,
        reason: `報酬取り消し: ${this._describeGrant(grant)}`,
        questId: grant.sourceType === 'quest' ? grant.sourceId : null,
        achievementId: grant.sourceType === 'achievement' ? grant.sourceId : null,
        timestamp: (now || new Date()).toISOString(),
      });
      grant.status = 'revoked';
      grant.revokedAt = (now || new Date()).toISOString();
    } else {
      this.data.integrityIssues.push({
        id: createId('iss'),
        type: 'reward-revoke-insufficient-balance',
        grantId: grant.id,
        amountNeeded: mpAmount,
        currentBalance: summary.balance,
        message: `「${this._describeGrant(grant)}」の報酬(${mpAmount}MP)を取り消したいのですが、所持MPが不足しているため自動では取り消せませんでした。内容を確認し、必要であれば手動調整してください。`,
        createdAt: (now || new Date()).toISOString(),
        resolvedAt: null,
      });
      // grant は claimed のまま維持する（使用済み報酬や所持MPを無理に書き換えない）
    }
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
    this._bumpMasterVersion();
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
    this._bumpMasterVersion();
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
    this.data.rewardGrants = this.data.rewardGrants.filter((g) => {
      if (g.status !== 'pending') return true; // claimed/revoked はMP取引の根拠として残す
      if (g.sourceType === 'quest' && removedQuestIds.includes(g.sourceId)) return false;
      if (g.sourceType === 'achievement' && removedAchievementIds.includes(g.sourceId)) return false;
      return true;
    });

    this._bumpMasterVersion();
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
    const nowIso = new Date().toISOString();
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
      reward: normalizeRewardConfig(input.reward),
      createdAt: nowIso,
      // null = 一度も達成条件を編集していない（制限なしに過去の期間を遡って達成扱いにできる）。
      // updateQuest() で達成条件（type/activityId/targetCount/startDate/endDate）を
      // 変更した時点で初めて値が入り、それ以降は既に終わった期間を新しい条件で
      // 遡って達成扱いにしないための基準時刻として使われる。
      ruleUpdatedAt: null,
    };
    this.data.quests.push(quest);
    this._bumpMasterVersion();
    this.reconcile(new Date());
    this._writeToDisk();
    return quest;
  }

  // 達成条件（対象活動・達成回数・種別・期間）を変える編集は、"ruleUpdatedAt" を更新する。
  // これにより reconcile() は「既に終わった過去の期間」をこの変更によって遡って
  // 達成扱いにしない（原則として、条件変更は次回の対象期間から適用される）。
  updateQuest(id, patch) {
    const quest = this.data.quests.find((q) => q.id === id);
    if (!quest) throw new Error('quest not found');
    const allowed = ['name', 'description', 'type', 'activityId', 'targetCount', 'startDate', 'endDate', 'icon', 'archived'];
    const ruleFields = ['type', 'activityId', 'targetCount', 'startDate', 'endDate'];
    let ruleChanged = false;
    for (const key of allowed) {
      if (key in patch && patch[key] !== quest[key]) {
        if (ruleFields.includes(key)) ruleChanged = true;
        quest[key] = patch[key];
      }
    }
    if ('reward' in patch) quest.reward = normalizeRewardConfig(patch.reward);
    if (quest.targetCount <= 0) quest.targetCount = 1;
    if (ruleChanged) quest.ruleUpdatedAt = new Date().toISOString();
    this._bumpMasterVersion();
    this.reconcile(new Date());
    this._writeToDisk();
    return quest;
  }

  deleteQuest(id) {
    this.data.quests = this.data.quests.filter((q) => q.id !== id);
    this.data.questCompletions = this.data.questCompletions.filter((c) => c.questId !== id);
    // 未受け取り（pending）の報酬グラントのみ削除する。claimed（受け取り済み）はMP取引の根拠として残す。
    this.data.rewardGrants = this.data.rewardGrants.filter(
      (g) => !(g.sourceType === 'quest' && g.sourceId === id && g.status === 'pending')
    );
    this._bumpMasterVersion();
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
    const nowIso = new Date().toISOString();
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
      reward: normalizeRewardConfig(input.reward),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    };
    this.data.achievements.push(achievement);
    this._bumpMasterVersion();
    this.reconcile(new Date());
    this._writeToDisk();
    return achievement;
  }

  // 解除条件（対象活動・必要回数）を変える編集は、既に解除済みの実績には影響しない
  // （reconcile() が解除時点のルールのスナップショットだけを見て判定するため）。
  // 未解除の実績には、次にreconcile()が走った時点から新しい条件がそのまま適用される。
  updateAchievement(id, patch) {
    const achievement = this.data.achievements.find((a) => a.id === id);
    if (!achievement) throw new Error('achievement not found');
    const allowed = ['name', 'description', 'icon', 'category', 'activityId', 'requiredCount', 'hideUntilUnlocked', 'archived'];
    const ruleFields = ['activityId', 'requiredCount'];
    let ruleChanged = false;
    for (const key of allowed) {
      if (key in patch && patch[key] !== achievement[key]) {
        if (ruleFields.includes(key)) ruleChanged = true;
        achievement[key] = patch[key];
      }
    }
    if ('reward' in patch) achievement.reward = normalizeRewardConfig(patch.reward);
    if (achievement.requiredCount <= 0) achievement.requiredCount = 1;
    if (ruleChanged) achievement.ruleUpdatedAt = new Date().toISOString();
    this._bumpMasterVersion();
    this.reconcile(new Date());
    this._writeToDisk();
    return achievement;
  }

  deleteAchievement(id) {
    this.data.achievements = this.data.achievements.filter((a) => a.id !== id);
    this.data.achievementUnlocks = this.data.achievementUnlocks.filter((u) => u.achievementId !== id);
    this.data.rewardGrants = this.data.rewardGrants.filter(
      (g) => !(g.sourceType === 'achievement' && g.sourceId === id && g.status === 'pending')
    );
    this._bumpMasterVersion();
    this._writeToDisk();
  }

  // --- MP（ミッションポイント） ---------------------------------------------------

  _addMpTransaction({ type, amount, reason, questId = null, achievementId = null, redemptionId = null, timestamp }) {
    const tx = {
      id: createId('mpt'),
      timestamp: timestamp || new Date().toISOString(),
      type,
      amount,
      reason: reason || '',
      questId,
      achievementId,
      redemptionId,
    };
    this.data.mpTransactions.push(tx);
    return tx;
  }

  getMpSummary() {
    return computeMpSummary(this.data.mpTransactions);
  }

  listMpTransactions({ limit } = {}) {
    const sorted = [...this.data.mpTransactions].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    return limit ? sorted.slice(0, limit) : sorted;
  }

  // 整合性の問題が起きた場合などに、利用者が自分でMPを調整できるようにする手動調整。
  // マイナス方向の調整で所持MPが負にならないことを保証する。
  adjustMp({ amount, reason }) {
    const value = Number(amount);
    if (!Number.isFinite(value) || value === 0) throw new Error('amount must be a non-zero number');
    if (value < 0) {
      const summary = computeMpSummary(this.data.mpTransactions);
      if (summary.balance + value < 0) {
        throw new Error('所持MPが不足しているため、この量を減らすことはできません');
      }
    }
    const tx = this._addMpTransaction({ type: 'manual-adjustment', amount: value, reason: reason || '手動調整' });
    this._writeToDisk();
    return tx;
  }

  // --- 報酬の受け取り ---------------------------------------------------

  listRewardGrants({ status } = {}) {
    let grants = this.data.rewardGrants;
    if (status) grants = grants.filter((g) => g.status === status);
    return [...grants].sort((a, b) => new Date(b.grantedAt) - new Date(a.grantedAt));
  }

  claimReward(grantId) {
    const grant = this.data.rewardGrants.find((g) => g.id === grantId);
    if (!grant) throw new Error('reward grant not found');
    if (grant.status !== 'pending') {
      // 連続クリックなどで二重に呼ばれても安全なよう、既に処理済みならそのまま返す
      return grant;
    }
    this._claimGrant(grant, new Date());
    this._writeToDisk();
    return grant;
  }

  claimAllRewards() {
    const pending = this.data.rewardGrants.filter((g) => g.status === 'pending');
    const now = new Date();
    for (const grant of pending) {
      this._claimGrant(grant, now);
    }
    this._writeToDisk();
    return pending;
  }

  // --- 報酬交換所 ---------------------------------------------------

  listShopItems({ includeDisabled = true } = {}) {
    return this.data.rewardShopItems.filter((i) => includeDisabled || i.enabled);
  }

  createShopItem(input) {
    const item = {
      id: createId('shp'),
      name: input.name,
      description: input.description || '',
      icon: input.icon || '🎁',
      category: input.category || '',
      costMp: Number(input.costMp) > 0 ? Number(input.costMp) : 1,
      rewardType: ['money', 'time', 'free'].includes(input.rewardType) ? input.rewardType : 'free',
      moneyAmount: Number(input.moneyAmount) > 0 ? Number(input.moneyAmount) : 0,
      timeActivityName: input.timeActivityName || '',
      timeMinutes: Number(input.timeMinutes) > 0 ? Number(input.timeMinutes) : 0,
      redemptionLimit: input.redemptionLimit != null && Number(input.redemptionLimit) > 0 ? Number(input.redemptionLimit) : null,
      enabled: input.enabled !== false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.data.rewardShopItems.push(item);
    this._bumpMasterVersion();
    this._writeToDisk();
    return item;
  }

  updateShopItem(id, patch) {
    const item = this.data.rewardShopItems.find((i) => i.id === id);
    if (!item) throw new Error('shop item not found');
    const allowed = [
      'name', 'description', 'icon', 'category', 'costMp', 'rewardType',
      'moneyAmount', 'timeActivityName', 'timeMinutes', 'redemptionLimit', 'enabled',
    ];
    for (const key of allowed) {
      if (key in patch) item[key] = patch[key];
    }
    if (item.costMp <= 0) item.costMp = 1;
    item.updatedAt = new Date().toISOString();
    this._bumpMasterVersion();
    this._writeToDisk();
    return item;
  }

  deleteShopItem(id) {
    this.data.rewardShopItems = this.data.rewardShopItems.filter((i) => i.id !== id);
    this._bumpMasterVersion();
    this._writeToDisk();
  }

  // 報酬を交換する。MP不足・予算不足・交換回数上限は、ここで同期的に検証する
  // （IPCハンドラは1件ずつ順番に処理されるため、連続クリックでも二重消費は起きない）。
  // requestId：呼び出し側（UI）が交換要求ごとに1つ生成するトークン。ボタンの連続クリックや
  // 通信の再送などで同じ要求が複数回届いた場合でも、2回目以降は新たに交換・MP消費を行わず、
  // 最初に作られた交換記録をそのまま返す（要求そのものの重複を検出する仕組み）。
  redeemShopItem(itemId, requestId) {
    if (requestId) {
      const existing = this.data.redemptions.find((r) => r.requestId === requestId);
      if (existing) return existing;
    }

    const item = this.data.rewardShopItems.find((i) => i.id === itemId);
    if (!item) throw new Error('reward item not found');
    if (!item.enabled) throw new Error('この報酬は現在無効化されています');

    if (item.redemptionLimit != null) {
      const usedCount = this.data.redemptions.filter(
        (r) => r.rewardItemId === itemId && r.status !== 'cancelled'
      ).length;
      if (usedCount >= item.redemptionLimit) throw new Error('この報酬は交換回数の上限に達しています');
    }

    const mpSummary = computeMpSummary(this.data.mpTransactions);
    if (mpSummary.balance < item.costMp) throw new Error('所持MPが不足しています');

    let budgetPeriodKey = null;
    const now = new Date();
    if (item.rewardType === 'money') {
      const summary = computeBudgetSummary(this.data.rewardBudget, this.data.redemptions, now, this.data.rewardBudgetHistory);
      if (summary.remaining < item.moneyAmount) throw new Error('今月の報酬予算が不足しています');
      budgetPeriodKey = summary.monthKey;
    }

    const redemption = {
      id: createId('rdm'),
      requestId: requestId || null,
      rewardItemId: item.id,
      rewardNameSnapshot: item.name,
      rewardIconSnapshot: item.icon,
      costMpSnapshot: item.costMp,
      rewardTypeSnapshot: item.rewardType,
      moneyAmountSnapshot: item.rewardType === 'money' ? item.moneyAmount : null,
      timeActivityNameSnapshot: item.rewardType === 'time' ? item.timeActivityName : null,
      timeMinutesSnapshot: item.rewardType === 'time' ? item.timeMinutes : null,
      freeTextSnapshot: item.rewardType === 'free' ? item.description || item.name : null,
      redeemedAt: now.toISOString(),
      status: 'active',
      usedAt: null,
      cancelledAt: null,
      budgetPeriodKey,
    };
    this.data.redemptions.push(redemption);
    this._addMpTransaction({
      type: 'redemption',
      amount: -item.costMp,
      reason: `報酬交換: ${item.name}`,
      redemptionId: redemption.id,
      timestamp: redemption.redeemedAt,
    });
    this._writeToDisk();
    return redemption;
  }

  // --- 所持報酬（交換履歴） ---------------------------------------------------

  listRedemptions({ status } = {}) {
    let list = this.data.redemptions;
    if (status) list = list.filter((r) => r.status === status);
    return [...list].sort((a, b) => new Date(b.redeemedAt) - new Date(a.redeemedAt));
  }

  markRedemptionUsed(id) {
    const redemption = this.data.redemptions.find((r) => r.id === id);
    if (!redemption) throw new Error('redemption not found');
    if (redemption.status !== 'active') {
      return redemption; // 連続クリック対策：既に使用済み/キャンセル済みなら何もしない
    }
    redemption.status = 'used';
    redemption.usedAt = new Date().toISOString();
    this._writeToDisk();
    return redemption;
  }

  // 未使用の交換をキャンセルし、消費したMP（と確保していた予算）を返還する。使用済みはキャンセル不可。
  cancelRedemption(id) {
    const redemption = this.data.redemptions.find((r) => r.id === id);
    if (!redemption) throw new Error('redemption not found');
    if (redemption.status === 'used') throw new Error('使用済みの報酬はキャンセルできません');
    if (redemption.status === 'cancelled') {
      return redemption; // 連続クリック対策
    }
    redemption.status = 'cancelled';
    redemption.cancelledAt = new Date().toISOString();
    this._addMpTransaction({
      type: 'redemption-cancel',
      amount: redemption.costMpSnapshot,
      reason: `交換キャンセル: ${redemption.rewardNameSnapshot}`,
      redemptionId: redemption.id,
      timestamp: redemption.cancelledAt,
    });
    this._writeToDisk();
    return redemption;
  }

  // --- 金銭報酬の予算 ---------------------------------------------------

  getRewardBudgetConfig() {
    return this.data.rewardBudget;
  }

  // 予算設定の変更は「今月以降」に適用する。過去の月は、その月の時点で有効だった設定
  // （rewardBudgetHistory）を使って計算されるため、今変更しても過去の繰り越し額は変わらない。
  updateRewardBudgetConfig(patch) {
    const allowed = ['monthlyBudgetYen', 'mpToYenRate', 'carryOverUnused'];
    for (const key of allowed) {
      if (key in patch) this.data.rewardBudget[key] = patch[key];
    }
    if (this.data.rewardBudget.monthlyBudgetYen < 0) this.data.rewardBudget.monthlyBudgetYen = 0;
    if (this.data.rewardBudget.mpToYenRate <= 0) this.data.rewardBudget.mpToYenRate = 1;

    const monthKey = formatMonthKey(new Date());
    const current = this.data.rewardBudgetHistory.find((h) => h.effectiveMonthKey === monthKey);
    const entry = {
      effectiveMonthKey: monthKey,
      monthlyBudgetYen: this.data.rewardBudget.monthlyBudgetYen,
      mpToYenRate: this.data.rewardBudget.mpToYenRate,
      carryOverUnused: this.data.rewardBudget.carryOverUnused,
    };
    if (current) {
      Object.assign(current, entry);
    } else {
      this.data.rewardBudgetHistory.push(entry);
    }
    this._bumpMasterVersion();
    this._writeToDisk();
    return this.data.rewardBudget;
  }

  getBudgetSummary(now) {
    return computeBudgetSummary(
      this.data.rewardBudget,
      this.data.redemptions,
      now ? new Date(now) : new Date(),
      this.data.rewardBudgetHistory
    );
  }

  // --- 整合性エラー ---------------------------------------------------

  listIntegrityIssues({ includeResolved = false } = {}) {
    return this.data.integrityIssues.filter((i) => includeResolved || !i.resolvedAt);
  }

  resolveIntegrityIssue(id) {
    const issue = this.data.integrityIssues.find((i) => i.id === id);
    if (!issue) throw new Error('issue not found');
    issue.resolvedAt = new Date().toISOString();
    this._writeToDisk();
    return issue;
  }

  // --- Ver.0.2 サンプル報酬の追加（既存データを上書きしない、ユーザーが任意で実行） ---------------------------------------------------

  applyRewardSamples() {
    const result = { questsUpdated: [], achievementsUpdated: [], shopItemsAdded: [] };

    for (const spec of buildRewardSampleSpecs()) {
      if (spec.kind === 'quest') {
        const quest = this.data.quests.find((q) => q.name === spec.name && !q.reward.enabled);
        if (quest) {
          quest.reward = normalizeRewardConfig({ enabled: true, receiveMode: 'manual', items: [{ type: 'mp', amount: spec.mp }] });
          result.questsUpdated.push(quest.name);
        }
      } else if (spec.kind === 'achievement') {
        const achievement = this.data.achievements.find((a) => a.name === spec.name && !a.reward.enabled);
        if (achievement) {
          achievement.reward = normalizeRewardConfig({ enabled: true, receiveMode: 'manual', items: [{ type: 'mp', amount: spec.mp }] });
          result.achievementsUpdated.push(achievement.name);
        }
      }
    }

    for (const sample of createSampleShopItems()) {
      const exists = this.data.rewardShopItems.some((i) => i.name === sample.name);
      if (exists) continue;
      const item = this.createShopItem(sample);
      result.shopItemsAdded.push(item.name);
    }

    if (result.questsUpdated.length > 0 || result.achievementsUpdated.length > 0) {
      this._bumpMasterVersion();
    }
    this.reconcile(new Date());
    this._writeToDisk();
    return result;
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
