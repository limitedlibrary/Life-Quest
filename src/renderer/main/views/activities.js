'use strict';

import { escapeHtml, openModal, closeModal, confirmDialog, iconPickerHtml, wireIconPicker } from '../util.js';

export async function renderActivities(root) {
  const [activitiesActive, activitiesAll] = await Promise.all([
    window.api.activities.list({ includeArchived: false }),
    window.api.activities.list({ includeArchived: true }),
  ]);
  const archived = activitiesAll.filter((a) => a.archived);

  root.innerHTML = `
    <div class="view-header">
      <div>
        <div class="view-title">📊 活動カウンター</div>
        <div class="view-sub">記録する活動項目を自由に作成・編集できます</div>
      </div>
      <button class="btn primary" id="btn-new-activity">＋ 新しい活動を作成</button>
    </div>

    <div class="panel">
      <div class="panel-title">有効な活動項目</div>
      ${activitiesTableHtml(activitiesActive)}
    </div>

    ${archived.length > 0 ? `
    <div class="panel">
      <div class="panel-title">非表示にした活動項目</div>
      ${activitiesTableHtml(archived, true)}
    </div>` : ''}
  `;

  root.querySelector('#btn-new-activity').addEventListener('click', () => openActivityForm());

  root.querySelectorAll('[data-action="edit"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const activity = activitiesAll.find((a) => a.id === btn.dataset.id);
      openActivityForm(activity);
    });
  });
  root.querySelectorAll('[data-action="archive"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await window.api.activities.update(btn.dataset.id, { archived: true });
    });
  });
  root.querySelectorAll('[data-action="unarchive"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await window.api.activities.update(btn.dataset.id, { archived: false });
    });
  });
  root.querySelectorAll('[data-action="delete"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog(
        'この活動カウンターを完全に削除します。関連する活動履歴・クエスト・実績もすべて削除されます。元に戻せません。続行しますか？'
      );
      if (ok) await window.api.activities.remove(btn.dataset.id);
    });
  });
  root.querySelectorAll('[data-action="toggle-widget"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const activity = activitiesAll.find((a) => a.id === btn.dataset.id);
      await window.api.activities.update(btn.dataset.id, { showInWidget: !activity.showInWidget });
    });
  });
}

function activitiesTableHtml(list, isArchived = false) {
  if (list.length === 0) return '<div class="empty-state">まだ活動項目がありません</div>';
  return `
    <table class="data-table">
      <thead>
        <tr>
          <th></th><th>活動名</th><th>カテゴリー</th><th>単位</th><th>加算数</th><th>ウィジェット表示</th><th></th>
        </tr>
      </thead>
      <tbody>
        ${list
          .map(
            (a) => `
          <tr>
            <td style="font-size:18px;">${a.icon || '⭐'}</td>
            <td>${escapeHtml(a.name)}<div style="font-size:11px;color:var(--text-dim)">${escapeHtml(a.description || '')}</div></td>
            <td>${escapeHtml(a.category || '')}</td>
            <td>${escapeHtml(a.unit || '')}</td>
            <td>${a.incrementValue}</td>
            <td>
              ${isArchived ? '-' : `<button class="btn small ${a.showInWidget ? 'gold' : ''}" data-action="toggle-widget" data-id="${a.id}">${a.showInWidget ? '表示中' : '非表示'}</button>`}
            </td>
            <td class="row-actions">
              ${isArchived
                ? `<button class="btn small" data-action="unarchive" data-id="${a.id}">再表示</button>`
                : `<button class="btn small" data-action="edit" data-id="${a.id}">編集</button>
                   <button class="btn small" data-action="archive" data-id="${a.id}">非表示</button>`}
              <button class="btn small danger" data-action="delete" data-id="${a.id}">削除</button>
            </td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>
  `;
}

function openActivityForm(activity) {
  const isEdit = !!activity;
  const bodyHtml = `
    <form id="activity-form">
      <div class="form-row">
        <label>活動名</label>
        <input type="text" name="name" required value="${escapeHtml(activity?.name || '')}" placeholder="例: モデル完成" />
      </div>
      <div class="form-row">
        <label>説明</label>
        <textarea name="description">${escapeHtml(activity?.description || '')}</textarea>
      </div>
      <div class="form-grid">
        <div class="form-row">
          <label>カテゴリー</label>
          <input type="text" name="category" value="${escapeHtml(activity?.category || '')}" placeholder="例: 3D制作" />
        </div>
        <div class="form-row">
          <label>単位</label>
          <input type="text" name="unit" value="${escapeHtml(activity?.unit || '回')}" placeholder="回・体・本・個 など" />
        </div>
      </div>
      <div class="form-row">
        <label>アイコン</label>
        <input type="text" name="icon" maxlength="4" value="${escapeHtml(activity?.icon || '⭐')}" style="width:60px;" />
        ${iconPickerHtml('activity-icon', activity?.icon)}
      </div>
      <div class="form-row">
        <label>1回の操作で加算する数値</label>
        <input type="number" name="incrementValue" min="1" value="${activity?.incrementValue || 1}" style="width:100px;" />
      </div>
      <div class="form-row checkbox-row">
        <input type="checkbox" id="show-in-widget" name="showInWidget" ${activity?.showInWidget !== false ? 'checked' : ''} />
        <label for="show-in-widget">常駐ウィジェットに表示する</label>
      </div>
      <div class="form-actions">
        <button type="button" class="btn" id="cancel-btn">キャンセル</button>
        <button type="submit" class="btn primary">${isEdit ? '更新する' : '作成する'}</button>
      </div>
    </form>
  `;

  openModal(isEdit ? '活動カウンターを編集' : '新しい活動カウンターを作成', bodyHtml, {
    onMount: (body) => {
      const iconInput = body.querySelector('input[name="icon"]');
      wireIconPicker(body, 'activity-icon', iconInput);
      body.querySelector('#cancel-btn').addEventListener('click', closeModal);
      body.querySelector('#activity-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const input = {
          name: fd.get('name'),
          description: fd.get('description'),
          category: fd.get('category'),
          unit: fd.get('unit'),
          icon: fd.get('icon'),
          incrementValue: Number(fd.get('incrementValue')) || 1,
          showInWidget: fd.get('showInWidget') === 'on',
        };
        if (isEdit) {
          await window.api.activities.update(activity.id, input);
        } else {
          await window.api.activities.create(input);
        }
        closeModal();
      });
    },
  });
}
