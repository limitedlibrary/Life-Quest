'use strict';

import {
  escapeHtml,
  formatDateTime,
  confirmDialog,
  alertDialog,
  callOrAlert,
  openModal,
  closeModal,
  iconPickerHtml,
  wireIconPicker,
  MP_TRANSACTION_TYPE_LABELS,
  REDEMPTION_STATUS_LABELS,
  REWARD_TYPE_LABELS,
} from '../util.js';

const TABS = [
  { id: 'receive', label: '🎁 報酬受け取り' },
  { id: 'shop', label: '🏪 報酬交換所' },
  { id: 'owned', label: '🎒 所持報酬' },
  { id: 'mp-history', label: '💠 MP取引履歴' },
];

let activeTab = 'receive';

export async function renderRewards(root) {
  const mp = await window.api.mp.summary();

  root.innerHTML = `
    <div class="view-header">
      <div>
        <div class="view-title">🎁 報酬</div>
        <div class="view-sub">クエスト・実績の報酬受け取りと、MPを使った報酬交換所です</div>
      </div>
      <div class="mp-pill">💠 所持MP: ${mp.balance}</div>
    </div>
    <div class="subtabs" id="reward-subtabs">
      ${TABS.map((t) => `<button class="subtab-btn ${t.id === activeTab ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`).join('')}
    </div>
    <div id="reward-tab-body"></div>
  `;

  root.querySelectorAll('.subtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.tab;
      renderRewards(root);
    });
  });

  const body = root.querySelector('#reward-tab-body');
  if (activeTab === 'receive') await renderReceiveTab(body);
  else if (activeTab === 'shop') await renderShopTab(body);
  else if (activeTab === 'owned') await renderOwnedTab(body);
  else if (activeTab === 'mp-history') await renderMpHistoryTab(body);
}

// --- 報酬受け取り ---------------------------------------------------

async function renderReceiveTab(body) {
  const [pending, claimed, quests, achievements] = await Promise.all([
    window.api.rewards.grants({ status: 'pending' }),
    window.api.rewards.grants({ status: 'claimed' }),
    window.api.quests.list({ includeArchived: true }),
    window.api.achievements.list({ includeArchived: true }),
  ]);
  const questById = new Map(quests.map((q) => [q.quest.id, q.quest]));
  const achievementById = new Map(achievements.map((a) => [a.achievement.id, a.achievement]));

  const describe = (grant) => {
    if (grant.sourceType === 'quest') {
      const quest = questById.get(grant.sourceId);
      return { name: quest ? quest.name : '(削除済みクエスト)', icon: quest?.icon || '⚔️', kind: 'クエスト' };
    }
    const achievement = achievementById.get(grant.sourceId);
    return { name: achievement ? achievement.name : '(削除済み実績)', icon: achievement?.icon || '🏆', kind: '実績' };
  };
  const mpOf = (grant) => grant.rewards.filter((r) => r.type === 'mp').reduce((a, r) => a + r.amount, 0);

  body.innerHTML = `
    <div class="panel">
      <div class="panel-title">達成済み・報酬未受け取り（${pending.length}件）</div>
      <div class="toolbar">
        <button class="btn primary" id="btn-claim-all" ${pending.length === 0 ? 'disabled' : ''}>すべて受け取る</button>
      </div>
      <div id="pending-list">
        ${pending.length === 0 ? '<div class="empty-state">未受け取りの報酬はありません</div>' : pending.map((g) => {
          const d = describe(g);
          return `
          <div class="reward-grant-row">
            <div class="icon">${d.icon}</div>
            <div class="info">
              <div class="title">[${d.kind}] ${escapeHtml(d.name)}</div>
              <div class="meta">達成日時: ${formatDateTime(g.grantedAt)} ／ 報酬: 💠${mpOf(g)}MP</div>
            </div>
            <button class="btn gold small" data-action="claim" data-id="${g.id}">受け取る</button>
          </div>`;
        }).join('')}
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">受け取り済み（直近20件）</div>
      <div id="claimed-list">
        ${claimed.length === 0 ? '<div class="empty-state">まだ受け取った報酬はありません</div>' : claimed.slice(0, 20).map((g) => {
          const d = describe(g);
          return `
          <div class="reward-grant-row">
            <div class="icon">${d.icon}</div>
            <div class="info">
              <div class="title">[${d.kind}] ${escapeHtml(d.name)}</div>
              <div class="meta">受け取り日時: ${formatDateTime(g.claimedAt)} ／ 報酬: 💠${mpOf(g)}MP</div>
            </div>
            <span class="status-pill used">受け取り済み</span>
          </div>`;
        }).join('')}
      </div>
    </div>
  `;

  body.querySelector('#btn-claim-all').addEventListener('click', async () => {
    await window.api.rewards.claimAll();
  });
  body.querySelectorAll('[data-action="claim"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await window.api.rewards.claim(btn.dataset.id);
    });
  });
}

// --- 報酬交換所 ---------------------------------------------------

async function renderShopTab(body) {
  const [items, mp, budget] = await Promise.all([
    window.api.shop.list({ includeDisabled: true }),
    window.api.mp.summary(),
    window.api.budget.summary(),
  ]);

  const byCategory = new Map();
  for (const item of items) {
    const cat = item.category || '（未分類）';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(item);
  }

  body.innerHTML = `
    <div class="panel">
      <div class="grid cols-3">
        <div class="stat-card">
          <div class="stat-label">所持MP</div>
          <div class="stat-value">${mp.balance}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">今月の報酬予算残額</div>
          <div class="stat-value">¥${budget.remaining.toLocaleString()}</div>
          <div class="stat-diff">予算枠 ¥${budget.allowance.toLocaleString()}／確保済み ¥${budget.reserved.toLocaleString()}／使用済み ¥${budget.used.toLocaleString()}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">報酬アイテム数</div>
          <div class="stat-value">${items.length}</div>
        </div>
      </div>
    </div>

    <div class="toolbar">
      <button class="btn primary" id="btn-new-shop-item">＋ 新しい報酬を作成</button>
    </div>

    ${items.length === 0 ? '<div class="empty-state">まだ報酬交換所にアイテムがありません</div>' : ''}

    ${[...byCategory.entries()].map(([cat, list]) => `
      <div class="panel">
        <div class="panel-title">${escapeHtml(cat)}</div>
        <div class="grid cols-3">
          ${list.map((item) => shopItemCardHtml(item)).join('')}
        </div>
      </div>
    `).join('')}
  `;

  body.querySelector('#btn-new-shop-item').addEventListener('click', () => openShopItemForm(null));
  body.querySelectorAll('[data-action="edit-shop"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = items.find((i) => i.id === btn.dataset.id);
      openShopItemForm(item);
    });
  });
  body.querySelectorAll('[data-action="delete-shop"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog('この報酬をカタログから削除します（過去の交換履歴は残ります）。続行しますか？');
      if (ok) await window.api.shop.remove(btn.dataset.id);
    });
  });
  body.querySelectorAll('[data-action="redeem"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      // クリックごとに一意な要求IDを発行する。連続クリックや通信の再送で同じ要求が
      // 二重に届いても、ストア側（redeemShopItem）がこのIDで重複を検出し、二重交換を防ぐ。
      if (!btn.dataset.requestId) btn.dataset.requestId = crypto.randomUUID();
      const result = await callOrAlert(() => window.api.shop.redeem(btn.dataset.id, btn.dataset.requestId));
      if (result) await alertDialog(`「${result.rewardNameSnapshot}」と交換しました！`);
      btn.disabled = false;
    });
  });
}

function shopItemCardHtml(item) {
  const typeLabel = REWARD_TYPE_LABELS[item.rewardType] || item.rewardType;
  let detail = '';
  if (item.rewardType === 'money') detail = `解放予算: ¥${Number(item.moneyAmount).toLocaleString()}`;
  else if (item.rewardType === 'time') detail = `${escapeHtml(item.timeActivityName || '')} ${item.timeMinutes}分追加`;
  else detail = escapeHtml(item.description || '');

  return `
    <div class="quest-card" style="${item.enabled ? '' : 'opacity:0.55;'}">
      <div class="quest-card-head">
        <div class="quest-card-title">${item.icon || '🎁'} ${escapeHtml(item.name)}</div>
        <div class="quest-card-type">${typeLabel}</div>
      </div>
      <div class="quest-card-desc">${detail}</div>
      <div style="font-size:12px;color:var(--gold);margin-bottom:8px;">必要MP: 💠${item.costMp}</div>
      ${item.redemptionLimit != null ? `<div style="font-size:11px;color:var(--text-dim);margin-bottom:6px;">交換回数上限: ${item.redemptionLimit}</div>` : ''}
      ${!item.enabled ? '<div style="font-size:11px;color:var(--danger);margin-bottom:6px;">現在無効化中</div>' : ''}
      <div class="row-actions">
        <button class="btn small" data-action="edit-shop" data-id="${item.id}">編集</button>
        <button class="btn small danger" data-action="delete-shop" data-id="${item.id}">削除</button>
        <button class="btn gold small" data-action="redeem" data-id="${item.id}" ${item.enabled ? '' : 'disabled'}>交換する</button>
      </div>
    </div>
  `;
}

function openShopItemForm(item) {
  const isEdit = !!item;
  const rewardType = item?.rewardType || 'free';

  const bodyHtml = `
    <form id="shop-form">
      <div class="form-row">
        <label>報酬名</label>
        <input type="text" name="name" required value="${escapeHtml(item?.name || '')}" />
      </div>
      <div class="form-row">
        <label>説明</label>
        <textarea name="description">${escapeHtml(item?.description || '')}</textarea>
      </div>
      <div class="form-grid">
        <div class="form-row">
          <label>カテゴリー</label>
          <input type="text" name="category" value="${escapeHtml(item?.category || '')}" />
        </div>
        <div class="form-row">
          <label>必要MP</label>
          <input type="number" name="costMp" min="1" value="${item?.costMp || 100}" />
        </div>
      </div>
      <div class="form-row">
        <label>報酬の種類</label>
        <select name="rewardType" id="shop-reward-type">
          <option value="free" ${rewardType === 'free' ? 'selected' : ''}>自由報酬（金額や時間に限定されない）</option>
          <option value="money" ${rewardType === 'money' ? 'selected' : ''}>金銭報酬（現実の予算を解放する）</option>
          <option value="time" ${rewardType === 'time' ? 'selected' : ''}>時間報酬（特定の活動の時間を追加する）</option>
        </select>
      </div>
      <div id="reward-type-fields" class="form-grid"></div>
      <div class="form-row">
        <label>アイコン</label>
        <input type="text" name="icon" maxlength="4" value="${escapeHtml(item?.icon || '🎁')}" style="width:60px;" />
        ${iconPickerHtml('shop-icon', item?.icon)}
      </div>
      <div class="form-row">
        <label>交換回数の上限（任意・空欄で無制限）</label>
        <input type="number" name="redemptionLimit" min="1" value="${item?.redemptionLimit ?? ''}" style="width:120px;" />
      </div>
      <div class="form-row checkbox-row">
        <input type="checkbox" id="shop-enabled" name="enabled" ${item?.enabled !== false ? 'checked' : ''} />
        <label for="shop-enabled">この報酬を有効にする</label>
      </div>
      <div class="form-actions">
        <button type="button" class="btn" id="cancel-btn">キャンセル</button>
        <button type="submit" class="btn primary">${isEdit ? '更新する' : '作成する'}</button>
      </div>
    </form>
  `;

  openModal(isEdit ? '報酬を編集' : '新しい報酬を作成', bodyHtml, {
    onMount: (body) => {
      const iconInput = body.querySelector('input[name="icon"]');
      wireIconPicker(body, 'shop-icon', iconInput);
      body.querySelector('#cancel-btn').addEventListener('click', closeModal);

      const typeSelect = body.querySelector('#shop-reward-type');
      const fieldsEl = body.querySelector('#reward-type-fields');
      const renderTypeFields = () => {
        const type = typeSelect.value;
        if (type === 'money') {
          fieldsEl.innerHTML = `
            <div class="form-row">
              <label>解放する金額（円）</label>
              <input type="number" name="moneyAmount" min="1" value="${item?.moneyAmount || 500}" />
            </div>`;
        } else if (type === 'time') {
          fieldsEl.innerHTML = `
            <div class="form-row">
              <label>対象の活動名</label>
              <input type="text" name="timeActivityName" value="${escapeHtml(item?.timeActivityName || '')}" placeholder="例: ゲーム" />
            </div>
            <div class="form-row">
              <label>追加する時間（分）</label>
              <input type="number" name="timeMinutes" min="1" value="${item?.timeMinutes || 30}" />
            </div>`;
        } else {
          fieldsEl.innerHTML = '';
        }
      };
      renderTypeFields();
      typeSelect.addEventListener('change', renderTypeFields);

      body.querySelector('#shop-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const type = fd.get('rewardType');
        const input = {
          name: fd.get('name'),
          description: fd.get('description'),
          category: fd.get('category'),
          costMp: Number(fd.get('costMp')) || 1,
          rewardType: type,
          moneyAmount: type === 'money' ? Number(fd.get('moneyAmount')) || 0 : 0,
          timeActivityName: type === 'time' ? fd.get('timeActivityName') : '',
          timeMinutes: type === 'time' ? Number(fd.get('timeMinutes')) || 0 : 0,
          icon: fd.get('icon'),
          redemptionLimit: fd.get('redemptionLimit') ? Number(fd.get('redemptionLimit')) : null,
          enabled: fd.get('enabled') === 'on',
        };
        if (isEdit) {
          await window.api.shop.update(item.id, input);
        } else {
          await window.api.shop.create(input);
        }
        closeModal();
      });
    },
  });
}

// --- 所持報酬（交換履歴） ---------------------------------------------------

async function renderOwnedTab(body) {
  const redemptions = await window.api.redemptions.list({});

  const sections = [
    { status: 'active', title: '交換済み・未使用' },
    { status: 'used', title: '使用済み' },
    { status: 'cancelled', title: 'キャンセル済み' },
  ];

  body.innerHTML = sections.map(({ status, title }) => {
    const list = redemptions.filter((r) => r.status === status);
    return `
      <div class="panel">
        <div class="panel-title">${title}（${list.length}件）</div>
        ${list.length === 0 ? '<div class="empty-state">なし</div>' : list.map((r) => redemptionRowHtml(r)).join('')}
      </div>
    `;
  }).join('');

  body.querySelectorAll('[data-action="mark-used"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog('この報酬を使用済みにします。続行しますか？');
      if (ok) await window.api.redemptions.markUsed(btn.dataset.id);
    });
  });
  body.querySelectorAll('[data-action="cancel-redemption"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await confirmDialog('この交換をキャンセルし、消費したMP（と確保していた予算）を返還します。続行しますか？');
      if (ok) await callOrAlert(() => window.api.redemptions.cancel(btn.dataset.id));
    });
  });
}

function redemptionRowHtml(r) {
  let detail = '';
  if (r.rewardTypeSnapshot === 'money') detail = `解放予算: ¥${Number(r.moneyAmountSnapshot).toLocaleString()}`;
  else if (r.rewardTypeSnapshot === 'time') detail = `${escapeHtml(r.timeActivityNameSnapshot || '')} ${r.timeMinutesSnapshot}分追加`;
  else detail = escapeHtml(r.freeTextSnapshot || '');

  return `
    <div class="redemption-row">
      <div class="icon">${r.rewardIconSnapshot || '🎁'}</div>
      <div class="info">
        <div class="title">${escapeHtml(r.rewardNameSnapshot)}</div>
        <div class="meta">${detail} ／ 消費MP: 💠${r.costMpSnapshot} ／ 交換日時: ${formatDateTime(r.redeemedAt)}</div>
        ${r.usedAt ? `<div class="meta">使用日時: ${formatDateTime(r.usedAt)}</div>` : ''}
        ${r.cancelledAt ? `<div class="meta">キャンセル日時: ${formatDateTime(r.cancelledAt)}</div>` : ''}
      </div>
      <span class="status-pill ${r.status}">${REDEMPTION_STATUS_LABELS[r.status]}</span>
      ${r.status === 'active' ? `
        <button class="btn small" data-action="mark-used" data-id="${r.id}">使用済みにする</button>
        <button class="btn small danger" data-action="cancel-redemption" data-id="${r.id}">キャンセル</button>
      ` : ''}
    </div>
  `;
}

// --- MP取引履歴 ---------------------------------------------------

async function renderMpHistoryTab(body) {
  const [summary, transactions, issues] = await Promise.all([
    window.api.mp.summary(),
    window.api.mp.transactions({}),
    window.api.integrity.list({}),
  ]);

  body.innerHTML = `
    <div class="panel">
      <div class="grid cols-3">
        <div class="stat-card">
          <div class="stat-label">所持MP</div>
          <div class="stat-value">${summary.balance}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">累計獲得MP</div>
          <div class="stat-value">${summary.totalEarned}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">累計消費MP</div>
          <div class="stat-value">${summary.totalSpent}</div>
        </div>
      </div>
    </div>

    ${issues.length > 0 ? `
    <div class="panel">
      <div class="panel-title">⚠️ 整合性エラー（確認してください）</div>
      ${issues.map((issue) => `
        <div class="integrity-card">
          <div>${escapeHtml(issue.message)}</div>
          <div style="margin-top:8px;">
            <button class="btn small" data-action="resolve-issue" data-id="${issue.id}">解決済みにする</button>
          </div>
        </div>
      `).join('')}
    </div>` : ''}

    <div class="panel">
      <div class="panel-title">MPを手動調整する</div>
      <form id="adjust-form" class="toolbar" style="align-items:flex-end;">
        <div class="form-row" style="margin-bottom:0;">
          <label>増減MP（マイナス可）</label>
          <input type="number" name="amount" required style="width:120px;" />
        </div>
        <div class="form-row" style="margin-bottom:0;flex:1;min-width:200px;">
          <label>理由</label>
          <input type="text" name="reason" placeholder="例: 整合性エラーの手動解消" />
        </div>
        <button type="submit" class="btn primary">調整する</button>
      </form>
    </div>

    <div class="panel">
      <div class="panel-title">取引履歴（${transactions.length}件）</div>
      ${transactions.length === 0 ? '<div class="empty-state">まだ取引はありません</div>' : `
      <table class="data-table">
        <thead><tr><th>日時</th><th>種別</th><th>増減</th><th>理由</th></tr></thead>
        <tbody>
          ${transactions.slice(0, 200).map((t) => `
            <tr>
              <td>${formatDateTime(t.timestamp)}</td>
              <td>${MP_TRANSACTION_TYPE_LABELS[t.type] || t.type}</td>
              <td style="color:${t.amount >= 0 ? 'var(--success)' : 'var(--danger)'}">${t.amount >= 0 ? '+' : ''}${t.amount}</td>
              <td>${escapeHtml(t.reason || '')}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      ${transactions.length > 200 ? `<div class="empty-state">最新200件のみ表示しています（全${transactions.length}件）</div>` : ''}
      `}
    </div>
  `;

  body.querySelector('#adjust-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const amount = Number(fd.get('amount'));
    if (!amount) return;
    await callOrAlert(() => window.api.mp.adjust({ amount, reason: fd.get('reason') }));
  });

  body.querySelectorAll('[data-action="resolve-issue"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await window.api.integrity.resolve(btn.dataset.id);
    });
  });
}
