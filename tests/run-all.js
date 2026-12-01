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
const { Store } = require('../src/main/store');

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

console.log(`\n${passed} tests passed`);
