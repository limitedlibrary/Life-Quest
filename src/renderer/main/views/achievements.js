'use strict';

import {
  escapeHtml,
  openModal,
  closeModal,
  confirmDialog,
  iconPickerHtml,
  wireIconPicker,
  rewardFormHtml,
  wireRewardForm,
  readRewardFromForm,
  rewardBadgeHtml,
} from '../util.js';

export async function renderAchievements(root) {
  const [achievementsWithProgress, activities] = await Promise.all([
    window.api.achievements.list({}),
    window.api.activities.list({ includeArchived: true }),
  ]);

  const byCategory = new Map();
  for (const entry of achievementsWithProgress) {
    const cat = entry.achievement.category || '（未分類）';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(entry);
  }

  root.innerHTML = `
    <div class="view-header">
      <div>
        <div class="view-title">🏆 実績</div>
        <div class="view-sub">同じ活動カウンターに複数の達成段階を設定できます</div>
      </div>
      <button class="btn primary" id="btn-new-achievement">＋ 新しい実績を作成</button>
    </div>

    ${achievementsWithProgress.length === 0 ? '<div class="empty-state">まだ実績がありません</div>' : ''}

    ${[...byCategory.entries()]
      .map(
        ([cat, list]) => `
      <div class="panel">
        <div class="panel-title">${escapeHtml(cat)}</div>
        <div class="grid cols-4">
          ${list.map((entry) => achievementCardHtml(entry)).join('')}
        </div>
      </div>`
      )
      .join('')}
  `;

  root.querySelector('#btn-new-achievement').addEventListener('click', () => openAchievementForm(null, activities));
  root.querySelectorAll('[data-action="edit"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const entry = achievementsWithProgress.find((e) => e.achievement.id === btn.dataset.id);
      openAchievementForm(entry.achievement, activities);
    });
  });
  root.querySelectorAll('[data-action="delete"]').forEach((btn) => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const ok = await confirmDialog('この実績を削除します。解除記録も削除されます。続行しますか？');
      if (ok) await window.api.achievements.remove(btn.dataset.id);
    });
  });
}

function achievementCardHtml({ achievement, status, unlock }) {
  const isLocked = !unlock;
  const mask = isLocked && achievement.hideUntilUnlocked;
  const name = mask ? '？？？' : achievement.name;
  const desc = mask ? '条件を満たすと詳細が表示されます' : achievement.description;
  const icon = mask ? '🔒' : achievement.icon || '🏆';

  return `
    <div class="achievement-card ${isLocked ? 'locked' : 'unlocked'}">
      ${isLocked ? '<span class="lock-badge">🔒</span>' : ''}
      <div class="achievement-icon">${icon}</div>
      <div class="achievement-name">${escapeHtml(name)}</div>
      <div class="achievement-desc">${escapeHtml(desc || '')}</div>
      <div class="achievement-progress">${status.current} / ${status.target}</div>
      ${!mask ? rewardBadgeHtml(achievement.reward) : ''}
      ${unlock ? `<div class="achievement-unlocked-at">解除: ${new Date(unlock.unlockedAt).toLocaleDateString()}</div>` : ''}
      <div class="row-actions" style="justify-content:center;margin-top:10px;">
        <button class="btn small" data-action="edit" data-id="${achievement.id}">編集</button>
        <button class="btn small danger" data-action="delete" data-id="${achievement.id}">削除</button>
      </div>
    </div>
  `;
}

function openAchievementForm(achievement, activities) {
  const isEdit = !!achievement;
  const activityOptions = activities
    .map(
      (a) =>
        `<option value="${a.id}" ${achievement?.activityId === a.id ? 'selected' : ''}>${escapeHtml(a.icon || '')} ${escapeHtml(a.name)}</option>`
    )
    .join('');

  const bodyHtml = `
    <form id="achievement-form">
      <div class="form-row">
        <label>実績名</label>
        <input type="text" name="name" required value="${escapeHtml(achievement?.name || '')}" />
      </div>
      <div class="form-row">
        <label>説明</label>
        <textarea name="description">${escapeHtml(achievement?.description || '')}</textarea>
      </div>
      <div class="form-grid">
        <div class="form-row">
          <label>カテゴリー</label>
          <input type="text" name="category" value="${escapeHtml(achievement?.category || '')}" />
        </div>
        <div class="form-row">
          <label>対象の活動カウンター</label>
          <select name="activityId">${activityOptions}</select>
        </div>
      </div>
      <div class="form-row">
        <label>解除に必要な累計回数</label>
        <input type="number" name="requiredCount" min="1" value="${achievement?.requiredCount || 1}" style="width:100px;" />
      </div>
      <div class="form-row">
        <label>アイコン</label>
        <input type="text" name="icon" maxlength="4" value="${escapeHtml(achievement?.icon || '🏆')}" style="width:60px;" />
        ${iconPickerHtml('achievement-icon', achievement?.icon)}
      </div>
      <div class="form-row checkbox-row">
        <input type="checkbox" id="hide-until-unlocked" name="hideUntilUnlocked" ${achievement?.hideUntilUnlocked !== false ? 'checked' : ''} />
        <label for="hide-until-unlocked">解除するまで名前・説明を隠す（シークレット実績）</label>
      </div>
      ${rewardFormHtml(achievement?.reward)}
      <div class="form-actions">
        <button type="button" class="btn" id="cancel-btn">キャンセル</button>
        <button type="submit" class="btn primary">${isEdit ? '更新する' : '作成する'}</button>
      </div>
    </form>
  `;

  openModal(isEdit ? '実績を編集' : '新しい実績を作成', bodyHtml, {
    onMount: (body) => {
      const iconInput = body.querySelector('input[name="icon"]');
      wireIconPicker(body, 'achievement-icon', iconInput);
      wireRewardForm(body);
      body.querySelector('#cancel-btn').addEventListener('click', closeModal);
      body.querySelector('#achievement-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const input = {
          name: fd.get('name'),
          description: fd.get('description'),
          category: fd.get('category'),
          activityId: fd.get('activityId'),
          requiredCount: Number(fd.get('requiredCount')) || 1,
          icon: fd.get('icon'),
          hideUntilUnlocked: fd.get('hideUntilUnlocked') === 'on',
          reward: readRewardFromForm(fd),
        };
        if (isEdit) {
          await window.api.achievements.update(achievement.id, input);
        } else {
          await window.api.achievements.create(input);
        }
        closeModal();
      });
    },
  });
}
