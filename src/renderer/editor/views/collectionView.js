'use strict';

// 活動・クエスト・実績・報酬交換所の各マスター（コレクション）タブの画面。
// テーブル（table.js）＋ツールバー（検索・追加・複製・有効化/無効化・一括編集・
// 多段階実績の生成・元に戻す）＋詳細編集モーダルをこのファイルでまとめて扱う。

import { renderTable, computeVisibleRows, visibleFields } from '../table.js';
import { getCollectionSchema, getFieldValue, setFieldValue, getRefOptions, createBlankRow, createId, ID_PREFIX_BY_COLLECTION } from '../schemaClient.js';
import { escapeHtml, openModal, closeModal, alertDialog, confirmDialog, callOrAlert, showToast, toDatetimeLocalValue, fromDatetimeLocalValue } from '../util.js';

function statusField(schema) {
  return schema.fields.find((f) => f.key === 'archived' || f.key === 'enabled');
}

function coerceFromText(field, text) {
  const trimmed = (text || '').trim();
  if (field.type === 'boolean') return ['1', 'true', 'はい', '有効'].includes(trimmed);
  if (field.type === 'number') return trimmed === '' ? (field.nullable ? null : 0) : Number(trimmed);
  if (field.type === 'date') return trimmed === '' ? null : fromDatetimeLocalValue(trimmed) || trimmed;
  return trimmed;
}

