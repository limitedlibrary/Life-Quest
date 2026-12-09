'use strict';

// Electron に依存しない、プレーンな Node で実行できるロジック単体テスト。
// 実行: node tests/run-all.js
// 検証対象: 期間計算、クエスト/実績の進捗計算、ストアの永続化・取り消し・バックアップ復元。
// Electron の GUI（ウィジェット操作・トレイ・実際のWindows exe）はこのテストの対象外。README に明記する。

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const periods = require('../src/main/logic/periods');
const progress = require('../src/main/logic/progress');
const budgetLogic = require('../src/main/logic/budget');
const { Store, migrate } = require('../src/main/store');
const { validateMasterDraft } = require('../src/main/logic/validate');
const batchOps = require('../src/main/logic/batchOps');
const importExport = require('../src/main/logic/importExport');
const { simulateBalance } = require('../src/main/logic/simulation');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok - ${name}`);
  } catch (err) {
    console.error(`  FAIL - ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('periods.js');
test('startOfWeek は月曜日を返す', () => {
  const sunday = new Date(2026, 11, 6); // 2026-12-06 is Sunday
  const monday = periods.startOfWeek(sunday);
  assert.strictEqual(monday.getDay(), 1);
  assert.strictEqual(periods.formatDateKey(monday), '2026-11-30');
});

test('daily の periodKey は日付が変わると変化する', () => {
  const d1 = periods.getPeriodRange('daily', new Date(2026, 11, 1, 23, 59));
  const d2 = periods.getPeriodRange('daily', new Date(2026, 11, 2, 0, 0, 1));
  assert.notStrictEqual(d1.key, d2.key);
});

test('rangeFromPeriodKey は getPeriodRange と一致する', () => {
  const now = new Date(2026, 11, 15, 10, 0);
  const r = periods.getPeriodRange('weekly', now);
  const parsed = periods.rangeFromPeriodKey('weekly', r.key, {});
  assert.strictEqual(r.start.getTime(), parsed.start.getTime());
  assert.strictEqual(r.end.getTime(), parsed.end.getTime());
});

console.log('progress.js');
test('クエスト進捗は期間内のログのみ合算する', () => {
  const quest = { id: 'q1', type: 'daily', activityId: 'a1', targetCount: 2 };
  const now = new Date(2026, 11, 10, 12, 0);
  const logs = [
    { activityId: 'a1', amount: 1, timestamp: new Date(2026, 11, 10, 9, 0).toISOString() },
    { activityId: 'a1', amount: 1, timestamp: new Date(2026, 11, 9, 9, 0).toISOString() }, // 前日分は対象外
  ];
  const p = progress.computeQuestProgress(quest, logs, now);
  assert.strictEqual(p.current, 1);
  assert.strictEqual(p.isCompleted, false);
});

test('実績は累計で判定する', () => {
  const ach = { id: 'a1', activityId: 'x', requiredCount: 3 };
  const logs = [
    { activityId: 'x', amount: 1, timestamp: '2026-01-01T00:00:00.000Z' },
    { activityId: 'x', amount: 1, timestamp: '2026-02-01T00:00:00.000Z' },
    { activityId: 'x', amount: 1, timestamp: '2026-03-01T00:00:00.000Z' },
  ];
  const status = progress.computeAchievementStatus(ach, logs);
  assert.strictEqual(status.current, 3);
  assert.strictEqual(status.isUnlocked, true);
});

