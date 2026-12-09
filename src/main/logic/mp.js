'use strict';

// ミッションポイント（MP）に関する純粋関数群。Electronに依存しない。
// 所持MP・累計獲得MP・累計消費MPは、個々の取引履歴（mpTransactions）から都度導出する。
// これにより、活動履歴からクエスト進捗を導出する既存の設計と同じ「履歴が根拠」という考え方を保てる。

// 取引種別ごとに「新たな獲得」「新たな消費」「その巻き戻し（反対側を打ち消す）」のどちらかを明示する。
// 単純に金額の符号だけで累計獲得/累計消費を仕分けると、交換キャンセルの返還（符号は+）が
// 誤って累計獲得MPに加算されてしまう（Ver.0.2で確認された不具合）。取引typeで仕分けることで、
// 「交換キャンセルの返還」は累計消費を減らす（元の交換の消費を打ち消す）扱いにし、
// 「報酬取り消し」は累計獲得を減らす（元の報酬付与を打ち消す）扱いにする。
function computeMpSummary(transactions) {
  let balance = 0;
  let totalEarned = 0;
  let totalSpent = 0;
  for (const t of transactions) {
    balance += t.amount;
    switch (t.type) {
      case 'quest-reward':
      case 'achievement-reward':
        totalEarned += t.amount; // 常に正の値
        break;
      case 'redemption':
        totalSpent += -t.amount; // 常に負の値
        break;
      case 'redemption-cancel':
        totalSpent -= t.amount; // 常に正の値（元の交換消費を打ち消す）
        break;
      case 'reward-revoke':
        totalEarned += t.amount; // 常に負の値（元の報酬獲得を打ち消す）
        break;
      default:
        // 手動調整など、種別から獲得/消費が自明でないものは金額の符号で仕分ける
        if (t.amount > 0) totalEarned += t.amount;
        else if (t.amount < 0) totalSpent += -t.amount;
    }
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
