'use strict';

import { escapeHtml, QUEST_TYPE_LABELS } from '../util.js';

export async function renderDashboard(root) {
  const [activities, questsWithProgress, achievementsWithProgress, review, mpSummary, mpTransactions, pendingGrants, budget] =
    await Promise.all([
      window.api.activities.list(),
      window.api.quests.list({}),
      window.api.achievements.list({}),
      window.api.review.weekly(),
      window.api.mp.summary(),
      window.api.mp.transactions({}),
      window.api.rewards.grants({ status: 'pending' }),
      window.api.budget.summary(),
    ]);

  const dailyQuests = questsWithProgress.filter((q) => q.quest.type === 'daily');
  const unlockedCount = achievementsWithProgress.filter((a) => a.unlock).length;
  const todayTotal = review.thisWeek.byDay[review.thisWeek.byDay.length - 1]?.count ?? 0;

  const diffClass = review.diff > 0 ? 'up' : review.diff < 0 ? 'down' : '';
  const diffSign = review.diff > 0 ? '+' : '';

  const weekStartMs = new Date(review.thisWeek.start).getTime();
  const weekEndMs = new Date(review.thisWeek.end).getTime();
  const weeklyMpEarned = mpTransactions
    .filter((t) => t.amount > 0 && new Date(t.timestamp).getTime() >= weekStartMs && new Date(t.timestamp).getTime() < weekEndMs)
    .reduce((acc, t) => acc + t.amount, 0);

  root.innerHTML = `
    <div class="view-header">
      <div>
        <div class="view-title">🏠 ダッシュボード</div>
        <div class="view-sub">今日の冒険の進み具合を確認しよう</div>
      </div>
    </div>

    <div class="grid cols-4" style="margin-bottom:18px;">
      <div class="stat-card">
        <div class="stat-label">今日の活動回数</div>
        <div class="stat-value">${todayTotal}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">今週の活動回数</div>
        <div class="stat-value">${review.thisWeek.totalCount}</div>
        <div class="stat-diff ${diffClass}">先週比 ${diffSign}${review.diff}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">今週達成したクエスト</div>
        <div class="stat-value">${review.questsCompletedThisWeek.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">解除済みの実績</div>
        <div class="stat-value">${unlockedCount} <span style="font-size:14px;color:var(--text-dim)">/ ${achievementsWithProgress.length}</span></div>
      </div>
    </div>

    <div class="grid cols-4" style="margin-bottom:18px;">
      <div class="stat-card">
        <div class="stat-label">💠 所持MP</div>
        <div class="stat-value">${mpSummary.balance}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">今週の獲得MP</div>
        <div class="stat-value">+${weeklyMpEarned}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">🎁 未受け取り報酬</div>
        <div class="stat-value">${pendingGrants.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">今月の報酬予算残額</div>
        <div class="stat-value" style="font-size:20px;">¥${budget.remaining.toLocaleString()}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">クイック記録</div>
      <div id="quick-add" class="grid cols-4"></div>
    </div>

    <div class="panel">
      <div class="panel-title">デイリークエスト</div>
      <div id="daily-quests"></div>
    </div>

    <div class="panel">
      <div class="panel-title">最近解除した実績</div>
      <div id="recent-achievements"></div>
    </div>
  `;

  const quickAddEl = root.querySelector('#quick-add');
  const widgetActivities = activities.filter((a) => a.showInWidget);
  if (widgetActivities.length === 0) {
    quickAddEl.innerHTML = '<div class="empty-state">ウィジェットに表示する活動カウンターがありません</div>';
  } else {
    quickAddEl.innerHTML = widgetActivities
      .map(
        (a) => `
      <button class="btn gold quick-add-btn" data-id="${a.id}" style="justify-content:center;">
        ${a.icon || '⭐'} ${escapeHtml(a.name)}
      </button>`
      )
      .join('');
    quickAddEl.querySelectorAll('.quick-add-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await window.api.logs.add({ activityId: btn.dataset.id });
      });
    });
  }

  const dailyEl = root.querySelector('#daily-quests');
  if (dailyQuests.length === 0) {
    dailyEl.innerHTML = '<div class="empty-state">デイリークエストはまだありません</div>';
  } else {
    dailyEl.innerHTML = `<div class="grid cols-3">${dailyQuests
      .map(({ quest, progress }) => questCardHtml(quest, progress))
      .join('')}</div>`;
  }

  const recentEl = root.querySelector('#recent-achievements');
  const unlocked = achievementsWithProgress
    .filter((a) => a.unlock)
    .sort((a, b) => new Date(b.unlock.unlockedAt) - new Date(a.unlock.unlockedAt))
    .slice(0, 4);
  if (unlocked.length === 0) {
    recentEl.innerHTML = '<div class="empty-state">まだ実績は解除されていません</div>';
  } else {
    recentEl.innerHTML = `<div class="grid cols-4">${unlocked
      .map(
        ({ achievement, unlock }) => `
      <div class="achievement-card unlocked">
        <div class="achievement-icon">${achievement.icon || '🏆'}</div>
        <div class="achievement-name">${escapeHtml(achievement.name)}</div>
        <div class="achievement-unlocked-at">${new Date(unlock.unlockedAt).toLocaleDateString()}</div>
      </div>`
      )
      .join('')}</div>`;
  }
}

function questCardHtml(quest, progress) {
  const pct = Math.min(100, Math.round((progress.current / Math.max(1, progress.target)) * 100));
  return `
    <div class="quest-card ${progress.isCompleted ? 'completed' : ''}">
      <div class="quest-card-head">
        <div class="quest-card-title">${quest.icon || ''} ${escapeHtml(quest.name)}</div>
        <div class="quest-card-type">${QUEST_TYPE_LABELS[quest.type] || quest.type}</div>
      </div>
      <div class="quest-card-progress-label">
        <span>${progress.current} / ${progress.target}</span>
        <span>${progress.isCompleted ? '達成！' : ''}</span>
      </div>
      <div class="progress-bar"><div class="progress-fill ${progress.isCompleted ? 'complete' : ''}" style="width:${pct}%"></div></div>
    </div>
  `;
}
