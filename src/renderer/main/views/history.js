'use strict';

import { escapeHtml, formatDateTime, confirmDialog, openModal, closeModal, toDatetimeLocalValue } from '../util.js';

export async function renderHistory(root) {
  const [review, activities, logs] = await Promise.all([
    window.api.review.weekly(),
    window.api.activities.list({ includeArchived: true }),
    window.api.logs.list({}),
  ]);
  const activityById = new Map(activities.map((a) => [a.id, a]));

  root.innerHTML = `
    <div class="view-header">
      <div>
        <div class="view-title">📜 活動履歴・週次振り返り</div>
        <div class="view-sub">記録の確認・編集・集計ができます</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">週次振り返り</div>
      <div class="grid cols-2" style="margin-bottom:12px;">
        <div class="stat-card">
          <div class="stat-label">今週の活動回数</div>
          <div class="stat-value">${review.thisWeek.totalCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">先週との比較</div>
          <div class="stat-value" style="color:${review.diff >= 0 ? 'var(--success)' : 'var(--danger)'}">${review.diff > 0 ? '+' : ''}${review.diff}</div>
        </div>
      </div>
      <textarea class="markdown-output" id="review-markdown" readonly>${escapeHtml(review.markdown)}</textarea>
      <div class="form-actions">
        <button class="btn gold" id="copy-review">Markdownをコピー</button>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">任意期間の集計</div>
      <div class="toolbar">
        <input type="date" id="range-start" />
        <input type="date" id="range-end" />
        <button class="btn primary" id="btn-range-calc">集計する</button>
      </div>
      <div id="range-result"></div>
    </div>

    <div class="panel">
      <div class="panel-title">活動記録一覧（${logs.length}件）</div>
      <div class="toolbar">
        <select id="filter-activity">
          <option value="">すべての活動</option>
          ${activities.map((a) => `<option value="${a.id}">${escapeHtml(a.icon || '')} ${escapeHtml(a.name)}</option>`).join('')}
        </select>
      </div>
      <div id="log-table"></div>
    </div>
  `;

  root.querySelector('#copy-review').addEventListener('click', async () => {
    await navigator.clipboard.writeText(review.markdown);
    const btn = root.querySelector('#copy-review');
    const original = btn.textContent;
    btn.textContent = 'コピーしました！';
    setTimeout(() => (btn.textContent = original), 1500);
  });

  const today = new Date();
  const weekAgo = new Date(today.getTime() - 7 * 86400000);
  root.querySelector('#range-start').value = weekAgo.toISOString().slice(0, 10);
  root.querySelector('#range-end').value = today.toISOString().slice(0, 10);

  root.querySelector('#btn-range-calc').addEventListener('click', async () => {
    const start = root.querySelector('#range-start').value;
    const end = root.querySelector('#range-end').value;
    if (!start || !end) return;
    const endExclusive = new Date(end);
    endExclusive.setDate(endExclusive.getDate() + 1);
    const result = await window.api.review.range(new Date(start).toISOString(), endExclusive.toISOString());
    renderRangeResult(root.querySelector('#range-result'), result, activityById);
  });
  root.querySelector('#btn-range-calc').click();

  function renderLogTable(filterActivityId) {
    const filtered = filterActivityId ? logs.filter((l) => l.activityId === filterActivityId) : logs;
    const tableEl = root.querySelector('#log-table');
    if (filtered.length === 0) {
      tableEl.innerHTML = '<div class="empty-state">記録がありません</div>';
      return;
    }
    tableEl.innerHTML = `
      <table class="data-table">
        <thead><tr><th>日時</th><th>活動</th><th>加算数</th><th>メモ</th><th></th></tr></thead>
        <tbody>
          ${filtered
            .slice(0, 200)
            .map((log) => {
              const activity = activityById.get(log.activityId);
              return `
            <tr>
              <td>${formatDateTime(log.timestamp)}</td>
              <td>${activity ? `${activity.icon || ''} ${escapeHtml(activity.name)}` : '(削除済み)'}</td>
              <td>${log.amount}</td>
              <td>${escapeHtml(log.note || '')}</td>
              <td class="row-actions">
                <button class="btn small" data-action="edit-log" data-id="${log.id}">編集</button>
                <button class="btn small danger" data-action="delete-log" data-id="${log.id}">削除</button>
              </td>
            </tr>`;
            })
            .join('')}
        </tbody>
      </table>
      ${filtered.length > 200 ? `<div class="empty-state">最新200件のみ表示しています（全${filtered.length}件）</div>` : ''}
    `;

    tableEl.querySelectorAll('[data-action="delete-log"]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const ok = await confirmDialog('この活動記録を削除します。関連するクエスト・実績の進捗も再計算されます。続行しますか？');
        if (ok) await window.api.logs.remove(btn.dataset.id);
      });
    });
    tableEl.querySelectorAll('[data-action="edit-log"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const log = logs.find((l) => l.id === btn.dataset.id);
        openLogEditForm(log);
      });
    });
  }

  renderLogTable('');
  root.querySelector('#filter-activity').addEventListener('change', (e) => renderLogTable(e.target.value));
}

function renderRangeResult(container, result, activityById) {
  if (result.byActivity.length === 0) {
    container.innerHTML = '<div class="empty-state">この期間に記録はありません</div>';
    return;
  }
  container.innerHTML = `
    <div style="margin-bottom:10px;">合計: <strong>${result.totalCount}</strong> 件</div>
    <table class="data-table">
      <thead><tr><th>活動</th><th>合計</th></tr></thead>
      <tbody>
        ${result.byActivity
          .map((row) => {
            const activity = activityById.get(row.activityId);
            return `<tr><td>${activity ? `${activity.icon || ''} ${escapeHtml(activity.name)}` : '(削除済み)'}</td><td>${row.total}</td></tr>`;
          })
          .join('')}
      </tbody>
    </table>
  `;
}

function openLogEditForm(log) {
  const bodyHtml = `
    <form id="log-form">
      <div class="form-row">
        <label>日時</label>
        <input type="datetime-local" name="timestamp" value="${toDatetimeLocalValue(log.timestamp)}" />
      </div>
      <div class="form-row">
        <label>加算数</label>
        <input type="number" name="amount" min="1" value="${log.amount}" style="width:100px;" />
      </div>
      <div class="form-row">
        <label>メモ</label>
        <textarea name="note">${escapeHtml(log.note || '')}</textarea>
      </div>
      <div class="form-actions">
        <button type="button" class="btn" id="cancel-btn">キャンセル</button>
        <button type="submit" class="btn primary">更新する</button>
      </div>
    </form>
  `;
  openModal('活動記録を編集', bodyHtml, {
    onMount: (body) => {
      body.querySelector('#cancel-btn').addEventListener('click', closeModal);
      body.querySelector('#log-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        await window.api.logs.update(log.id, {
          timestamp: new Date(fd.get('timestamp')).toISOString(),
          amount: Number(fd.get('amount')) || 1,
          note: fd.get('note'),
        });
        closeModal();
      });
    },
  });
}
