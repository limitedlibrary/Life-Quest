'use strict';

const { formatMonthKey } = require('./periods');

const MAX_CARRY_OVER_MONTHS = 60; // 繰り越し計算の暴走防止（約5年分で十分）

function nextMonthKey(key) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  d.setMonth(d.getMonth() + 1);
  return formatMonthKey(d);
}

// 金銭報酬の交換は、交換した時点の月（budgetPeriodKey）に固定して予算を消費する。
// 月をまたいで未使用のまま残っても、消費額の計算は交換時点の月に紐づいたまま変わらない。
function computeMonthConsumption(redemptions, monthKey) {
  let reserved = 0; // 交換済み・未使用
  let used = 0; // 使用済み
  for (const r of redemptions) {
    if (r.rewardTypeSnapshot !== 'money') continue;
    if (r.budgetPeriodKey !== monthKey) continue;
    if (r.status === 'active') reserved += r.moneyAmountSnapshot;
    else if (r.status === 'used') used += r.moneyAmountSnapshot;
    // cancelled は消費額に含めない（returnされたMPと同様、予算も解放されている）
  }
  return { reserved, used, consumed: reserved + used };
}

// その月に「有効だった」予算設定を履歴から求める。
// history は [{ effectiveMonthKey, monthlyBudgetYen, mpToYenRate, carryOverUnused }] を
// effectiveMonthKey 昇順で並べたもの。該当月以前で最新のものを採用し、
// それより前の履歴が無ければ最も古い履歴（＝最初に記録された設定）を使う。
// history が空の場合は現在の budget をそのまま使う（旧データ・移行直後の互換用）。
function getEffectiveBudgetConfig(history, budget, monthKey) {
  if (!history || history.length === 0) return budget;
  const sorted = [...history].sort((a, b) => (a.effectiveMonthKey < b.effectiveMonthKey ? -1 : 1));
  let chosen = sorted[0];
  for (const entry of sorted) {
    if (entry.effectiveMonthKey <= monthKey) chosen = entry;
    else break;
  }
  return chosen;
}

// 繰り越し設定が有効な場合、過去の未消費分を順番に積み上げてその月の予算枠を算出する。
// 重要：各月の予算枠は「その月の時点で有効だった設定（history）」を使って計算する。
// 現在の設定（budget）だけを使って過去の月まで遡って再計算すると、予算設定を変更した際に
// 既に確定しているはずの過去の繰り越し額まで変わってしまう（Ver.0.2で確認された不具合）。
function computeBudgetAllowance(budget, redemptions, targetMonthKey, history) {
  const targetConfig = getEffectiveBudgetConfig(history, budget, targetMonthKey);
  if (!targetConfig.carryOverUnused) return targetConfig.monthlyBudgetYen;

  const moneyMonths = redemptions
    .filter((r) => r.rewardTypeSnapshot === 'money')
    .map((r) => r.budgetPeriodKey)
    .filter(Boolean);
  if (moneyMonths.length === 0) return targetConfig.monthlyBudgetYen;

  let cursor = moneyMonths.sort()[0];
  let cursorConfig = getEffectiveBudgetConfig(history, budget, cursor);
  let allowance = cursorConfig.monthlyBudgetYen;
  let iterations = 0;
  while (cursor < targetMonthKey && iterations < MAX_CARRY_OVER_MONTHS) {
    const consumption = computeMonthConsumption(redemptions, cursor);
    const leftover = cursorConfig.carryOverUnused ? Math.max(0, allowance - consumption.consumed) : 0;
    cursor = nextMonthKey(cursor);
    cursorConfig = getEffectiveBudgetConfig(history, budget, cursor);
    allowance = cursorConfig.monthlyBudgetYen + leftover;
    iterations += 1;
  }
  return allowance;
}

function computeBudgetSummary(budget, redemptions, now, history) {
  const monthKey = formatMonthKey(now || new Date());
  const allowance = computeBudgetAllowance(budget, redemptions, monthKey, history);
  const { reserved, used } = computeMonthConsumption(redemptions, monthKey);
  return {
    monthKey,
    allowance,
    reserved,
    used,
    remaining: allowance - reserved - used,
  };
}

module.exports = {
  nextMonthKey,
  computeMonthConsumption,
  getEffectiveBudgetConfig,
  computeBudgetAllowance,
  computeBudgetSummary,
};