console.log('store.js');
function withTempStore(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-quest-test-'));
  try {
    const store = new Store(dir);
    store.load();
    fn(store, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('初回起動でサンプルデータが生成される', () => {
  withTempStore((store) => {
    assert.ok(store.listActivities().length >= 7);
    assert.ok(store.listQuests().length > 0);
    assert.ok(store.listAchievements().length > 0);
  });
});

test('活動記録で関連する実績が自動解除される（重複通知なし）', () => {
  withTempStore((store) => {
    const activity = store.createActivity({ name: 'テスト活動', unit: '回', incrementValue: 1 });
    const ach = store.createAchievement({ name: '最初の一歩', activityId: activity.id, requiredCount: 1 });

    const r1 = store.addLog({ activityId: activity.id, amount: 1 });
    assert.strictEqual(r1.achievementEvents.length, 1);
    assert.strictEqual(r1.achievementEvents[0].achievement.id, ach.id);

    // 2回目の記録では同じ実績の解除通知が再発生しない
    const r2 = store.addLog({ activityId: activity.id, amount: 1 });
    assert.strictEqual(r2.achievementEvents.length, 0);

    const list = store.listAchievementsWithProgress();
    const found = list.find((x) => x.achievement.id === ach.id);
    assert.ok(found.unlock);
  });
});

test('誤記録の取り消しで実績が再び未解除になる', () => {
  withTempStore((store) => {
    const activity = store.createActivity({ name: 'テスト活動2', unit: '回', incrementValue: 1 });
    const ach = store.createAchievement({ name: '一回達成', activityId: activity.id, requiredCount: 1 });
    const { log } = store.addLog({ activityId: activity.id, amount: 1 });

    let found = store.listAchievementsWithProgress().find((x) => x.achievement.id === ach.id);
    assert.ok(found.unlock, '記録後は解除されているはず');

    store.removeLog(log.id);
    found = store.listAchievementsWithProgress().find((x) => x.achievement.id === ach.id);
    assert.strictEqual(found.unlock, null, '取り消し後は解除が取り消されるはず');
  });
});

test('デイリークエストは日付をまたぐと達成状況がリセットされるが、過去の達成履歴は残る', () => {
  withTempStore((store) => {
    const activity = store.createActivity({ name: 'デイリー対象', unit: '回', incrementValue: 1 });
    const quest = store.createQuest({ name: 'デイリーテスト', type: 'daily', activityId: activity.id, targetCount: 1 });

    const day1 = new Date(2026, 11, 1, 10, 0);
    store.addLog({ activityId: activity.id, amount: 1, timestamp: day1.toISOString() });

    let day1Progress = store.listQuestsWithProgress({ now: day1 }).find((x) => x.quest.id === quest.id);
    assert.strictEqual(day1Progress.progress.isCompleted, true);

    const day2 = new Date(2026, 11, 2, 10, 0);
    let day2Progress = store.listQuestsWithProgress({ now: day2 }).find((x) => x.quest.id === quest.id);
    assert.strictEqual(day2Progress.progress.current, 0, '翌日は進捗がリセットされる');

    // 過去の達成記録（questCompletions）は消えていない
    const state = store.getState();
    const day1Completion = state.questCompletions.find((c) => c.questId === quest.id);
    assert.ok(day1Completion, '1日目の達成記録は保持される');
  });
});

test('アプリ再起動相当（Storeの再読み込み）後もデータが維持される', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-quest-test-'));
  try {
    const store1 = new Store(dir);
    store1.load();
    const activity = store1.createActivity({ name: '再起動テスト', unit: '回', incrementValue: 1 });
    store1.addLog({ activityId: activity.id, amount: 1 });

    const store2 = new Store(dir);
    store2.load();
    const logs = store2.listLogs({ activityId: activity.id });
    assert.strictEqual(logs.length, 1, '再読み込み後もログが残っている');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('バックアップのJSONから復元できる', () => {
  withTempStore((store) => {
    const activity = store.createActivity({ name: '復元テスト', unit: '回', incrementValue: 1 });
    store.addLog({ activityId: activity.id, amount: 1 });
    const backupJson = store.exportBackup();

    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'life-quest-test-'));
    try {
      const store2 = new Store(dir2);
      store2.load(); // 別の初期データで起動
      store2.importBackup(backupJson);
      const logs = store2.listLogs({ activityId: activity.id });
      assert.strictEqual(logs.length, 1);
    } finally {
      fs.rmSync(dir2, { recursive: true, force: true });
    }
  });
});

test('壊れたデータファイルでもバックアップから復旧できる', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-quest-test-'));
  try {
    const store1 = new Store(dir);
    store1.load();
    const activity = store1.createActivity({ name: '破損テスト', unit: '回', incrementValue: 1 });
    store1.addLog({ activityId: activity.id, amount: 1 }); // ここでバックアップファイルが作られる

    // 本体ファイルを壊す
    fs.writeFileSync(store1.filePath, '{ this is not valid json', 'utf-8');

    const store2 = new Store(dir);
    store2.load();
    assert.ok(store2.listActivities().length > 0, 'バックアップから復旧できている');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

console.log('rewards.js (Ver.0.2 報酬システム)');

function withQuestReward(store, mp, opts = {}) {
  const activity = store.createActivity({ name: `報酬テスト活動${Math.random()}`, unit: '回', incrementValue: 1 });
  const quest = store.createQuest({
    name: `報酬テストクエスト${Math.random()}`,
    type: opts.type || 'daily',
    activityId: activity.id,
    targetCount: 1,
    reward: { enabled: true, receiveMode: opts.receiveMode || 'manual', items: [{ type: 'mp', amount: mp }] },
  });
  return { activity, quest };
}

test('クエスト達成→報酬受け取りでMPが増え、交換所で消費できる（通常のMP獲得・消費）', () => {
  withTempStore((store) => {
    const { activity, quest } = withQuestReward(store, 10);
    store.addLog({ activityId: activity.id, amount: 1 });

    assert.strictEqual(store.getMpSummary().balance, 0, '手動受け取りのため記録直後はまだMPは増えない');
    const pending = store.listRewardGrants({ status: 'pending' });
    assert.strictEqual(pending.length, 1);
    assert.strictEqual(pending[0].sourceId, quest.id);

    store.claimReward(pending[0].id);
    assert.strictEqual(store.getMpSummary().balance, 10, '受け取り後にMPが増える');

    const item = store.createShopItem({ name: '交換テスト', rewardType: 'free', costMp: 7, enabled: true });
    const redemption = store.redeemShopItem(item.id);
    assert.strictEqual(redemption.status, 'active');
    assert.strictEqual(store.getMpSummary().balance, 3, '交換でMPが消費される');
    assert.strictEqual(store.getMpSummary().totalEarned, 10);
    assert.strictEqual(store.getMpSummary().totalSpent, 7);
  });
});

test('同じ達成に対して報酬が重複して付与・受け取りされない', () => {
  withTempStore((store) => {
    const { activity, quest } = withQuestReward(store, 10);
    store.addLog({ activityId: activity.id, amount: 1 });
    store.addLog({ activityId: activity.id, amount: 1 }); // 同日2回目の記録

    const grants = store.listRewardGrants().filter((g) => g.sourceId === quest.id);
    assert.strictEqual(grants.length, 1, '同じ期間の達成に対してグラントは1つだけ');

    store.claimReward(grants[0].id);
    store.claimReward(grants[0].id); // 連続クリック相当の二重受け取り
    assert.strictEqual(store.getMpSummary().balance, 10, 'MPは1回分しか増えない');
    assert.strictEqual(store.listMpTransactions().filter((t) => t.questId === quest.id).length, 1);
  });
});

test('デイリークエストの自動受け取りは期間をまたいで再度正しく付与される', () => {
  withTempStore((store) => {
    const { activity, quest } = withQuestReward(store, 5, { receiveMode: 'auto' });
    const day1 = new Date(2026, 11, 1, 10, 0);
    const day2 = new Date(2026, 11, 2, 10, 0);
    store.addLog({ activityId: activity.id, amount: 1, timestamp: day1.toISOString() });
    assert.strictEqual(store.getMpSummary().balance, 5, '自動受け取りなので即座にMPが増える');

    store.addLog({ activityId: activity.id, amount: 1, timestamp: day2.toISOString() });
    assert.strictEqual(store.getMpSummary().balance, 10, '翌日分は別期間として再度自動受け取りされる');

    const grants = store.listRewardGrants().filter((g) => g.sourceId === quest.id);
    assert.strictEqual(grants.length, 2, '期間ごとに別のグラントが作られる');
    assert.notStrictEqual(grants[0].periodKey, grants[1].periodKey);
  });
});

test('所持MPが足りない場合は交換できない', () => {
  withTempStore((store) => {
    const item = store.createShopItem({ name: '高額報酬', rewardType: 'free', costMp: 100, enabled: true });
    assert.throws(() => store.redeemShopItem(item.id), /不足/);
  });
});

test('今月の報酬予算を超える金銭報酬は交換できない', () => {
  withTempStore((store) => {
    store.adjustMp({ amount: 10000, reason: 'テスト用付与' });
    const budget = store.getRewardBudgetConfig();
    const item = store.createShopItem({
      name: '予算超えテスト',
      rewardType: 'money',
      moneyAmount: budget.monthlyBudgetYen + 1000,
      costMp: 1,
      enabled: true,
    });
    assert.throws(() => store.redeemShopItem(item.id), /予算/);
  });
});

test('予算は交換時点の月に固定され、繰り越し計算で月をまたいでも正しく算出される', () => {
  const budget = { monthlyBudgetYen: 3000, mpToYenRate: 1, carryOverUnused: true };
  const redemptions = [
    { rewardTypeSnapshot: 'money', budgetPeriodKey: '2026-10', status: 'used', moneyAmountSnapshot: 1000 },
  ];
  const novSummary = budgetLogic.computeBudgetSummary(budget, redemptions, new Date(2026, 10, 15));
  assert.strictEqual(novSummary.allowance, 5000, '10月の未消費分2000円が11月に繰り越される');
  assert.strictEqual(novSummary.remaining, 5000);

  redemptions.push({ rewardTypeSnapshot: 'money', budgetPeriodKey: '2026-11', status: 'active', moneyAmountSnapshot: 500 });
  const decSummary = budgetLogic.computeBudgetSummary(budget, redemptions, new Date(2026, 11, 1));
  assert.strictEqual(decSummary.allowance, 7500, '11月の未消費分4500円がさらに12月へ繰り越される');

  const noCarryBudget = { monthlyBudgetYen: 3000, mpToYenRate: 1, carryOverUnused: false };
  const noCarrySummary = budgetLogic.computeBudgetSummary(noCarryBudget, redemptions, new Date(2026, 11, 1));
  assert.strictEqual(noCarrySummary.allowance, 3000, '繰り越し設定がOFFなら毎月固定額のまま');
});

test('未使用の交換はキャンセルでMPと予算が返還され、使用済みはキャンセルできない', () => {
  withTempStore((store) => {
    store.adjustMp({ amount: 1000, reason: 'テスト用付与' });
    const item = store.createShopItem({ name: '予算返還テスト', rewardType: 'money', moneyAmount: 500, costMp: 100, enabled: true });
    const redemption = store.redeemShopItem(item.id);
    assert.strictEqual(store.getMpSummary().balance, 900);
    assert.strictEqual(store.getBudgetSummary().reserved, 500);

    store.cancelRedemption(redemption.id);
    assert.strictEqual(store.getMpSummary().balance, 1000, 'MPが返還される');
    assert.strictEqual(store.getBudgetSummary().reserved, 0, '確保していた予算も解放される');
    assert.strictEqual(store.listRedemptions({ status: 'cancelled' }).length, 1);

    store.cancelRedemption(redemption.id); // 二重キャンセル（連続クリック相当）
    assert.strictEqual(store.getMpSummary().balance, 1000, '二重キャンセルでも返還は1回だけ');

    const redemption2 = store.redeemShopItem(item.id);
    store.markRedemptionUsed(redemption2.id);
    assert.throws(() => store.cancelRedemption(redemption2.id), /使用済み/);
  });
});

test('活動履歴を編集して達成条件を満たさなくなると、未受け取りの報酬は無効化される', () => {
  withTempStore((store) => {
    const { activity, quest } = withQuestReward(store, 10);
    const { log } = store.addLog({ activityId: activity.id, amount: 1 });

    let grant = store.listRewardGrants().find((g) => g.sourceId === quest.id);
    assert.strictEqual(grant.status, 'pending');

    store.removeLog(log.id);
    grant = store.listRewardGrants().find((g) => g.sourceId === quest.id);
    assert.strictEqual(grant.status, 'revoked', '未受け取りのまま条件を満たさなくなった報酬は無効化される');
    assert.strictEqual(store.getMpSummary().balance, 0);
  });
});

test('受け取り済みの報酬を取り消す際、所持MPが足りていれば正しく取り消し取引が記録される', () => {
  withTempStore((store) => {
    const { activity, quest } = withQuestReward(store, 10);
    const { log } = store.addLog({ activityId: activity.id, amount: 1 });
    const grant = store.listRewardGrants().find((g) => g.sourceId === quest.id);
    store.claimReward(grant.id);
    assert.strictEqual(store.getMpSummary().balance, 10);

    store.removeLog(log.id);
    const revoked = store.listRewardGrants().find((g) => g.sourceId === quest.id);
    assert.strictEqual(revoked.status, 'revoked');
    assert.strictEqual(store.getMpSummary().balance, 0, '受け取り済みMPも取り消し取引で正しく戻る');
    assert.strictEqual(store.listIntegrityIssues().length, 0);
  });
});

test('受け取り済みの報酬を取り消したいがMPを使い切っていた場合、強制的に負にせず整合性エラーとして記録される', () => {
  withTempStore((store) => {
    const { activity, quest } = withQuestReward(store, 10);
    const { log } = store.addLog({ activityId: activity.id, amount: 1 });
    const grant = store.listRewardGrants().find((g) => g.sourceId === quest.id);
    store.claimReward(grant.id);

    const item = store.createShopItem({ name: '使い切りテスト', rewardType: 'free', costMp: 10, enabled: true });
    store.redeemShopItem(item.id);
    assert.strictEqual(store.getMpSummary().balance, 0);

    store.removeLog(log.id); // 既に使い切った報酬の取り消しが必要になる状況
    const stillClaimed = store.listRewardGrants().find((g) => g.sourceId === quest.id);
    assert.strictEqual(stillClaimed.status, 'claimed', '使用済みの報酬は削除されず claimed のまま維持される');
    assert.strictEqual(store.getMpSummary().balance, 0, '所持MPは強制的に負にならない');

    const issues = store.listIntegrityIssues();
    assert.strictEqual(issues.length, 1, '整合性エラーとして記録され、手動調整を促す');
    assert.strictEqual(issues[0].type, 'reward-revoke-insufficient-balance');
  });
});

test('Ver.0.1(schemaVersion 1)のデータはVer.0.2へ移行でき、既存の実績・クエストに遡って報酬は付与されない', () => {
  const v1Data = {
    schemaVersion: 1,
    activities: [{ id: 'act1', name: '既存活動', archived: false }],
    activityLogs: [],
    quests: [{ id: 'q1', name: '既存クエスト', type: 'daily', activityId: 'act1', targetCount: 1, archived: false }],
    achievements: [{ id: 'ach1', name: '既存実績', activityId: 'act1', requiredCount: 1, archived: false }],
    questCompletions: [],
    achievementUnlocks: [],
    settings: { notificationsEnabled: true },
  };
  const migrated = migrate(v1Data);
  assert.strictEqual(migrated.schemaVersion, 3);
  assert.deepStrictEqual(migrated.mpTransactions, []);
  assert.deepStrictEqual(migrated.rewardGrants, []);
  assert.deepStrictEqual(migrated.redemptions, []);
  assert.ok(migrated.rewardBudget && migrated.rewardBudget.monthlyBudgetYen > 0);
  assert.strictEqual(migrated.settings.fontScale, 1);
  assert.strictEqual(migrated.quests[0].reward.enabled, false, '既存クエストの報酬は既定で無効（遡って付与しない）');
  assert.strictEqual(migrated.achievements[0].reward.enabled, false, '既存実績の報酬は既定で無効（遡って付与しない）');
});

test('Store.load() はVer.0.1データを移行する前にバックアップを退避する', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-quest-test-'));
  try {
    const v1Data = {
      schemaVersion: 1,
      activities: [],
      activityLogs: [],
      quests: [],
      achievements: [],
      questCompletions: [],
      achievementUnlocks: [],
      settings: {},
    };
    fs.writeFileSync(path.join(dir, 'life-quest-data.json'), JSON.stringify(v1Data), 'utf-8');

    const store = new Store(dir);
    store.load();
    assert.strictEqual(store.getState().schemaVersion, 3);

    const files = fs.readdirSync(dir);
    assert.ok(files.some((f) => /^life-quest-data\.v1\..*\.json$/.test(f)), '移行前の生データが退避されている');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('バックアップ・復元にMP取引・報酬・交換所・予算のデータも含まれる', () => {
  withTempStore((store) => {
    const { activity } = withQuestReward(store, 10);
    store.addLog({ activityId: activity.id, amount: 1 });
    const grant = store.listRewardGrants()[0];
    store.claimReward(grant.id);
    const item = store.createShopItem({ name: '復元用交換アイテム', rewardType: 'free', costMp: 5, enabled: true });
    store.redeemShopItem(item.id);
    store.updateRewardBudgetConfig({ monthlyBudgetYen: 9999 });

    const backupJson = store.exportBackup();

    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'life-quest-test-'));
    try {
      const store2 = new Store(dir2);
      store2.load();
      store2.importBackup(backupJson);

      assert.strictEqual(store2.getMpSummary().balance, 5);
      assert.strictEqual(store2.listRedemptions().length, 1);
      assert.strictEqual(store2.listShopItems().some((i) => i.name === '復元用交換アイテム'), true);
      assert.strictEqual(store2.getRewardBudgetConfig().monthlyBudgetYen, 9999);
      assert.strictEqual(store2.listMpTransactions().length >= 2, true);
    } finally {
      fs.rmSync(dir2, { recursive: true, force: true });
    }
  });
});

test('アプリ再起動相当（Storeの再読み込み）後もMP・報酬・交換所のデータが維持される', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-quest-test-'));
  try {
    const store1 = new Store(dir);
    store1.load();
    const { activity } = withQuestReward(store1, 10);
    store1.addLog({ activityId: activity.id, amount: 1 });
    const grant = store1.listRewardGrants()[0];
    store1.claimReward(grant.id);
    const item = store1.createShopItem({ name: '再起動テスト交換', rewardType: 'free', costMp: 3, enabled: true });
    store1.redeemShopItem(item.id);

    const store2 = new Store(dir);
    store2.load();
    assert.strictEqual(store2.getMpSummary().balance, 7);
    assert.strictEqual(store2.listRedemptions().length, 1);
    assert.strictEqual(store2.listShopItems().some((i) => i.name === '再起動テスト交換'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('サンプル報酬の追加は既存の設定を上書きせず、同名のものは重複追加しない', () => {
  withTempStore((store) => {
    // Ver.0.1からの移行直後（報酬未設定・交換所が空）を模す
    for (const quest of store.data.quests) quest.reward = { enabled: false, receiveMode: 'manual', items: [] };
    for (const ach of store.data.achievements) ach.reward = { enabled: false, receiveMode: 'manual', items: [] };
    store.data.rewardShopItems = [];

    const result1 = store.applyRewardSamples();
    assert.ok(result1.shopItemsAdded.length > 0, '1回目はサンプル交換所アイテムが追加される');
    assert.ok(result1.questsUpdated.length > 0, '1回目はサンプルクエストの報酬が有効化される');
    const shopCountAfterFirst = store.listShopItems().length;

    const result2 = store.applyRewardSamples();
    assert.strictEqual(result2.shopItemsAdded.length, 0, '2回目は同名アイテムが既にあるため追加されない');
    assert.strictEqual(result2.questsUpdated.length, 0, '既に報酬が有効になっているクエストは上書きされない');
    assert.strictEqual(store.listShopItems().length, shopCountAfterFirst, '交換所アイテムが重複して増えない');
  });
});

console.log('masterData.js (Ver.0.3 マスターデータ管理・エディター基盤)');

test('マスタードラフトを編集しただけでは本体のデータは変わらない（反映するまで変更なし）', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    const original = JSON.parse(JSON.stringify(store.getState().activities));
    draft.activities[0].name = '編集中（未反映）';
    draft.quests.push({ id: 'qst_temp_cancel', name: 'キャンセルされるクエスト', type: 'daily', activityId: draft.activities[0].id, targetCount: 1, archived: false });
    // ここで何もapplyしない（エディターでキャンセルした想定）
    assert.deepStrictEqual(store.getState().activities, original, 'ドラフトを直接編集してもライブデータは変わらない');
    assert.strictEqual(store.getState().quests.some((q) => q.id === 'qst_temp_cancel'), false, 'キャンセルしたクエストは本体に反映されない');
  });
});

test('反映(applyMasterDraft)でマスターデータが本体に反映され、masterVersionが進む', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    const beforeVersion = draft.version;
    draft.activities[0].name = '反映後の名前';
    const result = store.applyMasterDraft(draft, beforeVersion);
    assert.strictEqual(result.ok, true);
    assert.strictEqual(store.getState().activities[0].name, '反映後の名前');
    assert.strictEqual(store.getMasterVersion(), beforeVersion + 1);
  });
});

test('検証：IDの重複を検出する', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    draft.activities.push({ ...draft.activities[0] });
    const v = store.validateMaster(draft);
    assert.ok(v.errorCount > 0);
    assert.ok(v.issues.some((i) => i.message.includes('重複')));
  });
});

