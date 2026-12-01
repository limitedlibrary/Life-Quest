'use strict';

const { startOfWeek, addDays, formatDateKey } = require('./periods');

function logsInRange(logs, start, end) {
  const s = start.getTime();
  const e = end.getTime();
  return logs.filter((l) => {
    const t = new Date(l.timestamp).getTime();
    return t >= s && t < e;
  });
}

function sumAmount(logs) {
  return logs.reduce((acc, l) => acc + l.amount, 0);
}

function aggregateByDay(logs, start, end) {
  const days = [];
  let cursor = new Date(start);
  while (cursor.getTime() < end.getTime()) {
    const dayStart = new Date(cursor);
    const dayEnd = addDays(dayStart, 1);
    const dayLogs = logsInRange(logs, dayStart, dayEnd);
    days.push({ date: formatDateKey(dayStart), count: sumAmount(dayLogs), entries: dayLogs.length });
    cursor = dayEnd;
  }
  return days;
}

function aggregateByActivity(logs, activities) {
  const byId = new Map(activities.map((a) => [a.id, a]));
  const totals = new Map();
  for (const log of logs) {
    const prev = totals.get(log.activityId) || 0;
    totals.set(log.activityId, prev + log.amount);
  }
  return [...totals.entries()]
    .map(([activityId, total]) => ({
      activityId,
      activity: byId.get(activityId) || null,
      total,
    }))
    .sort((a, b) => b.total - a.total);
}

// 任意の期間指定の集計
function summarizeRange(state, start, end) {
  const logs = logsInRange(state.activityLogs, start, end);
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    totalCount: sumAmount(logs),
    byDay: aggregateByDay(logs, start, end),
    byActivity: aggregateByActivity(logs, state.activities),
  };
}

function buildWeeklyReview(state, now) {
  const at = now ? new Date(now) : new Date();
  const thisWeekStart = startOfWeek(at);
  const thisWeekEnd = addDays(thisWeekStart, 7);
  const lastWeekStart = addDays(thisWeekStart, -7);
  const lastWeekEnd = thisWeekStart;

  const thisWeek = summarizeRange(state, thisWeekStart, thisWeekEnd);
  const lastWeek = summarizeRange(state, lastWeekStart, lastWeekEnd);

  const questById = new Map(state.quests.map((q) => [q.id, q]));
  const achievementById = new Map(state.achievements.map((a) => [a.id, a]));

  const questsCompletedThisWeek = state.questCompletions
    .filter((c) => {
      const t = new Date(c.completedAt).getTime();
      return t >= thisWeekStart.getTime() && t < thisWeekEnd.getTime();
    })
    .map((c) => ({ completion: c, quest: questById.get(c.questId) || null }))
    .filter((e) => e.quest);

  const achievementsUnlockedThisWeek = state.achievementUnlocks
    .filter((u) => {
      const t = new Date(u.unlockedAt).getTime();
      return t >= thisWeekStart.getTime() && t < thisWeekEnd.getTime();
    })
    .map((u) => ({ unlock: u, achievement: achievementById.get(u.achievementId) || null }))
    .filter((e) => e.achievement);

  return {
    thisWeek,
    lastWeek,
    diff: thisWeek.totalCount - lastWeek.totalCount,
    questsCompletedThisWeek,
    achievementsUnlockedThisWeek,
  };
}

function formatReviewMarkdown(review, activities) {
  const byId = new Map(activities.map((a) => [a.id, a]));
  const lines = [];
  lines.push('# 週次振り返り');
  lines.push('');
  lines.push(`- 今週の活動回数: ${review.thisWeek.totalCount}`);
  lines.push(`- 先週の活動回数: ${review.lastWeek.totalCount}`);
  const diffStr = review.diff > 0 ? `+${review.diff}` : `${review.diff}`;
  lines.push(`- 先週との比較: ${diffStr}`);
  lines.push('');
  lines.push('## 活動項目ごとの集計（今週）');
  if (review.thisWeek.byActivity.length === 0) {
    lines.push('- （記録なし）');
  } else {
    for (const row of review.thisWeek.byActivity) {
      const name = row.activity ? row.activity.name : '(削除済み活動)';
      const unit = row.activity ? row.activity.unit : '';
      lines.push(`- ${name}: ${row.total}${unit}`);
    }
  }
  lines.push('');
  lines.push('## 日付ごとの活動記録（今週）');
  for (const d of review.thisWeek.byDay) {
    lines.push(`- ${d.date}: ${d.count}`);
  }
  lines.push('');
  lines.push('## 今週達成したクエスト');
  if (review.questsCompletedThisWeek.length === 0) {
    lines.push('- （なし）');
  } else {
    for (const e of review.questsCompletedThisWeek) {
      lines.push(`- ${e.quest.icon || ''} ${e.quest.name}`);
    }
  }
  lines.push('');
  lines.push('## 今週解除した実績');
  if (review.achievementsUnlockedThisWeek.length === 0) {
    lines.push('- （なし）');
  } else {
    for (const e of review.achievementsUnlockedThisWeek) {
      lines.push(`- ${e.achievement.icon || ''} ${e.achievement.name}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

module.exports = {
  logsInRange,
  sumAmount,
  aggregateByDay,
  aggregateByActivity,
  summarizeRange,
  buildWeeklyReview,
  formatReviewMarkdown,
};
