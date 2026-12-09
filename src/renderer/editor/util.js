'use strict';

export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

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

export function openModal(title, bodyHtml, { onMount, onClose, wide } = {}) {
  const root = document.getElementById('modal-root');
  modalCloseHandler = onClose || null;
  root.innerHTML = `
    <div class="modal-box${wide ? ' wide' : ''}">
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

export function confirmDialog(message, okLabel) {
  return new Promise((resolve) => {
    openModal('確認', `
      <p style="margin-bottom:16px;white-space:pre-wrap;">${escapeHtml(message)}</p>
      <div class="form-actions">
        <button class="btn" id="confirm-cancel">キャンセル</button>
        <button class="btn primary" id="confirm-ok">${escapeHtml(okLabel || '実行する')}</button>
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

export async function callOrAlert(fn) {
  try {
    return await fn();
  } catch (err) {
    await alertDialog(err?.message || String(err));
    return null;
  }
}

export function toDatetimeLocalValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromDatetimeLocalValue(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

let toastTimer = null;
export function showToast(message) {
  const el = document.getElementById('editor-toast');
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}
