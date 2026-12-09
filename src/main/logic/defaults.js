'use strict';

const { createId } = require('./id');

// Ver.0.1 動作確認用の初期サンプルデータ。
// すべて通常の活動項目・クエスト・実績と同じ仕組みで作られているため、自由に編集・削除できる。
function createDefaultState() {
  const now = new Date();
  const nowIso = now.toISOString();
  const seasonStart = now.toISOString();
  const seasonEnd = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString();

  const act = {
    blender: createId('act'),
    lecture: createId('act'),
    model: createId('act'),
    animation: createId('act'),
    effect: createId('act'),
    research: createId('act'),
    report: createId('act'),
  };

  const activities = [
    {
      id: act.blender,
      name: 'Blender起動',
      description: '作業を始めるためにBlenderを起動した。',
      category: '3D制作',
      icon: '🧊',
      unit: '回',
      incrementValue: 1,
      showInWidget: true,
      archived: false,
      createdAt: nowIso,
    },
    {
      id: act.lecture,
      name: '講座視聴',
      description: 'チュートリアルや講座を視聴した。',
      category: '学習',
      icon: '🎓',
      unit: '本',
      incrementValue: 1,
      showInWidget: true,
      archived: false,
      createdAt: nowIso,
    },
    {
      id: act.model,
      name: 'モデル完成',
      description: '3Dモデルを1体完成させた。',
      category: '3D制作',
      icon: '🗿',
      unit: '体',
      incrementValue: 1,
      showInWidget: true,
      archived: false,
      createdAt: nowIso,
    },
    {
      id: act.animation,
      name: 'アニメーション完成',
      description: 'アニメーションを1本完成させた。',
      category: '3D制作',
      icon: '🎬',
      unit: '本',
      incrementValue: 1,
      showInWidget: true,
      archived: false,
      createdAt: nowIso,
    },
    {
      id: act.effect,
      name: 'エフェクト制作',
      description: 'エフェクトを1個制作した。',
      category: '3D制作',
      icon: '✨',
      unit: '個',
      incrementValue: 1,
      showInWidget: true,
      archived: false,
      createdAt: nowIso,
    },
    {
      id: act.research,
      name: 'アプリ研究',
      description: 'ツールや技術の研究を行った。',
      category: '研究',
      icon: '🔍',
      unit: '回',
      incrementValue: 1,
      showInWidget: true,
      archived: false,
      createdAt: nowIso,
    },
    {
      id: act.report,
      name: '研究報告投稿',
      description: '研究内容を報告・投稿した。',
      category: '研究',
      icon: '📝',
      unit: '回',
      incrementValue: 1,
      showInWidget: false,
      archived: false,
      createdAt: nowIso,
    },
  ];

  const quests = [
    {
      id: createId('qst'),
      name: 'Blenderを起動する',
      description: '今日中にBlenderを1回起動しよう。',
      type: 'daily',
      activityId: act.blender,
      targetCount: 1,
      startDate: null,
      endDate: null,
      icon: '🧊',
      archived: false,
      reward: mpReward(5),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    },
    {
      id: createId('qst'),
      name: '講座を視聴する',
      description: '今日中に講座を1本視聴しよう。',
      type: 'daily',
      activityId: act.lecture,
      targetCount: 1,
      startDate: null,
      endDate: null,
      icon: '🎓',
      archived: false,
      reward: mpReward(20),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    },
    {
      id: createId('qst'),
      name: '今週のモデル制作',
      description: '今週中にモデルを1体完成させよう。',
      type: 'weekly',
      activityId: act.model,
      targetCount: 1,
      startDate: null,
      endDate: null,
      icon: '🗿',
      archived: false,
      reward: mpReward(100),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    },
    {
      id: createId('qst'),
      name: '今週のアニメーション制作',
      description: '今週中にアニメーションを1本完成させよう。',
      type: 'weekly',
      activityId: act.animation,
      targetCount: 1,
      startDate: null,
      endDate: null,
      icon: '🎬',
      archived: false,
      reward: emptyReward(),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    },
    {
      id: createId('qst'),
      name: '今週の研究報告',
      description: '今週中に研究報告を1回投稿しよう。',
      type: 'weekly',
      activityId: act.report,
      targetCount: 1,
      startDate: null,
      endDate: null,
      icon: '📝',
      archived: false,
      reward: emptyReward(),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    },
    {
      id: createId('qst'),
      name: '今月のモデル量産',
      description: '今月中にモデルを4体完成させよう。',
      type: 'monthly',
      activityId: act.model,
      targetCount: 4,
      startDate: null,
      endDate: null,
      icon: '🗿',
      archived: false,
      reward: emptyReward(),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    },
    {
      id: createId('qst'),
      name: 'シーズン：エフェクト制作強化',
      description: '期間中にエフェクトを10個制作しよう。',
      type: 'season',
      activityId: act.effect,
      targetCount: 10,
      startDate: seasonStart,
      endDate: seasonEnd,
      icon: '✨',
      archived: false,
      reward: emptyReward(),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    },
    {
      id: createId('qst'),
      name: 'メインクエスト：研究の継続',
      description: '期限なしで、アプリ研究を50回積み重ねよう。',
      type: 'main',
      activityId: act.research,
      targetCount: 50,
      startDate: null,
      endDate: null,
      icon: '🔍',
      archived: false,
      reward: emptyReward(),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    },
  ];

  function tiers(activityId, icon, category, baseName, steps) {
    return steps.map(([count, name, description]) => ({
      id: createId('ach'),
      name,
      description,
      icon,
      category,
      activityId,
      requiredCount: count,
      hideUntilUnlocked: true,
      archived: false,
      reward: emptyReward(),
      createdAt: nowIso,
      ruleUpdatedAt: null,
    }));
  }

  function emptyReward() {
    return { enabled: false, receiveMode: 'manual', items: [] };
  }

  function mpReward(amount) {
    return { enabled: true, receiveMode: 'manual', items: [{ type: 'mp', amount }] };
  }

  const achievements = [
    ...tiers(act.model, '🗿', '3D制作', 'モデル', [
      [1, '初めてのキャラクター', 'キャラクターモデルを1体完成させた。'],
      [5, '駆け出しのモデラー', 'キャラクターモデルを5体完成させた。'],
      [10, '造形職人', 'キャラクターモデルを10体完成させた。'],
      [100, '百人の創造主', 'キャラクターモデルを100体完成させた。'],
    ]),
    ...tiers(act.blender, '🧊', '3D制作', 'Blender', [
      [1, '初めての起動', 'Blenderを初めて起動した。'],
      [10, '習慣化の兆し', 'Blenderを10回起動した。'],
      [50, 'Blender常駐者', 'Blenderを50回起動した。'],
    ]),
    ...tiers(act.lecture, '🎓', '学習', '講座', [
      [1, '学びの第一歩', '講座を1本視聴した。'],
      [10, '勤勉な生徒', '講座を10本視聴した。'],
      [30, '知識の探求者', '講座を30本視聴した。'],
    ]),
    ...tiers(act.animation, '🎬', '3D制作', 'アニメーション', [
      [1, '初めての動き', 'アニメーションを1本完成させた。'],
      [5, '動きの演者', 'アニメーションを5本完成させた。'],
      [20, 'アニメーター', 'アニメーションを20本完成させた。'],
    ]),
    ...tiers(act.effect, '✨', '3D制作', 'エフェクト', [
      [1, '初めての輝き', 'エフェクトを1個制作した。'],
      [5, '光と炎の使い手', 'エフェクトを5個制作した。'],
      [20, 'エフェクトマスター', 'エフェクトを20個制作した。'],
    ]),
    ...tiers(act.research, '🔍', '研究', '研究', [
      [1, '探求の始まり', 'アプリ研究を1回行った。'],
      [10, '研究者の卵', 'アプリ研究を10回行った。'],
      [30, '熟練の研究者', 'アプリ研究を30回行った。'],
    ]),
    ...tiers(act.report, '📝', '研究', '報告', [
      [1, '初めての報告', '研究報告を1回投稿した。'],
      [5, '継続する報告者', '研究報告を5回投稿した。'],
      [20, '発信のエキスパート', '研究報告を20回投稿した。'],
    ]),
  ];

  // 初期サンプルの実績報酬（キャラクターモデル完成実績・アニメーション完成実績）
  const modelFirstAchievement = achievements.find((a) => a.name === '初めてのキャラクター');
  if (modelFirstAchievement) modelFirstAchievement.reward = mpReward(300);
  const animationFirstAchievement = achievements.find((a) => a.name === '初めての動き');
  if (animationFirstAchievement) animationFirstAchievement.reward = mpReward(500);

  const rewardShopItems = createSampleShopItems().map((item) => ({
    id: createId('shp'),
    name: item.name,
    description: item.description || '',
    icon: item.icon || '🎁',
    category: item.category || '',
    costMp: item.costMp,
    rewardType: item.rewardType,
    moneyAmount: item.moneyAmount || 0,
    timeActivityName: item.timeActivityName || '',
    timeMinutes: item.timeMinutes || 0,
    redemptionLimit: item.redemptionLimit || null,
    enabled: item.enabled !== false,
    createdAt: nowIso,
    updatedAt: nowIso,
  }));

  return {
    schemaVersion: 3,
    createdAt: nowIso,
    updatedAt: nowIso,
    masterVersion: 1,
    masterSnapshots: [],
    activities,
    activityLogs: [],
    quests,
    questCompletions: [],
    achievements,
    achievementUnlocks: [],
    mpTransactions: [],
    rewardGrants: [],
    rewardShopItems,
    redemptions: [],
    integrityIssues: [],
    rewardBudget: {
      monthlyBudgetYen: 3000,
      mpToYenRate: 1,
      carryOverUnused: true,
    },
    rewardBudgetHistory: [],
    settings: {
      notificationsEnabled: true,
      soundEnabled: true,
      widgetAlwaysOnTop: true,
      widgetBounds: { x: null, y: null, width: 260, height: 380 },
      theme: 'dark',
      fontScale: 1,
    },
  };
}

