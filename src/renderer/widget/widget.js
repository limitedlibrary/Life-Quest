'use strict';

const questListEl = document.getElementById('quest-list');
const counterListEl = document.getElementById('counter-list');
const toastEl = document.getElementById('toast');
const toastTextEl = document.getElementById('toast-text');
const toastUndoBtn = document.getElementById('toast-undo');
const pinBtn = document.getElementById('btn-pin');
const openMainBtn = document.getElementById('btn-open-main');
const hideBtn = document.getElementById('btn-hide');
const mpBalanceEl = document.getElementById('mp-balance');
const pendingRewardsEl = document.getElementById('pending-rewards');

let toastTimer = null;

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfToday() {
  const d = startOfToday();
  d.setDate(d.getDate() + 1);
  return d;
}

function showToast(text, onUndo) {
  clearTimeout(toastTimer);
  toastTextEl.textContent = text;
  toastEl.classList.remove('hidden');
  toastUndoBtn.classList.toggle('hidden', !onUndo);
  toastUndoBtn.onclick = onUndo
    ? () => {
        onUndo();
        hideToast();
      }
    : null;
  toastTimer = setTimeout(hideToast, 6000);
}

function hideToast() {
  toastEl.classList.add('hidden');
  clearTimeout(toastTimer);
}

function renderQuests(questsWithProgress) {
  const daily = questsWithProgress.filter((q) => q.quest.type === 'daily');
  questListEl.innerHTML = '';
  if (daily.length === 0) {
    questListEl.innerHTML = '<div class="empty-hint">デイリークエストはありません</div>';
    return;
  }
  for (const { quest, progress } of daily) {
    const row = document.createElement('div');
    row.className = 'quest-row' + (progress.isCompleted ? ' completed' : '');
    const pct = Math.min(100, Math.round((progress.current / Math.max(1, progress.target)) * 100));
    row.innerHTML = `
      <div class="quest-row-top">
        <span class="quest-name">${quest.icon || ''} ${escapeHtml(quest.name)}</span>
        <span class="quest-count">${progress.current}/${progress.target}</span>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
    `;
    questListEl.appendChild(row);
  }
}

function renderCounters(activities, todayCounts) {
  counterListEl.innerHTML = '';
  const visible = activities.filter((a) => a.showInWidget);
  if (visible.length === 0) {
    counterListEl.innerHTML = '<div class="empty-hint">ウィジェットに表示する活動がありません</div>';
    return;
  }
  for (const activity of visible) {
    const todayCount = todayCounts.get(activity.id) || 0;
    const row = document.createElement('div');
    row.className = 'counter-row';
    row.innerHTML = `
      <span class="counter-icon">${activity.icon || '⭐'}</span>
      <div class="counter-info">
        <div class="counter-name">${escapeHtml(activity.name)}</div>
        <div class="counter-today">今日: ${todayCount}${escapeHtml(activity.unit || '')}</div>
      </div>
      <button class="counter-add" data-id="${activity.id}">＋</button>
    `;
    counterListEl.appendChild(row);
  }
  counterListEl.querySelectorAll('.counter-add').forEach((btn) => {
    btn.addEventListener('click', () => onAddActivity(btn.dataset.id));
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

async function onAddActivity(activityId) {
  const activities = await window.api.activities.list();
  const activity = activities.find((a) => a.id === activityId);
  if (!activity) return;
  const result = await window.api.logs.add({ activityId });
  showToast(`記録しました: ${activity.icon || ''} ${activity.name}`, async () => {
    await window.api.logs.remove(result.log.id);
    await refresh();
  });
  await refresh();
}

function renderRewardStatus(mpSummary, pendingGrants) {
  mpBalanceEl.textContent = `💠 ${mpSummary.balance}`;
  if (pendingGrants.length > 0) {
    pendingRewardsEl.textContent = `🎁 ${pendingGrants.length}`;
    pendingRewardsEl.classList.remove('hidden');
  } else {
    pendingRewardsEl.classList.add('hidden');
  }
}

async function refresh() {
  const [activities, questsWithProgress, logsToday, mpSummary, pendingGrants] = await Promise.all([
    window.api.activities.list(),
    window.api.quests.list({}),
    window.api.logs.list({ start: startOfToday().toISOString(), end: endOfToday().toISOString() }),
    window.api.mp.summary(),
    window.api.rewards.grants({ status: 'pending' }),
  ]);

  const todayCounts = new Map();
  for (const log of logsToday) {
    todayCounts.set(log.activityId, (todayCounts.get(log.activityId) || 0) + log.amount);
  }

  renderQuests(questsWithProgress);
  renderCounters(activities, todayCounts);
  renderRewardStatus(mpSummary, pendingGrants);
}

async function initPinButton() {
  const settings = await window.api.settings.get();
  updatePinButton(settings.widgetAlwaysOnTop !== false);
  pinBtn.addEventListener('click', async () => {
    const isActive = pinBtn.classList.contains('active');
    const next = !isActive;
    await window.api.widget.setAlwaysOnTop(next);
    updatePinButton(next);
  });
}

function updatePinButton(active) {
  pinBtn.classList.toggle('active', active);
  pinBtn.title = active ? '最前面表示：ON' : '最前面表示：OFF';
}

openMainBtn.addEventListener('click', () => window.api.window.openMain());
hideBtn.addEventListener('click', () => window.api.widget.hide());
mpBalanceEl.addEventListener('click', () => window.api.window.openMain());
pendingRewardsEl.addEventListener('click', () => window.api.window.openMain());

window.api.on('events:data-changed', () => {
  refresh();
  applyFontScale();
});

window.api.on('events:notify', (event) => {
  if (event.type === 'reward-claimed') {
    const grant = event.payload.grant;
    const mpAmount = grant.rewards.filter((r) => r.type === 'mp').reduce((a, r) => a + r.amount, 0);
    showToast(`🎁 報酬を受け取りました！ +${mpAmount} MP`, null);
  }
});

async function applyFontScale() {
  const settings = await window.api.settings.get();
  document.documentElement.style.setProperty('--font-scale', String(settings.fontScale || 1));
}

applyFontScale();
initPinButton();
refresh();
