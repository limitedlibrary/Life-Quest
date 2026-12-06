'use strict';

import { renderDashboard } from './views/dashboard.js';
import { renderActivities } from './views/activities.js';
import { renderQuests } from './views/quests.js';
import { renderAchievements } from './views/achievements.js';
import { renderRewards } from './views/rewards.js';
import { renderHistory } from './views/history.js';
import { renderSettings } from './views/settings.js';
import { escapeHtml } from './util.js';

const viewRoot = document.getElementById('view-root');
const navList = document.getElementById('nav-list');
const notifyStack = document.getElementById('notify-stack');

const views = {
  dashboard: renderDashboard,
  activities: renderActivities,
  quests: renderQuests,
  achievements: renderAchievements,
  rewards: renderRewards,
  history: renderHistory,
  settings: renderSettings,
};

let currentView = 'dashboard';

async function showView(name) {
  currentView = name;
  navList.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.view === name);
  });
  const renderFn = views[name];
  viewRoot.innerHTML = '';
  await renderFn(viewRoot);
}

navList.querySelectorAll('.nav-item').forEach((el) => {
  el.addEventListener('click', () => showView(el.dataset.view));
});

window.api.on('events:data-changed', () => {
  showView(currentView);
});

// --- 実績解除・クエスト達成の通知ポップアップ & 音 ---

let audioCtx = null;
function playChime(kind) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.type = 'sine';
    const freqs = kind === 'achievement-unlocked' || kind === 'reward-claimed' ? [660, 880, 1100] : [520, 700];
    let t = audioCtx.currentTime;
    gain.gain.setValueAtTime(0.0001, t);
    for (const f of freqs) {
      osc.frequency.setValueAtTime(f, t);
      gain.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      t += 0.16;
    }
    osc.start();
    osc.stop(t + 0.05);
  } catch (err) {
    // 音声再生に失敗しても通知自体は継続する
  }
}

function showNotifyCard({ kicker, name, desc }) {
  const card = document.createElement('div');
  card.className = 'notify-card';
  card.innerHTML = `
    <div class="notify-kicker">${escapeHtml(kicker)}</div>
    <div class="notify-name">${escapeHtml(name)}</div>
    ${desc ? `<div class="notify-desc">${escapeHtml(desc)}</div>` : ''}
  `;
  notifyStack.appendChild(card);
  setTimeout(() => {
    card.style.transition = 'opacity 0.3s ease';
    card.style.opacity = '0';
    setTimeout(() => card.remove(), 320);
  }, 5000);
}

window.api.on('events:notify', async (event) => {
  const settings = await window.api.settings.get();
  if (settings.notificationsEnabled === false) return;
  if (settings.soundEnabled !== false) playChime(event.type);

  if (event.type === 'quest-completed') {
    const quest = event.payload.quest;
    showNotifyCard({ kicker: '⚔️ クエスト達成！', name: `${quest.icon || ''} ${quest.name}`, desc: quest.description });
  } else if (event.type === 'achievement-unlocked') {
    const achievement = event.payload.achievement;
    showNotifyCard({ kicker: '🏆 実績解除！', name: `${achievement.icon || ''} ${achievement.name}`, desc: achievement.description });
  } else if (event.type === 'reward-claimed') {
    const grant = event.payload.grant;
    const mpAmount = grant.rewards.filter((r) => r.type === 'mp').reduce((a, r) => a + r.amount, 0);
    const sourceName = await resolveGrantSourceName(grant);
    showNotifyCard({ kicker: '🎁 報酬を受け取りました！', name: `+${mpAmount} MP`, desc: sourceName });
  }
});

async function resolveGrantSourceName(grant) {
  try {
    if (grant.sourceType === 'quest') {
      const quests = await window.api.quests.list({ includeArchived: true });
      const found = quests.find((q) => q.quest.id === grant.sourceId);
      return found ? `${found.quest.icon || ''} ${found.quest.name}` : '';
    }
    const achievements = await window.api.achievements.list({ includeArchived: true });
    const found = achievements.find((a) => a.achievement.id === grant.sourceId);
    return found ? `${found.achievement.icon || ''} ${found.achievement.name}` : '';
  } catch (err) {
    return '';
  }
}

document.getElementById('app-version').textContent = 'Life Quest';
window.api.app.getVersion().then((v) => {
  document.getElementById('app-version').textContent = `Life Quest v${v}`;
});

async function applyFontScale() {
  const settings = await window.api.settings.get();
  document.documentElement.style.setProperty('--font-scale', String(settings.fontScale || 1));
}

window.api.on('events:data-changed', () => applyFontScale());

applyFontScale();
showView('dashboard');
