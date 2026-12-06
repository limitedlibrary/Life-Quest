'use strict';

export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

export function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function toDatetimeLocalValue(iso) {
  const d = iso ? new Date(iso) : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const QUEST_TYPE_LABELS = {
  daily: 'デイリー',
  weekly: 'ウィークリー',
  monthly: 'マンスリー',
  season: 'シーズン',
  main: 'メイン',
};

export const MP_TRANSACTION_TYPE_LABELS = {
  'quest-reward': 'クエスト報酬',
  'achievement-reward': '実績報酬',
  redemption: '報酬交換',
  'redemption-cancel': '交換キャンセル',
  'reward-revoke': '報酬取り消し',
  'manual-adjustment': '手動調整',
};

export const REDEMPTION_STATUS_LABELS = {
  active: '交換済み・未使用',
  used: '使用済み',
  cancelled: 'キャンセル済み',
};

export const REWARD_TYPE_LABELS = {
  money: '金銭報酬',
  time: '時間報酬',
  free: '自由報酬',
};

export const SUGGESTED_ICONS = [
  '⭐', '🧊', '🎓', '🗿', '🎬', '✨', '🔍', '📝', '🔥', '💎',
  '🛡️', '⚔️', '🏆', '📚', '🎨', '🎮', '🧠', '🏃', '🖌️', '🧪',
];

let modalCloseHandler = null;

export function closeModal() {
  const root = document.getElementById('modal-root');
  root.classList.add('hidden');
  root.innerHTML = '';
  if (modalCloseHandler) {
    modalCloseHandler();
    modalCloseHandler = null;
  }
}

export function openModal(title, bodyHtml, { onMount, onClose } = {}) {
  const root = document.getElementById('modal-root');
  modalCloseHandler = onClose || null;
  root.innerHTML = `
    <div class="modal-box">
      <div class="modal-title">${escapeHtml(title)}</div>
      <div class="modal-body">${bodyHtml}</div>
    </div>
  `;
  root.classList.remove('hidden');
  root.onclick = (e) => {
    if (e.target === root) closeModal();
  };
  if (onMount) onMount(root.querySelector('.modal-body'));
}

export function alertDialog(message) {
  return new Promise((resolve) => {
    openModal('お知らせ', `
      <p style="margin-bottom:16px;white-space:pre-wrap;">${escapeHtml(message)}</p>
      <div class="form-actions">
        <button class="btn primary" id="alert-ok">OK</button>
      </div>
    `, {
      onMount: (body) => {
        body.querySelector('#alert-ok').addEventListener('click', () => {
          closeModal();
          resolve();
        });
      },
    });
  });
}

// IPC呼び出しを実行し、store側で投げたエラー（MP不足・予算超過など）をアラートで表示する。
export async function callOrAlert(fn) {
  try {
    return await fn();
  } catch (err) {
    await alertDialog(err?.message || String(err));
    return null;
  }
}

export function confirmDialog(message) {
  return new Promise((resolve) => {
    openModal('確認', `
      <p style="margin-bottom:16px;">${escapeHtml(message)}</p>
      <div class="form-actions">
        <button class="btn" id="confirm-cancel">キャンセル</button>
        <button class="btn danger" id="confirm-ok">実行する</button>
      </div>
    `, {
      onMount: (body) => {
        body.querySelector('#confirm-cancel').onclick = () => {
          closeModal();
          resolve(false);
        };
        body.querySelector('#confirm-ok').onclick = () => {
          closeModal();
          resolve(true);
        };
      },
    });
  });
}

export function iconPickerHtml(fieldId, selected) {
  const chips = SUGGESTED_ICONS.map(
    (icon) => `<button type="button" class="emoji-choice${icon === selected ? ' selected' : ''}" data-icon="${icon}">${icon}</button>`
  ).join('');
  return `
    <div class="emoji-row" id="${fieldId}-picker">${chips}</div>
  `;
}

export function rewardFormHtml(reward) {
  const enabled = !!reward?.enabled;
  const mpAmount = (reward?.items || []).find((i) => i.type === 'mp')?.amount || 10;
  const receiveMode = reward?.receiveMode || 'manual';
  return `
    <div class="form-row checkbox-row">
      <input type="checkbox" id="reward-enabled" name="rewardEnabled" ${enabled ? 'checked' : ''} />
      <label for="reward-enabled">達成・解除でMP報酬を与える</label>
    </div>
    <div id="reward-fields" class="form-grid" style="${enabled ? '' : 'display:none;'}">
      <div class="form-row">
        <label>獲得MP</label>
        <input type="number" name="rewardMp" min="1" value="${mpAmount}" />
      </div>
      <div class="form-row">
        <label>報酬の受け取り方法</label>
        <select name="rewardReceiveMode">
          <option value="manual" ${receiveMode === 'manual' ? 'selected' : ''}>手動受け取り（ボタンで獲得）</option>
          <option value="auto" ${receiveMode === 'auto' ? 'selected' : ''}>自動受け取り（達成と同時に獲得）</option>
        </select>
      </div>
    </div>
  `;
}

export function wireRewardForm(body) {
  const checkbox = body.querySelector('#reward-enabled');
  const fields = body.querySelector('#reward-fields');
  if (!checkbox || !fields) return;
  checkbox.addEventListener('change', () => {
    fields.style.display = checkbox.checked ? '' : 'none';
  });
}

export function readRewardFromForm(fd) {
  const enabled = fd.get('rewardEnabled') === 'on';
  const amount = Number(fd.get('rewardMp')) || 0;
  return {
    enabled: enabled && amount > 0,
    receiveMode: fd.get('rewardReceiveMode') === 'auto' ? 'auto' : 'manual',
    items: enabled && amount > 0 ? [{ type: 'mp', amount }] : [],
  };
}

export function rewardBadgeHtml(reward) {
  if (!reward?.enabled) return '';
  const mpAmount = (reward.items || []).find((i) => i.type === 'mp')?.amount || 0;
  if (mpAmount <= 0) return '';
  const modeLabel = reward.receiveMode === 'auto' ? '自動' : '手動';
  return `<span class="badge reward-badge">🎁 +${mpAmount}MP（${modeLabel}）</span>`;
}

export function wireIconPicker(container, fieldId, inputEl) {
  const picker = container.querySelector(`#${fieldId}-picker`);
  if (!picker) return;
  picker.querySelectorAll('.emoji-choice').forEach((btn) => {
    btn.addEventListener('click', () => {
      inputEl.value = btn.dataset.icon;
      picker.querySelectorAll('.emoji-choice').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
  });
}