test('検証：存在しない活動を参照するクエスト・実績（参照切れ）を検出する', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    draft.quests[0].activityId = 'act_does_not_exist';
    const v = store.validateMaster(draft);
    assert.ok(v.issues.some((i) => i.collection === 'quests' && i.field === 'activityId' && i.message.includes('見つかりません')));
  });
});

test('検証：必須項目の欠落や範囲外の値（不正なデータ）を検出する', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    draft.activities[0].incrementValue = 0; // min:1違反
    draft.quests[0].name = '';
    const v = store.validateMaster(draft);
    assert.ok(v.issues.some((i) => i.collection === 'activities' && i.field === 'incrementValue'));
    assert.ok(v.issues.some((i) => i.collection === 'quests' && i.field === 'name'));
  });
});

test('検証：報酬交換所は報酬種別に応じた必須項目をチェックする', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    draft.shopItems.push({ id: 'shp_invalid', name: '不正な金銭報酬', costMp: 10, rewardType: 'money', moneyAmount: 0, enabled: true });
    const v = validateMasterDraft(draft);
    assert.ok(v.issues.some((i) => i.field === 'moneyAmount'));
  });
});

test('検証エラーがあるドラフトは反映されない（ライブデータは変化しない、全部or無しの反映）', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    const before = JSON.parse(JSON.stringify(store.getState().activities));
    draft.activities[0].incrementValue = 0;
    draft.activities[1].name = '検証エラーがあっても一緒に反映されないはずの変更';
    const result = store.applyMasterDraft(draft, draft.version);
    assert.strictEqual(result.ok, false);
    assert.ok(result.validation.errorCount > 0);
    assert.deepStrictEqual(store.getState().activities, before, '検証エラー時はライブデータが1件も変わらない');
  });
});

