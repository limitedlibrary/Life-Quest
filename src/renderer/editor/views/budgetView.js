'use strict';

// 報酬予算設定（Ver.0.2から既存の単一レコード）をエディターからも編集できるようにする画面。

import { escapeHtml, showToast } from '../util.js';

export function renderBudgetView(container, { ctx }) {
  const schema = ctx.schemaBundle.budget;
  const budget = ctx.draft.rewardBudget;

  const rowsHtml = schema.fields
    .map((field) => {
      const value = budget[field.key];
      let input;
      if (field.type === 'boolean') {
        input = `<input type="checkbox" name="${field.key}" ${value ? 'checked' : ''} />`;
      } else if (field.type === 'number') {
        input = `<input type="number" name="${field.key}" value="${escapeHtml(value)}" ${field.min != null ? `min="${field.min}"` : ''} step="any" />`;
      } else {
        input = `<input type="text" name="${field.key}" value="${escapeHtml(value)}" />`;
      }
      return `<div class="form-row"><label>${escapeHtml(field.label)}</label>${input}</div>`;
    })
    .join('');

  container.innerHTML = `
    <div class="view-toolbar">
      <span class="hint">報酬予算設定は、エディターの「反映」を押すまでゲーム本体には適用されません。</span>
      <button class="btn" id="btn-undo" ${ctx.canUndo('rewardBudget') ? '' : 'disabled'}>↺ 元に戻す</button>
    </div>
    <form id="budget-form" class="form-grid budget-form">
      ${rowsHtml}
      <div class="form-actions"><button type="submit" class="btn primary">この内容でドラフトに反映</button></div>
    </form>
  `;

  container.querySelector('#budget-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    ctx.pushUndo('rewardBudget');
    for (const field of schema.fields) {
      if (field.type === 'boolean') ctx.draft.rewardBudget[field.key] = fd.get(field.key) === 'on';
      else if (field.type === 'number') ctx.draft.rewardBudget[field.key] = Number(fd.get(field.key));
      else ctx.draft.rewardBudget[field.key] = fd.get(field.key);
    }
    ctx.markDirty();
    showToast('ドラフトを更新しました（まだゲーム本体には反映されていません）');
    ctx.renderActiveTab();
  });

  container.querySelector('#btn-undo').addEventListener('click', () => {
    if (ctx.undo('rewardBudget')) ctx.renderActiveTab();
  });
}
