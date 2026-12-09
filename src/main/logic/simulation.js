'use strict';

// マスターデータ（クエスト・実績・報酬交換所・報酬予算）から、ゲームバランスの簡易な
// 見積りを計算する。あくまで目安であり、厳密なシミュレーターではない――実際の活動ペースや
// プレイ状況は反映せず、「対象となるクエスト・実績をすべて達成した場合」の最大値を見積もる。
// Electronに依存しない純粋関数群。

function rewardMpOf(row) {
  if (!row.reward || !row.reward.enabled) return 0;
  const mpItem = (row.reward.items || []).find((i) => i.type === 'mp');
  return mpItem ? mpItem.amount : 0;
}

// クエスト種別ごとに、1期間あたり得られるMPを合算する。同じ対象活動のクエストが複数あっても
// （例：同じ活動のデイリーとウィークリー）、それぞれ独立したクエストとして正しく加算する。
function summarizeQuestMpByType(quests) {
  const mpByType = { daily: 0, weekly: 0, monthly: 0, season: 0, main: 0 };
  const countByType = { daily: 0, weekly: 0, monthly: 0, season: 0, main: 0 };
  for (const quest of quests) {
    if (quest.archived) continue;
    if (!(quest.type in mpByType)) continue;
    mpByType[quest.type] += rewardMpOf(quest);
    countByType[quest.type] += 1;
  }
  return { mpByType, countByType };
}

// 1日・1週間・1ヶ月で得られるMPの見積り（有効な全クエストを達成した場合の最大値）。
// デイリーを7倍・30倍するなどの粗い近似で、週間・月間クエストと足し合わせる。
function estimateRecurringMpPerPeriod(quests) {
  const { mpByType, countByType } = summarizeQuestMpByType(quests);
  const perDay = mpByType.daily;
  const perWeek = mpByType.daily * 7 + mpByType.weekly;
  const perMonth = mpByType.daily * 30 + mpByType.weekly * 4 + mpByType.monthly;
  return { perDay, perWeek, perMonth, mpByType, countByType };
}

// 実績は繰り返し取得できない「一度だけ」のMPなので、クエスト（継続的に得られるMP）とは
// 別枠で合計する。
function estimateOneTimeAchievementMp(achievements) {
  const unlockable = (achievements || []).filter((a) => !a.archived);
  const total = unlockable.reduce((sum, a) => sum + rewardMpOf(a), 0);
  return { total, count: unlockable.length };
}

// 報酬交換所の各アイテムについて、必要MPと、デイリークエストのみで稼ぐ場合のおおよその
// 交換可能までの日数を見積る（粗い目安。1日あたりのMPが0の場合は見積り不可とする）。
function estimateShopAffordability(shopItems, mpPerDay) {
  return (shopItems || [])
    .filter((item) => item.enabled)
    .map((item) => ({
      id: item.id,
      name: item.name,
      costMp: item.costMp,
      roughDaysToAfford: mpPerDay > 0 ? Math.ceil(item.costMp / mpPerDay) : null,
    }));
}

// 月間に得られるMPの見積りを、MP→円レートで金額換算し、月間予算と比較する
// （あくまで「全クエスト達成時の最大値」との比較であり、実際の消費予測ではない）。
function compareAgainstBudget({ perMonthMp, mpToYenRate, monthlyBudgetYen }) {
  const estimatedMonthlyYen = perMonthMp * mpToYenRate;
  return {
    estimatedMonthlyYen,
    monthlyBudgetYen,
    withinBudget: estimatedMonthlyYen <= monthlyBudgetYen,
    difference: monthlyBudgetYen - estimatedMonthlyYen,
  };
}

// マスタードラフト全体から、簡易なゲームバランスの見積りをまとめて作る。
// draft: { quests, achievements, shopItems, rewardBudget }
function simulateBalance(draft) {
  const recurring = estimateRecurringMpPerPeriod(draft.quests || []);
  const oneTime = estimateOneTimeAchievementMp(draft.achievements || []);
  const shop = estimateShopAffordability(draft.shopItems || [], recurring.perDay);
  const budget = draft.rewardBudget
    ? compareAgainstBudget({
        perMonthMp: recurring.perMonth,
        mpToYenRate: draft.rewardBudget.mpToYenRate,
        monthlyBudgetYen: draft.rewardBudget.monthlyBudgetYen,
      })
    : null;
  return { recurring, oneTime, shop, budget };
}

module.exports = {
  rewardMpOf,
  summarizeQuestMpByType,
  estimateRecurringMpPerPeriod,
  estimateOneTimeAchievementMp,
  estimateShopAffordability,
  compareAgainstBudget,
  simulateBalance,
};