test('個別編集画面とエディターの競合：ドラフト取得後に本体側で更新があった場合、反映は競合として拒否される', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    store.createActivity({ name: '本体側（個別編集画面）で追加', unit: '回', incrementValue: 1 }); // masterVersionが進む
    draft.activities[0].name = 'エディター側での変更';
    const result = store.applyMasterDraft(draft, draft.version);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.conflict, true);
    assert.strictEqual(store.getState().activities[0].name !== 'エディター側での変更', true, '競合時は反映されない');
  });
});

test('反映直前のバックアップ書き込みに失敗した場合、反映されずライブデータは変化しない', () => {
  withTempStore((store, dir) => {
    const draft = store.getMasterDraft();
    const before = JSON.parse(JSON.stringify(store.getState().activities));
    draft.activities[0].name = '反映されないはずの名前';
    fs.rmSync(dir, { recursive: true, force: true }); // バックアップ先ディレクトリ自体を失わせて書き込みを失敗させる
    assert.throws(() => store.applyMasterDraft(draft, draft.version));
    assert.deepStrictEqual(store.getState().activities, before);
  });
});

test('反映でクエストの達成回数を厳しく変更しても、既に確定した過去の達成履歴・MPは書き換わらない', () => {
  withTempStore((store) => {
    const activity = store.createActivity({ name: '保護テスト活動', unit: '回', incrementValue: 1 });
    const quest = store.createQuest({
      name: '保護テストクエスト',
      type: 'daily',
      activityId: activity.id,
      targetCount: 1,
      reward: { enabled: true, receiveMode: 'auto', items: [{ type: 'mp', amount: 10 }] },
    });
    store.addLog({ activityId: activity.id, amount: 1 });
    assert.strictEqual(store.getMpSummary().balance, 10, '自動受け取りで即座にMPが増える');

    const draft = store.getMasterDraft();
    draft.quests.find((q) => q.id === quest.id).targetCount = 5; // 条件を厳しくする
    const result = store.applyMasterDraft(draft, draft.version);
    assert.strictEqual(result.ok, true);

    assert.strictEqual(store.getMpSummary().balance, 10, '過去に確定したMPは変化しない');
    const completion = store.getState().questCompletions.find((c) => c.questId === quest.id);
    assert.ok(completion, '過去の達成記録は残る（取り消されない）');
    const liveQuest = store.getState().quests.find((q) => q.id === quest.id);
    assert.strictEqual(liveQuest.targetCount, 5, '今後の判定には新しい条件が使われる');
    assert.ok(liveQuest.ruleUpdatedAt, '条件変更日時が記録される');
  });
});

