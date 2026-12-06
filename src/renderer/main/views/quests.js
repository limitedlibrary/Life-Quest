'use strict';

import {
  escapeHtml,
  openModal,
  closeModal,
  confirmDialog,
  iconPickerHtml,
  wireIconPicker,
  QUEST_TYPE_LABELS,
  toDatetimeLocalValue,
  rewardFormHtml,
  wireRewardForm,
  readRewardFromForm,
  rewardBadgeHtml,
} from '../util.js';

export async function renderQuests(root) {
  const [questsWithProgress, allQuests, activities] = await Promise.all([
    window.api.quests.list({}),
    window.api.quests.list({ includeArchived: true }),
    window.api.activities.list({ includeArchived: true }),
  ]);

  const archived = allQuests.filter((q) => q.quest.archived).map((q) => q.quest);
  const activityById = new Map(activities.map((a) => [a.id, a]));

  const groups = ['daily', 'weekly', 'monthly', 'season', 'main'];

  root.innerHTML = `
    <div class="view-header">
      <div>
        <div class="view-title">⚔️ クエスト</div>
        <div class="view-sub">デイリー・ウィークリー・マンスリー・シーズン・メインクエストを管理します</div>
      </div>
      <button class="btn primary" id="btn-new-quest">＋ 新しいクエストを作成</button>
    </div>

    ${groups
      .map((type) => {
        const list = questsWithProgress.filter((q) => q.quest.type === type);
        if (list.length === 0) return '';
        return `
        <div class="panel">
          <div class="panel-title">${QUEST_TYPE_LABELS[type]}クエスト</div>
          <div class="grid cols-3">
            ${list.map(({ quest, progress }) => questCardHtml(quest, progress, activityById)).join('')}
          </div>
        </div>`;
      })
      .join('')}

    ${questsWithProgress.length === 0 ? '<div class="empty-state">まだクエストがありません</div>' : ''}

    ${archived.length > 0 ? `
    <div class="panel">
      <div class="panel-title">無効化したクエスト</div>
      <div class="grid cols-3">
        ${archived.map((q) => `
          <div class="quest-card">
            <div class="quest-card-head">
              <div class="quest-card-title">${q.icon || ''} ${escapeHtml(q.name)}</div>
              <div class="quest-card-type">${QUEST_TYPE_LABELS[q.type]}</div>
            </div>
            <div class="row-actions">
              <button class="btn small" data-action="unarchive" data-id="${q.id}">再開</button>
              <button class="btn small danger" data-action="delete" data-id="${q.id}">削除</button>
            </div>
          </div>`).join('')}
      </div>
    </div>` : ''}
  `;

  root.querySelector('#btn-new-quest').addEventListener('click', () => openQuestForm(null, activities));
  root.querySelectorAll('[data-action="edit"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const quest = allQuests.find((q) => q.quest.id === btn.dataset.id).quest;
      openQuestForm(quest, activities);
    });
  });
  root.querySelectorAll('[data-action="archive"]').forEach((btn) => {
    btn.addEventListener('click', async () => window.api.quests.update(btn.dataset.id, { archived: true }));
  });
  root.querySelectorAll('[data-action="unarchive"]').forEach((btn) => {
    btn.addEventListener('click', async () => window.api.quests.update(btn.dataset.id, { archived: false }));
  });
  root.querySelectorAll('[data-action="delete"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog('このクエストを削除します。活動履歴そのものは削除されません。続行しますか？');
      if (ok) await window.api.quests.remove(btn.dataset.id);
    });
  });
}

function questCardHtml(quest, progress, activityById) {
  const activity = activityById.get(quest.activityId);
  const pct = Math.min(100, Math.round((progress.current / Math.max(1, progress.target)) * 100));
  return `
    <div class="quest-card ${progress.isCompleted ? 'completed' : ''}">
      <div class="quest-card-head">
        <div class="quest-card-title">${quest.icon || ''} ${escapeHtml(quest.name)}</div>
        <div class="quest-card-type">${QUEST_TYPE_LABELS[quest.type]}</div>
      </div>
      <div class="quest-card-desc">${escapeHtml(quest.description || '')}</div>
      <div style="font-size:11px;color:var(--text-dim);margin-bottom:6px;">対象: ${activity ? `${activity.icon || ''} ${escapeHtml(activity.name)}` : '(削除済み)'}</div>
      ${rewardBadgeHtml(quest.reward) ? `<div style="margin-bottom:6px;">${rewardBadgeHtml(quest.reward)}</div>` : ''}
      <div class="quest-card-progress-label">
        <span>${progress.current} / ${progress.target}</span>
        <span>${progress.isCompleted ? '達成！' : ''}</span>
      </div>
      <div class="progress-bar"><div class="progress-fill ${progress.isCompleted ? 'complete' : ''}" style="width:${pct}%"></div></div>
      <div class="row-actions" style="margin-top:10px;">
        <button class="btn small" data-action="edit" data-id="${quest.id}">編集</button>
        <button class="btn small" data-action="archive" data-id="${quest.id}">無効化</button>
        <button class="btn small danger" data-action="delete" data-id="${quest.id}">削除</button>
      </div>
    </div>
  `;
}

