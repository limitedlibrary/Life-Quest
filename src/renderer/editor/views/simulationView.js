'use strict';

// 簡易ゲームバランス確認画面。現在のドラフト（まだ未反映の内容も含む）を元に、
// クエスト種別ごとの獲得MP・実績の一度限りMP・報酬交換所の必要MP・予算との比較を表示する。
// あくまで目安であり、厳密なシミュレーターではないことを明示する。

import { escapeHtml } from '../util.js';

const QUEST_TYPE_LABELS = { daily: 'デイリー', weekly: 'ウィークリー', monthly: 'マンスリー', season: 'シーズン', main: 'メイン' };

export async function renderSimulationView(container, { ctx }) {
  container.innerHTML = `<p class="hint">計算中…</p>`;
  const result = await window.api.master.simulate(ctx.draft);
  const { recurring, oneTime, shop, budget } = result;

  const byTypeRows = Object.keys(QUEST_TYPE_LABELS)
    .map((type) => `<tr><td>${QUEST_TYPE_LABELS[type]}</td><td>${recurring.countByType[type]}件</td><td>${recurring.mpByType[type]}MP / 回</td></tr>`)
    .join('');

  const shopRows = shop
    .map(
      (item) =>
        `<tr><td>${escapeHtml(item.name)}</td><td>${item.costMp}MP</td><td>${item.roughDaysToAfford != null ? `約${item.roughDaysToAfford}日` : '―（デイリークエストのMPのみでは算出不可）'}</td></tr>`
    )
    .join('');

  container.innerHTML = `
    <div class="sim-notice">⚠️ これは簡易な見積りです。有効な全クエスト・実績を達成した場合の最大値を示すものであり、実際の消費予測ではありません。</div>
    <div class="sim-grid">
      <section class="sim-card">
        <h3>継続的に得られるMP（クエスト）</h3>
        <table class="sim-table">
          <thead><tr><th>種別</th><th>件数</th><th>1回あたりMP</th></tr></thead>
          <tbody>${byTypeRows}</tbody>
        </table>
        <ul class="sim-summary">
          <li>1日あたり：約 ${recurring.perDay} MP</li>
          <li>1週間あたり：約 ${recurring.perWeek} MP</li>
          <li>1ヶ月あたり：約 ${recurring.perMonth} MP</li>
        </ul>
      </section>
      <section class="sim-card">
        <h3>一度だけ得られるMP（実績）</h3>
        <p>有効な実績 ${oneTime.count} 件をすべて解除した場合：<strong>${oneTime.total} MP</strong></p>
        <p class="hint">クエストの継続的なMPとは別枠で集計しています。</p>
      </section>
      <section class="sim-card">
        <h3>報酬交換所：交換に必要なMP・目安日数</h3>
        <table class="sim-table">
          <thead><tr><th>報酬</th><th>必要MP</th><th>目安（デイリーのみで稼ぐ場合）</th></tr></thead>
          <tbody>${shopRows || '<tr><td colspan="3">有効な報酬がありません</td></tr>'}</tbody>
        </table>
      </section>
      ${budget ? `
      <section class="sim-card">
        <h3>月間予算との比較</h3>
        <p>月間で得られるMPを金額換算：約 ${budget.estimatedMonthlyYen} 円</p>
        <p>月間予算：${budget.monthlyBudgetYen} 円</p>
        <p class="${budget.withinBudget ? 'sim-ok' : 'sim-warn'}">
          ${budget.withinBudget ? `予算内に収まる見積りです（差額 約${budget.difference}円）` : `予算を超える可能性があります（超過 約${-budget.difference}円）`}
        </p>
      </section>` : ''}
    </div>
  `;
}