test('クエストの達成条件を変更すると、既に終わった過去の期間は新しい条件で遡って達成扱いにならない（次回の対象期間から適用）', () => {
  withTempStore((store) => {
    const activity = store.createActivity({ name: 'タイミングテスト活動', unit: '回', incrementValue: 1 });
    const quest = store.createQuest({ name: 'タイミングテストクエスト', type: 'daily', activityId: activity.id, targetCount: 5 });

    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    store.addLog({ activityId: activity.id, amount: 3, timestamp: yesterday.toISOString() }); // 当時の条件(5回)では未達成のまま期間終了

    store.updateQuest(quest.id, { targetCount: 3 }); // 達成条件を3回に緩和（この時点でruleUpdatedAtが記録される）

    const yesterdayKey = periods.getPeriodRange('daily', yesterday).key;
    const yesterdayCompletion = store.getState().questCompletions.find(
      (c) => c.questId === quest.id && c.periodKey === yesterdayKey
    );
    assert.strictEqual(yesterdayCompletion, undefined, '既に終わった昨日の期間は、緩和後の条件で遡って達成扱いにならない');

    store.addLog({ activityId: activity.id, amount: 3, timestamp: new Date().toISOString() });
    const todayKey = periods.getPeriodRange('daily', new Date()).key;
    const todayCompletion = store.getState().questCompletions.find(
      (c) => c.questId === quest.id && c.periodKey === todayKey
    );
    assert.ok(todayCompletion, '今日（条件変更後に迎える期間）は新しい条件がそのまま適用される');
  });
});