function openQuestForm(quest, activities) {
  const isEdit = !!quest;
  const activityOptions = activities
    .map((a) => `<option value="${a.id}" ${quest?.activityId === a.id ? 'selected' : ''}>${escapeHtml(a.icon || '')} ${escapeHtml(a.name)}</option>`)
    .join('');
  const typeOptions = Object.entries(QUEST_TYPE_LABELS)
    .map(([value, label]) => `<option value="${value}" ${quest?.type === value ? 'selected' : ''}>${label}</option>`)
    .join('');

  const bodyHtml = `
    <form id="quest-form">
      <div class="form-row">
        <label>クエスト名</label>
        <input type="text" name="name" required value="${escapeHtml(quest?.name || '')}" />
      </div>
      <div class="form-row">
        <label>説明</label>
        <textarea name="description">${escapeHtml(quest?.description || '')}</textarea>
      </div>
      <div class="form-grid">
        <div class="form-row">
          <label>クエスト種別</label>
          <select name="type" id="quest-type">${typeOptions}</select>
        </div>
        <div class="form-row">
          <label>対象の活動カウンター</label>
          <select name="activityId">${activityOptions}</select>
        </div>
      </div>
      <div class="form-row">
        <label>達成に必要な回数</label>
        <input type="number" name="targetCount" min="1" value="${quest?.targetCount || 1}" style="width:100px;" />
      </div>
      <div id="date-fields" class="form-grid"></div>
      <div class="form-row">
        <label>アイコン</label>
        <input type="text" name="icon" maxlength="4" value="${escapeHtml(quest?.icon || '⚔️')}" style="width:60px;" />
        ${iconPickerHtml('quest-icon', quest?.icon)}
      </div>
      ${rewardFormHtml(quest?.reward)}
      <div class="form-actions">
        <button type="button" class="btn" id="cancel-btn">キャンセル</button>
        <button type="submit" class="btn primary">${isEdit ? '更新する' : '作成する'}</button>
      </div>
    </form>
  `;

  openModal(isEdit ? 'クエストを編集' : '新しいクエストを作成', bodyHtml, {
    onMount: (body) => {
      const iconInput = body.querySelector('input[name="icon"]');
      wireIconPicker(body, 'quest-icon', iconInput);
      wireRewardForm(body);
      body.querySelector('#cancel-btn').addEventListener('click', closeModal);

      const typeSelect = body.querySelector('#quest-type');
      const dateFields = body.querySelector('#date-fields');
      const renderDateFields = () => {
        const type = typeSelect.value;
        if (type === 'season') {
          dateFields.innerHTML = `
            <div class="form-row">
              <label>開始日</label>
              <input type="datetime-local" name="startDate" value="${toDatetimeLocalValue(quest?.startDate)}" />
            </div>
            <div class="form-row">
              <label>終了日</label>
              <input type="datetime-local" name="endDate" value="${toDatetimeLocalValue(quest?.endDate || new Date(Date.now() + 90 * 86400000).toISOString())}" />
            </div>`;
        } else if (type === 'main') {
          dateFields.innerHTML = `
            <div class="form-row">
              <label>期限（任意・空欄で期限なし）</label>
              <input type="datetime-local" name="endDate" value="${quest?.endDate ? toDatetimeLocalValue(quest.endDate) : ''}" />
            </div>`;
        } else {
          dateFields.innerHTML = '';
        }
      };
      renderDateFields();
      typeSelect.addEventListener('change', renderDateFields);

      body.querySelector('#quest-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const type = fd.get('type');
        const input = {
          name: fd.get('name'),
          description: fd.get('description'),
          type,
          activityId: fd.get('activityId'),
          targetCount: Number(fd.get('targetCount')) || 1,
          icon: fd.get('icon'),
          startDate: type === 'season' && fd.get('startDate') ? new Date(fd.get('startDate')).toISOString() : null,
          endDate: (type === 'season' || type === 'main') && fd.get('endDate') ? new Date(fd.get('endDate')).toISOString() : null,
          reward: readRewardFromForm(fd),
        };
        if (isEdit) {
          await window.api.quests.update(quest.id, input);
        } else {
          await window.api.quests.create(input);
        }
        closeModal();
      });
    },
  });
}
