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