test('Ver.0.2(schemaVersion 2)のデータはVer.0.3へ移行でき、masterVersion・スナップショット・ruleUpdatedAt等が補完される', () => {
  const nowIso = new Date().toISOString();
  const v2Data = {
    schemaVersion: 2,
    activities: [{ id: 'act1', name: '既存活動', archived: false }],
    activityLogs: [],
    quests: [{ id: 'q1', name: '既存クエスト', type: 'daily', activityId: 'act1', targetCount: 1, archived: false, reward: { enabled: false, receiveMode: 'manual', items: [] }, createdAt: nowIso }],
    achievements: [{ id: 'ach1', name: '既存実績', activityId: 'act1', requiredCount: 1, archived: false, reward: { enabled: false, receiveMode: 'manual', items: [] }, createdAt: nowIso }],
    questCompletions: [{ id: 'qc1', questId: 'q1', periodKey: '2026-01-01', completedAt: nowIso }],
    achievementUnlocks: [{ id: 'au1', achievementId: 'ach1', unlockedAt: nowIso }],
    mpTransactions: [],
    rewardGrants: [],
    rewardShopItems: [],
    redemptions: [{ id: 'rdm1', rewardItemId: 'shp1', status: 'active' }],
    integrityIssues: [],
    rewardBudget: { monthlyBudgetYen: 3000, mpToYenRate: 1, carryOverUnused: true },
    settings: { notificationsEnabled: true, fontScale: 1 },
  };
  const migrated = migrate(v2Data);
  assert.strictEqual(migrated.schemaVersion, 3);
  assert.strictEqual(migrated.masterVersion, 1);
  assert.deepStrictEqual(migrated.masterSnapshots, []);
  assert.strictEqual(migrated.quests[0].ruleUpdatedAt, null, '移行直後は一度も編集されていない扱い（制限なしの挙動を保つ）');
  assert.strictEqual(migrated.achievements[0].ruleUpdatedAt, null);
  assert.strictEqual(migrated.questCompletions[0].targetCountSnapshot, 1, '既存の達成記録にスナップショットが補完される');
  assert.strictEqual(migrated.achievementUnlocks[0].requiredCountAtUnlock, 1);
  assert.strictEqual(migrated.redemptions[0].requestId, null);
  assert.strictEqual(migrated.rewardBudgetHistory.length, 1);
  assert.strictEqual(migrated.rewardBudgetHistory[0].effectiveMonthKey, '0001-01');
});

