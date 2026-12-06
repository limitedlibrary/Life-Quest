'use strict';

// ミッションポイント（MP）に関する純粋関数群。Electronに依存しない。
// 所持MP・累計獲得MP・累計消費MPは、個々の取引履歴（mpTransactions）から都度導出する。
// これにより、活動履歴からクエスト進捗を導出する既存の設計と同じ「履歴が根拠」という考え方を保てる。

function computeMpSummary(transactions) {
  let balance = 0;
  let totalEarned = 0;
  let totalSpent = 0;
  for (const t of transactions) {
    balance += t.amount;
    if (t.amount > 0) totalEarned += t.amount;
    else if (t.amount < 0) totalSpent += -t.amount;
  }
  return { balance, totalEarned, totalSpent };
}

function sumMpInRange(transactions, start, end) {
  const startMs = start.getTime();
  const endMs = end.getTime();
  let total = 0;
  for (const t of transactions) {
    const time = new Date(t.timestamp).getTime();
    if (time >= startMs && time < endMs && t.amount > 0) total += t.amount;
  }
  return total;
}

// このグラント（クエスト／実績の報酬）に含まれるMP量の合計
function sumMpInRewardItems(items) {
  if (!items) return 0;
  return items.filter((i) => i.type === 'mp').reduce((acc, i) => acc + (Number(i.amount) || 0), 0);
}

module.exports = { computeMpSummary, sumMpInRange, sumMpInRewardItems };