export function renderCollectionView(container, { collectionName, ctx }) {
  const schema = getCollectionSchema(ctx.schemaBundle, collectionName);
  const viewState = ctx.getViewState(collectionName);
  const statField = statusField(schema);

  container.innerHTML = `
    <div class="view-toolbar">
      <input type="text" class="search-input" id="search-input" placeholder="🔍 検索（名前・説明）" value="${escapeHtml(viewState.searchText)}" />
      <button class="btn" id="btn-add">＋ 行を追加</button>
      <button class="btn" id="btn-duplicate" disabled>複製</button>
      ${statField ? `
        <button class="btn" id="btn-enable" disabled>有効化</button>
        <button class="btn" id="btn-disable" disabled>無効化</button>
      ` : ''}
      <button class="btn" id="btn-bulk-edit" disabled>一括編集</button>
      ${collectionName === 'achievements' ? '<button class="btn" id="btn-generate-staged">多段階実績を生成</button>' : ''}
      <button class="btn" id="btn-undo" ${ctx.canUndo(collectionName) ? '' : 'disabled'}>↺ 元に戻す</button>
      <span class="selection-count" id="selection-count"></span>
    </div>
    <div class="table-scroll" id="table-container"></div>
  `;

  const tableContainer = container.querySelector('#table-container');

  function refreshToolbarState() {
    const hasSelection = viewState.selectedIds.size > 0;
    container.querySelector('#btn-duplicate').disabled = !hasSelection;
    container.querySelector('#btn-bulk-edit').disabled = !hasSelection;
    container.querySelector('#btn-enable')?.toggleAttribute('disabled', !hasSelection);
    container.querySelector('#btn-disable')?.toggleAttribute('disabled', !hasSelection);
    container.querySelector('#btn-undo').disabled = !ctx.canUndo(collectionName);
    const countEl = container.querySelector('#selection-count');
    countEl.textContent = hasSelection ? `${viewState.selectedIds.size}件選択中` : '';
  }

  function refreshTable() {
    renderTable(tableContainer, {
      schema,
      rows: ctx.draft[collectionName],
      draft: ctx.draft,
      selectedIds: viewState.selectedIds,
      searchText: viewState.searchText,
      sortKey: viewState.sortKey,
      sortDir: viewState.sortDir,
      onToggleSelectAll: (ids, checked) => {
        ids.forEach((id) => (checked ? viewState.selectedIds.add(id) : viewState.selectedIds.delete(id)));
        refreshToolbarState();
        refreshTable();
      },
      onToggleSelect: (id, checked) => {
        if (checked) viewState.selectedIds.add(id);
        else viewState.selectedIds.delete(id);
        refreshToolbarState();
        refreshTable();
      },
      onSort: (key) => {
        if (viewState.sortKey === key) viewState.sortDir = viewState.sortDir === 'asc' ? 'desc' : 'asc';
        else {
          viewState.sortKey = key;
          viewState.sortDir = 'asc';
        }
        refreshTable();
      },
      onChangeCell: (rowId, fieldKey, value) => {
        ctx.pushUndo(collectionName);
        const row = ctx.draft[collectionName].find((r) => r.id === rowId);
        setFieldValue(schema, row, fieldKey, value);
        ctx.markDirty();
        refreshTable();
        refreshToolbarState();
      },
      onOpenDetail: (rowId) => openDetailModal(rowId),
      onPasteBlock: (startRowIndex, startColIndex, matrix) => handlePaste(startRowIndex, startColIndex, matrix),
    });
  }

  function handlePaste(startRowIndex, startColIndex, matrix) {
    const visibleRows = computeVisibleRows(schema, ctx.draft[collectionName], viewState);
    const fields = visibleFields(schema);
    ctx.pushUndo(collectionName);
    matrix.forEach((lineCells, rOffset) => {
      const row = visibleRows[startRowIndex + rOffset];
      if (!row) return;
      lineCells.forEach((cellText, cOffset) => {
        const field = fields[startColIndex + cOffset];
        if (!field || field.editable === false) return;
        setFieldValue(schema, row, field.key, coerceFromText(field, cellText));
      });
    });
    ctx.markDirty();
    refreshTable();
    showToast('貼り付けました');
  }

  function openDetailModal(rowId) {
    const row = ctx.draft[collectionName].find((r) => r.id === rowId);
    if (!row) return;
    const fields = schema.fields.filter((f) => f.key !== 'id');
    const rowsHtml = fields
      .map((field) => {
        const value = getFieldValue(schema, row, field.key);
        let input;
        if (field.type === 'boolean') {
          input = `<input type="checkbox" name="${field.key}" ${value ? 'checked' : ''} />`;
        } else if (field.type === 'select') {
          input = `<select name="${field.key}">${(field.options || [])
            .map((o) => `<option value="${escapeHtml(o.value)}" ${o.value === value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`)
            .join('')}</select>`;
        } else if (field.type === 'ref') {
          const options = getRefOptions(ctx.draft, field.ref);
          input = `<select name="${field.key}"><option value="">（未選択）</option>${options
            .map((o) => `<option value="${escapeHtml(o.id)}" ${o.id === value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`)
            .join('')}</select>`;
        } else if (field.type === 'number') {
          input = `<input type="number" name="${field.key}" value="${value == null ? '' : escapeHtml(value)}" ${field.min != null ? `min="${field.min}"` : ''} />`;
        } else if (field.type === 'date') {
          input = `<input type="datetime-local" name="${field.key}" value="${toDatetimeLocalValue(value)}" />`;
        } else if (field.type === 'textarea') {
          input = `<textarea name="${field.key}" rows="3">${escapeHtml(value)}</textarea>`;
        } else {
          input = `<input type="text" name="${field.key}" value="${escapeHtml(value)}" />`;
        }
        return `<div class="form-row"><label>${escapeHtml(field.label)}</label>${input}</div>`;
      })
      .join('');

    openModal(`詳細編集：${row.name || row.id}`, `
      <form id="detail-form">
        <div class="form-grid">${rowsHtml}</div>
        <div class="form-actions">
          <button type="button" class="btn" id="detail-cancel">キャンセル</button>
          <button type="submit" class="btn primary">保存</button>
        </div>
      </form>
    `, {
      wide: true,
      onMount: (body) => {
        body.querySelector('#detail-cancel').onclick = () => closeModal();
        body.querySelector('#detail-form').addEventListener('submit', (e) => {
          e.preventDefault();
          ctx.pushUndo(collectionName);
          const fd = new FormData(e.target);
          for (const field of fields) {
            if (field.type === 'boolean') {
              setFieldValue(schema, row, field.key, fd.get(field.key) === 'on');
            } else if (field.type === 'number') {
              const raw = fd.get(field.key);
              setFieldValue(schema, row, field.key, raw === '' ? (field.nullable ? null : 0) : Number(raw));
            } else if (field.type === 'date') {
              setFieldValue(schema, row, field.key, fromDatetimeLocalValue(fd.get(field.key)));
            } else {
              setFieldValue(schema, row, field.key, fd.get(field.key));
            }
          }
          ctx.markDirty();
          closeModal();
          refreshTable();
          showToast('保存しました');
        });
      },
    });
  }

  async function openBulkEditModal() {
    const editableFields = schema.fields.filter((f) => f.key !== 'id' && f.editable !== false);
    openModal('一括編集', `
      <form id="bulk-form">
        <p class="hint">選択中の${viewState.selectedIds.size}件すべてに、同じ値を設定します。</p>
        <div class="form-row">
          <label>対象フィールド</label>
          <select name="field" id="bulk-field-select">
            ${editableFields.map((f) => `<option value="${f.key}">${escapeHtml(f.label)}</option>`).join('')}
          </select>
        </div>
        <div class="form-row" id="bulk-value-row"></div>
        <div class="form-actions">
          <button type="button" class="btn" id="bulk-cancel">キャンセル</button>
          <button type="submit" class="btn primary">プレビュー</button>
        </div>
      </form>
    `, {
      onMount: (body) => {
        const valueRow = body.querySelector('#bulk-value-row');
        const select = body.querySelector('#bulk-field-select');
        const renderValueInput = () => {
          const field = editableFields.find((f) => f.key === select.value);
          let input;
          if (field.type === 'boolean') input = `<select name="value"><option value="1">有効</option><option value="0">無効</option></select>`;
          else if (field.type === 'select') {
            input = `<select name="value">${(field.options || []).map((o) => `<option value="${escapeHtml(o.value)}">${escapeHtml(o.label)}</option>`).join('')}</select>`;
          } else if (field.type === 'ref') {
            const options = getRefOptions(ctx.draft, field.ref);
            input = `<select name="value">${options.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('')}</select>`;
          } else if (field.type === 'number') input = `<input type="number" name="value" ${field.min != null ? `min="${field.min}"` : ''} />`;
          else input = `<input type="text" name="value" />`;
          valueRow.innerHTML = `<label>値</label>${input}`;
        };
        renderValueInput();
        select.addEventListener('change', renderValueInput);
        body.querySelector('#bulk-cancel').onclick = () => closeModal();
        body.querySelector('#bulk-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const fieldKey = fd.get('field');
          const field = editableFields.find((f) => f.key === fieldKey);
          let value = fd.get('value');
          if (field.type === 'boolean') value = value === '1';
          else if (field.type === 'number') value = Number(value);
          closeModal();
          const result = await callOrAlert(() =>
            window.api.master.batchSetField(collectionName, ctx.draft[collectionName], Array.from(viewState.selectedIds), fieldKey, value)
          );
          if (!result) return;
          if (result.preview.length === 0) {
            await alertDialog('変更は発生しませんでした（すべて同じ値でした）。');
            return;
          }
          const confirmed = await confirmDialog(
            `次の${result.preview.length}件を変更します。\n\n` +
              result.preview.map((p) => `・${p.name}: ${p.from} → ${p.to}`).join('\n'),
            '適用する'
          );
          if (!confirmed) return;
          ctx.pushUndo(collectionName);
          ctx.draft[collectionName] = result.rows;
          ctx.markDirty();
          refreshTable();
          showToast(`${result.preview.length}件を一括編集しました`);
        });
      },
    });
  }

  async function openStagedAchievementModal() {
    const activityOptions = getRefOptions(ctx.draft, 'activities');
    openModal('多段階実績を生成', `
      <form id="staged-form">
        <p class="hint">同じ対象活動に対して、達成回数のしきい値ごとに独立した実績を一括で作成します。</p>
        <div class="form-grid">
          <div class="form-row"><label>実績名（共通部分）</label><input type="text" name="baseName" required placeholder="例：モデル作成数" /></div>
          <div class="form-row"><label>対象活動</label><select name="activityId" required>${activityOptions.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.label)}</option>`).join('')}</select></div>
          <div class="form-row"><label>しきい値（カンマ区切り）</label><input type="text" name="thresholds" required placeholder="例：1,5,10,50,100" /></div>
          <div class="form-row"><label>各段階の報酬MP</label><input type="number" name="rewardMp" min="0" value="0" /></div>
          <div class="form-row"><label>カテゴリー</label><input type="text" name="category" /></div>
          <div class="form-row"><label>アイコン</label><input type="text" name="icon" value="🏆" /></div>
          <div class="form-row checkbox-row"><input type="checkbox" name="hideUntilUnlocked" id="staged-hide" checked /><label for="staged-hide">未解除時は隠す</label></div>
        </div>
        <div class="form-actions">
          <button type="button" class="btn" id="staged-cancel">キャンセル</button>
          <button type="submit" class="btn primary">プレビュー</button>
        </div>
      </form>
    `, {
      wide: true,
      onMount: (body) => {
        body.querySelector('#staged-cancel').onclick = () => closeModal();
        body.querySelector('#staged-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const thresholds = String(fd.get('thresholds'))
            .split(',')
            .map((s) => Number(s.trim()))
            .filter((n) => Number.isFinite(n) && n > 0);
          if (thresholds.length === 0) {
            await alertDialog('しきい値を1つ以上、数値で入力してください。');
            return;
          }
          const spec = {
            baseName: fd.get('baseName'),
            description: '',
            icon: fd.get('icon') || '🏆',
            category: fd.get('category') || '',
            activityId: fd.get('activityId'),
            hideUntilUnlocked: fd.get('hideUntilUnlocked') === 'on',
            thresholds: thresholds.map((requiredCount) => ({ requiredCount, rewardMp: Number(fd.get('rewardMp')) || 0 })),
          };
          closeModal();
          const result = await callOrAlert(() => window.api.master.batchGenerateStagedAchievements(spec));
          if (!result) return;
          const confirmed = await confirmDialog(
            `次の${result.added.length}件の実績を追加します。\n\n` + result.added.map((a) => `・${a.name}`).join('\n'),
            '追加する'
          );
          if (!confirmed) return;
          ctx.pushUndo('achievements');
          ctx.draft.achievements = ctx.draft.achievements.concat(result.added);
          ctx.markDirty();
          refreshTable();
          showToast(`${result.added.length}件の実績を追加しました`);
        });
      },
    });
  }

  container.querySelector('#search-input').addEventListener('input', (e) => {
    viewState.searchText = e.target.value;
    refreshTable();
  });

  container.querySelector('#btn-add').addEventListener('click', () => {
    ctx.pushUndo(collectionName);
    const blank = createBlankRow(schema);
    blank.id = createId(ID_PREFIX_BY_COLLECTION[collectionName]);
    ctx.draft[collectionName].push(blank);
    ctx.markDirty();
    refreshTable();
    showToast('新しい行を追加しました（内容を入力してください）');
  });

  container.querySelector('#btn-duplicate').addEventListener('click', async () => {
    const selectedIds = Array.from(viewState.selectedIds);
    if (selectedIds.length === 0) return;
    const result = await callOrAlert(() => window.api.master.batchDuplicate(collectionName, ctx.draft[collectionName], selectedIds));
    if (!result) return;
    ctx.pushUndo(collectionName);
    ctx.draft[collectionName] = result.rows;
    ctx.markDirty();
    viewState.selectedIds.clear();
    refreshTable();
    refreshToolbarState();
    showToast(`${result.added.length}件を複製しました`);
  });

  if (statField) {
    const setStatus = async (enabledValue) => {
      const selectedIds = Array.from(viewState.selectedIds);
      if (selectedIds.length === 0) return;
      const result = await callOrAlert(() =>
        window.api.master.batchSetField(collectionName, ctx.draft[collectionName], selectedIds, statField.key, enabledValue)
      );
      if (!result) return;
      ctx.pushUndo(collectionName);
      ctx.draft[collectionName] = result.rows;
      ctx.markDirty();
      refreshTable();
      showToast(`${selectedIds.length}件を${enabledValue ? '有効化' : '無効化'}しました`);
    };
    container.querySelector('#btn-enable').addEventListener('click', () => setStatus(true));
    container.querySelector('#btn-disable').addEventListener('click', () => setStatus(false));
  }

  container.querySelector('#btn-bulk-edit').addEventListener('click', () => openBulkEditModal());
  container.querySelector('#btn-generate-staged')?.addEventListener('click', () => openStagedAchievementModal());
  container.querySelector('#btn-undo').addEventListener('click', () => {
    if (ctx.undo(collectionName)) {
      refreshTable();
      refreshToolbarState();
    }
  });

  refreshToolbarState();
  refreshTable();
}