test('マスターデータの反映結果は、アプリ再起動相当（Storeの再読み込み）後も維持される', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'life-quest-test-'));
  try {
    const store1 = new Store(dir);
    store1.load();
    const draft = store1.getMasterDraft();
    draft.activities[0].name = '再起動後も残るはずの名前';
    draft.activities.push({
      id: 'act_restart_test', name: '再起動後も残る新規活動', description: '', category: '',
      icon: '⭐', unit: '回', incrementValue: 2, showInWidget: true, archived: false,
    });
    const result = store1.applyMasterDraft(draft, draft.version);
    assert.strictEqual(result.ok, true);

    const store2 = new Store(dir);
    store2.load();
    assert.strictEqual(store2.getState().activities[0].name, '再起動後も残るはずの名前');
    assert.ok(store2.getState().activities.some((a) => a.id === 'act_restart_test'), '新規追加したマスターデータも維持される');
    assert.strictEqual(store2.getMasterVersion(), result.newVersion);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('差分(diffMasterDraft)は追加・更新・削除を正しく検出する', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    draft.activities[0].name = '更新後';
    const removedId = draft.activities[1].id;
    draft.activities = draft.activities.filter((a) => a.id !== removedId);
    draft.activities.push({
      id: 'act_new_one', name: '新規', description: '', category: '', icon: '⭐',
      unit: '回', incrementValue: 1, showInWidget: true, archived: false,
    });
    const diff = store.diffMaster(draft);
    const activitiesDiff = diff.collections.find((c) => c.collection === 'activities');
    assert.strictEqual(activitiesDiff.added.length, 1);
    assert.strictEqual(activitiesDiff.updated.length, 1);
    assert.strictEqual(activitiesDiff.removed.length, 1);
  });
});

