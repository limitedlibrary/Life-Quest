'use strict';

// 期間（デイリー／ウィークリー／マンスリー／シーズン／メイン）の開始・終了日時とキーを計算する純粋関数群。
// Electron に依存しないため、プレーンな Node から直接テストできる。

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfWeek(date) {
  // 月曜日を週の開始日とする
  const d = startOfDay(date);
  const day = d.getDay(); // 0:日 .. 6:土
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diffToMonday);
  return d;
}

function startOfMonth(date) {
  const d = startOfDay(date);
  d.setDate(1);
  return d;
}

function addDays(date, amount) {
  const d = new Date(date);
  d.setDate(d.getDate() + amount);
  return d;
}

function addMonths(date, amount) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + amount);
  return d;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatMonthKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

const MIN_DATE = new Date(-8640000000000000);
const MAX_DATE = new Date(8640000000000000);

// quest: { type, startDate, endDate }
function getPeriodRange(type, now, quest) {
  const at = now ? new Date(now) : new Date();
  switch (type) {
    case 'daily': {
      const start = startOfDay(at);
      const end = addDays(start, 1);
      return { start, end, key: `daily:${formatDateKey(start)}` };
    }
    case 'weekly': {
      const start = startOfWeek(at);
      const end = addDays(start, 7);
      return { start, end, key: `weekly:${formatDateKey(start)}` };
    }
    case 'monthly': {
      const start = startOfMonth(at);
      const end = addMonths(start, 1);
      return { start, end, key: `monthly:${formatMonthKey(start)}` };
    }
    case 'season': {
      const start = quest && quest.startDate ? new Date(quest.startDate) : MIN_DATE;
      const end = quest && quest.endDate ? new Date(quest.endDate) : MAX_DATE;
      return { start, end, key: 'season' };
    }
    case 'main': {
      const start = quest && quest.startDate ? new Date(quest.startDate) : MIN_DATE;
      const end = quest && quest.endDate ? new Date(quest.endDate) : MAX_DATE;
      return { start, end, key: 'main' };
    }
    default:
      throw new Error(`unknown quest type: ${type}`);
  }
}

// periodKey から期間の開始・終了日時を逆算する（過去ログの編集・取り消し時の再計算に使用）。
function rangeFromPeriodKey(type, key, quest) {
  if (type === 'daily') {
    const [, dateStr] = key.split(':');
    const [y, m, d] = dateStr.split('-').map(Number);
    const start = new Date(y, m - 1, d, 0, 0, 0, 0);
    return { start, end: addDays(start, 1), key };
  }
  if (type === 'weekly') {
    const [, dateStr] = key.split(':');
    const [y, m, d] = dateStr.split('-').map(Number);
    const start = new Date(y, m - 1, d, 0, 0, 0, 0);
    return { start, end: addDays(start, 7), key };
  }
  if (type === 'monthly') {
    const [, dateStr] = key.split(':');
    const [y, m] = dateStr.split('-').map(Number);
    const start = new Date(y, m - 1, 1, 0, 0, 0, 0);
    return { start, end: addMonths(start, 1), key };
  }
  // season / main は固定区間なので quest から再取得する
  return getPeriodRange(type, new Date(), quest);
}

// 対象の活動ログから、このクエストに関係する期間キーの集合を洗い出す（遡っての編集・取り消しに対応するため）。
function collectRelevantPeriodRanges(quest, logs, now, existingPeriodKeys) {
  const ranges = new Map();
  const current = getPeriodRange(quest.type, now, quest);
  ranges.set(current.key, current);

  if (quest.type === 'daily' || quest.type === 'weekly' || quest.type === 'monthly') {
    for (const log of logs) {
      if (log.activityId !== quest.activityId) continue;
      const r = getPeriodRange(quest.type, log.timestamp, quest);
      if (!ranges.has(r.key)) ranges.set(r.key, r);
    }
    if (existingPeriodKeys) {
      for (const key of existingPeriodKeys) {
        if (!ranges.has(key)) ranges.set(key, rangeFromPeriodKey(quest.type, key, quest));
      }
    }
  }
  return [...ranges.values()];
}

module.exports = {
  startOfDay,
  startOfWeek,
  startOfMonth,
  addDays,
  addMonths,
  formatDateKey,
  formatMonthKey,
  getPeriodRange,
  rangeFromPeriodKey,
  collectRelevantPeriodRanges,
  MIN_DATE,
  MAX_DATE,
};
