'use strict';

const { getPeriodRange, collectRelevantPeriodRanges } = require('./periods');

// 活動履歴（activityLogs）だけを根拠に、クエストや実績の進捗を都度計算する。
// これにより「個別のカウント操作」が不要になり、取り消しや巻き戻しにも自然に対応できる。

function sumLogsInRange(logs, activityId, start, end) {
  const startMs = start.getTime();
  const endMs = end.getTime();
  let total = 0;
  for (const log of logs) {
    if (log.activityId !== activityId) continue;
    const t = new Date(log.timestamp).getTime();
    if (t >= startMs && t < endMs) total += log.amount;
  }
  return total;
}

function sumLogsTotal(logs, activityId) {
  let total = 0;
  for (const log of logs) {
    if (log.activityId === activityId) total += log.amount;
  }
  return total;
}

function computeQuestProgress(quest, logs, now) {
  const { start, end, key } = getPeriodRange(quest.type, now, quest);
  const current = sumLogsInRange(logs, quest.activityId, start, end);
  const target = quest.targetCount;
  return {
    questId: quest.id,
    periodKey: key,
    periodStart: start.toISOString(),
    periodEnd: end.toISOString(),
    current,
    target,
    isCompleted: target > 0 && current >= target,
  };
}

function computeAchievementStatus(achievement, logs) {
  const current = sumLogsTotal(logs, achievement.activityId);
  const target = achievement.requiredCount;
  return {
    achievementId: achievement.id,
    current,
    target,
    isUnlocked: target > 0 && current >= target,
  };
}

// このクエストに関係しうる全期間（現在の期間＋ログが存在する過去の期間＋既存の達成記録の期間）の進捗一覧を返す。
// 過去ログの編集・取り消しによる遡っての再計算に使う。
function computeAllRelevantPeriods(quest, logs, now, existingPeriodKeys) {
  const ranges = collectRelevantPeriodRanges(quest, logs, now, existingPeriodKeys);
  return ranges.map(({ start, end, key }) => {
    const current = sumLogsInRange(logs, quest.activityId, start, end);
    const target = quest.targetCount;
    return {
      questId: quest.id,
      periodKey: key,
      periodStart: start.toISOString(),
      periodEnd: end.toISOString(),
      current,
      target,
      isCompleted: target > 0 && current >= target,
    };
  });
}

module.exports = {
  sumLogsInRange,
  sumLogsTotal,
  computeQuestProgress,
  computeAchievementStatus,
  computeAllRelevantPeriods,
};