test('削除保護：活動履歴がある活動をドラフトから削除しても、完全削除ではなく無効化（archived）される', () => {
  withTempStore((store) => {
    const activity = store.createActivity({ name: '履歴保護テスト', unit: '回', incrementValue: 1 });
    store.addLog({ activityId: activity.id, amount: 1 });

    const draft = store.getMasterDraft();
    draft.activities = draft.activities.filter((a) => a.id !== activity.id);
    draft.quests = draft.quests.filter((q) => q.activityId !== activity.id);
    draft.achievements = draft.achievements.filter((a) => a.activityId !== activity.id);

    const result = store.applyMasterDraft(draft, draft.version);
    assert.strictEqual(result.ok, true);
    const stillThere = store.getState().activities.find((a) => a.id === activity.id);
    assert.ok(stillThere, '活動履歴がある活動は完全には削除されない');
    assert.strictEqual(stillThere.archived, true, '代わりに無効化（archived）される');
    assert.ok(store.getState().activityLogs.some((l) => l.activityId === activity.id), '活動履歴そのものは残る');
  });
});

test('CSVの入出力は日本語・カンマ・改行を含む値を正しく往復させる（Excel互換のBOM付き）', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    const activity = draft.activities[0];
    activity.description = '説明文、カンマと\n改行、"引用符"を含む';
    activity.category = '日本語カテゴリ';
    const csv = importExport.exportCollectionCsv('activities', draft.activities);
    assert.strictEqual(csv.charCodeAt(0), 0xfeff, 'ExcelのためUTF-8 BOM付きで出力される');
    const result = importExport.importCollectionCsv('activities', csv, draft.activities);
    const roundTripped = result.rows.find((r) => r.id === activity.id);
    assert.strictEqual(roundTripped.description, activity.description);
    assert.strictEqual(roundTripped.category, activity.category);
  });
});

test('CSVインポートは、CSVに存在しない既存フィールドを失わない（マージであり、全体の置き換えではない）', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    const activity = draft.activities[0];
    const partialCsv = `﻿活動ID,活動名\r\n${activity.id},名前だけ変更\r\n`;
    const result = importExport.importCollectionCsv('activities', partialCsv, draft.activities);
    const updated = result.rows.find((r) => r.id === activity.id);
    assert.strictEqual(updated.name, '名前だけ変更');
    assert.strictEqual(updated.icon, activity.icon, 'CSVに含まれない項目（アイコン等）は既存の値のまま残る');
    assert.strictEqual(result.rows.length, draft.activities.length, '他の行は変更されず、件数も変わらない');
  });
});

test('CSVインポートでID列が無い場合はエラーになる（反映されない）', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    assert.throws(() => importExport.importCollectionCsv('activities', '﻿活動名\r\nテスト\r\n', draft.activities));
  });
});

test('JSONの入出力はformatVersionを含み、未対応バージョンはエラーになる', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    const json = importExport.exportMasterJson(draft);
    const parsed = JSON.parse(json);
    assert.ok(parsed.formatVersion >= 1);
    const reimported = importExport.importMasterJson(json);
    assert.strictEqual(reimported.quests.length, draft.quests.length);
    assert.throws(() => importExport.importMasterJson(JSON.stringify({ formatVersion: 9999 })));
  });
});

test('一括操作：複製・報酬MP一括設定・多段階実績の生成が正しく動く', () => {
  withTempStore((store) => {
    const draft = store.getMasterDraft();
    const dup = batchOps.duplicateRows('quests', draft.quests, [draft.quests[0].id]);
    assert.strictEqual(dup.rows.length, draft.quests.length + 1);
    assert.ok(dup.added[0].name.endsWith('のコピー'));

    const mpResult = batchOps.bulkSetRewardMp('quests', dup.rows, dup.rows.map((r) => r.id), 42);
    assert.ok(
      mpResult.rows.every((q) => {
        const mp = (q.reward.items || []).find((i) => i.type === 'mp');
        return mp && mp.amount === 42;
      })
    );

    const activity = draft.activities[0];
    const staged = batchOps.generateStagedAchievements({ baseName: 'テスト実績', activityId: activity.id, thresholds: [1, 5, 10] });
    assert.strictEqual(staged.added.length, 3);
    assert.deepStrictEqual(staged.added.map((a) => a.requiredCount), [1, 5, 10]);
  });
});

test('簡易バランスシミュレーション：同じ活動を対象にした複数クエストのMPを正しく合算し、実績の一度限りMPとは区別する', () => {
  withTempStore((store) => {
    const activity = store.createActivity({ name: 'シミュ活動', unit: '回', incrementValue: 1 });
    store.createQuest({ name: 'デイリーA', type: 'daily', activityId: activity.id, targetCount: 1, reward: { enabled: true, receiveMode: 'manual', items: [{ type: 'mp', amount: 10 }] } });
    store.createQuest({ name: 'デイリーB', type: 'daily', activityId: activity.id, targetCount: 1, reward: { enabled: true, receiveMode: 'manual', items: [{ type: 'mp', amount: 5 }] } });
    store.createAchievement({ name: '実績A', activityId: activity.id, requiredCount: 1, reward: { enabled: true, receiveMode: 'manual', items: [{ type: 'mp', amount: 100 }] } });
    const draft = store.getMasterDraft();
    const result = simulateBalance(draft);
    assert.ok(result.recurring.mpByType.daily >= 15, '同じ活動を対象にした複数のデイリークエストのMPが正しく合算される');
    assert.ok(result.oneTime.total >= 100, '実績の一度限りMPはクエストの継続的なMPとは別に集計される');
  });
});

console.log(`\n${passed} tests passed`);
