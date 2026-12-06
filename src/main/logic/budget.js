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

// 繰り越し設定が有効な場合、過去の未消費分を順番に積み上げてその月の予算枠を算出する。
function computeBudgetAllowance(budget, redemptions, targetMonthKey) {
  if (!budget.carryOverUnused) return budget.monthlyBudgetYen;

  const moneyMonths = redemptions
    .filter((r) => r.rewardTypeSnapshot === 'money')
    .map((r) => r.budgetPeriodKey)
    .filter(Boolean);
  if (moneyMonths.length === 0) return budget.monthlyBudgetYen;

  let cursor = moneyMonths.sort()[0];
  let allowance = budget.monthlyBudgetYen;
  let iterations = 0;
  while (cursor < targetMonthKey && iterations < MAX_CARRY_OVER_MONTHS) {
    const consumption = computeMonthConsumption(redemptions, cursor);
    const leftover = Math.max(0, allowance - consumption.consumed);
    cursor = nextMonthKey(cursor);
    allowance = budget.monthlyBudgetYen + leftover;
    iterations += 1;
  }
  return allowance;
}

function computeBudgetSummary(budget, redemptions, now) {
  const monthKey = formatMonthKey(now || new Date());
  const allowance = computeBudgetAllowance(budget, redemptions, monthKey);
  const { reserved, used } = computeMonthConsumption(redemptions, monthKey);
  return {
    monthKey,
    allowance,
    reserved,
    used,
    remaining: allowance - reserved - used,
  };
}

module.exports = { nextMonthKey, computeMonthConsumption, computeBudgetAllowance, computeBudgetSummary };