// Ver.0.2で追加されたクエスト・実績報酬のサンプル設定。
// 新規インストールでは createDefaultState() が直接これらの名前に対応する報酬を設定し、
// Ver.0.1からの移行ユーザーは Store.applyRewardSamples() 経由でこれと同じ内容を任意に追加できる。
function buildRewardSampleSpecs() {
  return [
    { kind: 'quest', name: 'Blenderを起動する', mp: 5 },
    { kind: 'quest', name: '講座を視聴する', mp: 20 },
    { kind: 'quest', name: '今週のモデル制作', mp: 100 },
    { kind: 'achievement', name: '初めてのキャラクター', mp: 300 },
    { kind: 'achievement', name: '初めての動き', mp: 500 },
  ];
}

// 報酬交換所の初期サンプル。
function createSampleShopItems() {
  return [
    {
      name: '趣味予算500円',
      description: '趣味や制作活動のための予算を500円分解放する。',
      icon: '💰',
      category: '金銭',
      costMp: 500,
      rewardType: 'money',
      moneyAmount: 500,
      enabled: true,
    },
    {
      name: 'ゲーム時間30分追加',
      description: 'ゲームを楽しむ時間を30分追加する。',
      icon: '🎮',
      category: '時間',
      costMp: 100,
      rewardType: 'time',
      timeActivityName: 'ゲーム',
      timeMinutes: 30,
      enabled: true,
    },
    {
      name: 'ゲーム時間60分追加',
      description: 'ゲームを楽しむ時間を60分追加する。',
      icon: '🎮',
      category: '時間',
      costMp: 200,
      rewardType: 'time',
      timeActivityName: 'ゲーム',
      timeMinutes: 60,
      enabled: true,
    },
    {
      name: '制作素材購入予算1,000円',
      description: '制作に使う素材購入のための予算を1,000円分解放する。',
      icon: '🛒',
      category: '金銭',
      costMp: 1000,
      rewardType: 'money',
      moneyAmount: 1000,
      enabled: true,
    },
    {
      name: '好きな映画を観る',
      description: '好きな映画を1本観る時間を自分に許可する。',
      icon: '🎬',
      category: '自由',
      costMp: 200,
      rewardType: 'free',
      enabled: true,
    },
  ];
}

module.exports = { createDefaultState, buildRewardSampleSpecs, createSampleShopItems };
