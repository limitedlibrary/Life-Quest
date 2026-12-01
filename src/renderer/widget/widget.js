'use strict';

const questListEl = document.getElementById('quest-list');
const counterListEl = document.getElementById('counter-list');
const toastEl = document.getElementById('toast');
const toastTextEl = document.getElementById('toast-text');
const toastUndoBtn = document.getElementById('toast-undo');
const pinBtn = document.getElementById('btn-pin');
const openMainBtn = document.getElementById('btn-open-main');
const hideBtn = document.getElementById('btn-hide');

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
  toastUndoBtn.onclick = () => {
    onUndo();
    hideToast();
  };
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

async function refresh() {
  const [activities, questsWithProgress, logsToday] = await Promise.all([
    window.api.activities.list(),
    window.api.quests.list({}),
    window.api.logs.list({ start: startOfToday().toISOString(), end: endOfToday().toISOString() }),
  ]);

  const todayCounts = new Map();
  for (const log of logsToday) {
    todayCounts.set(log.activityId, (todayCounts.get(log.activityId) || 0) + log.amount);
  }

  renderQuests(questsWithProgress);
  renderCounters(activities, todayCounts);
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

window.api.on('events:data-changed', () => refresh());

initPinButton();
refresh();
