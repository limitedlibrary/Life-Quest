'use strict';

// スキーマ駆動のExcel風テーブルコンポーネント。状態（検索文字列・並び順・選択行）は
// 呼び出し側（collectionView.js）が持ち、このモジュールは「現在の状態を渡されたら
// そのとおりに描画する」ことだけを行う（単純な再描画方式。データ件数は数十〜数百件程度を
// 想定しており、仮想スクロール等の最適化は今回のスコープでは不要と判断した）。

import { escapeHtml, toDatetimeLocalValue, fromDatetimeLocalValue } from './util.js';
import { getFieldValue, getRefOptions } from './schemaClient.js';

function visibleFields(schema) {
  return schema.fields.filter((f) => f.key !== 'id');
}

function isRelevant(field, row) {
  if (!field.relevantWhen) return true;
  return Object.entries(field.relevantWhen).every(([key, value]) => row[key] === value);
}

function cellInputHtml(schema, field, row, draft) {
  const value = getFieldValue(schema, row, field.key);
  const editable = field.editable !== false;
  const relevant = isRelevant(field, row);
  const disabledAttr = !editable || !relevant ? 'disabled' : '';

  if (!editable) {
    return `<span class="cell-readonly" title="自動生成・変更不可">${escapeHtml(value)}</span>`;
  }
  if (field.type === 'boolean') {
    return `<input type="checkbox" data-field="${field.key}" ${value ? 'checked' : ''} ${disabledAttr} />`;
  }
  if (field.type === 'select') {
    const opts = (field.options || [])
      .map((o) => `<option value="${escapeHtml(o.value)}" ${o.value === value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`)
      .join('');
    return `<select data-field="${field.key}" ${disabledAttr}>${opts}</select>`;
  }
  if (field.type === 'ref') {
    const options = getRefOptions(draft, field.ref);
    const opts = [`<option value="">（未選択）</option>`]
      .concat(options.map((o) => `<option value="${escapeHtml(o.id)}" ${o.id === value ? 'selected' : ''}>${escapeHtml(o.label)}</option>`))
      .join('');
    return `<select data-field="${field.key}" ${disabledAttr}>${opts}</select>`;
  }
  if (field.type === 'number') {
    const min = field.min != null ? `min="${field.min}"` : '';
    const max = field.max != null ? `max="${field.max}"` : '';
    return `<input type="number" data-field="${field.key}" value="${value == null ? '' : escapeHtml(value)}" ${min} ${max} ${disabledAttr} />`;
  }
  if (field.type === 'date') {
    return `<input type="datetime-local" data-field="${field.key}" value="${toDatetimeLocalValue(value)}" ${disabledAttr} />`;
  }
  return `<input type="text" data-field="${field.key}" value="${escapeHtml(value)}" ${disabledAttr} />`;
}

function readInputValue(field, inputEl) {
  if (field.type === 'boolean') return inputEl.checked;
  if (field.type === 'number') return inputEl.value === '' ? (field.nullable ? null : 0) : Number(inputEl.value);
  if (field.type === 'date') return fromDatetimeLocalValue(inputEl.value);
  return inputEl.value;
}

function matchesSearch(schema, row, searchText) {
  if (!searchText) return true;
  const needle = searchText.toLowerCase();
  return visibleFields(schema).some((field) => {
    if (field.type !== 'string' && field.type !== 'textarea') return false;
    const value = getFieldValue(schema, row, field.key);
    return value && String(value).toLowerCase().includes(needle);
  });
}

function compareValues(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return -1;
  if (b == null) return 1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'ja');
}

// rows・ソート・フィルタ適用後の表示順を計算する（呼び出し側が選択範囲貼り付け等で
// 同じ順序を参照するために、描画と同じロジックを公開する）。
export function computeVisibleRows(schema, rows, { searchText, sortKey, sortDir }) {
  let visible = rows.filter((row) => matchesSearch(schema, row, searchText));
  if (sortKey) {
    visible = [...visible].sort((a, b) => {
      const result = compareValues(getFieldValue(schema, a, sortKey), getFieldValue(schema, b, sortKey));
      return sortDir === 'desc' ? -result : result;
    });
  }
  return visible;
}

export function renderTable(container, opts) {
  const { schema, rows, draft, selectedIds, searchText, sortKey, sortDir } = opts;
  const fields = visibleFields(schema);
  const visibleRows = computeVisibleRows(schema, rows, { searchText, sortKey, sortDir });
  const allSelected = visibleRows.length > 0 && visibleRows.every((r) => selectedIds.has(r.id));

  const headerCells = fields
    .map((f) => {
      const arrow = sortKey === f.key ? (sortDir === 'desc' ? ' ▼' : ' ▲') : '';
      return `<th data-sort="${f.key}">${escapeHtml(f.label)}${arrow}</th>`;
    })
    .join('');

  const bodyRows = visibleRows
    .map((row, rowIndex) => {
      const cells = fields
        .map((field, colIndex) => `<td data-row-index="${rowIndex}" data-col-index="${colIndex}" data-row-id="${row.id}">${cellInputHtml(schema, field, row, draft)}</td>`)
        .join('');
      return `
        <tr data-row-id="${row.id}" class="${selectedIds.has(row.id) ? 'selected' : ''}">
          <td class="select-cell"><input type="checkbox" class="row-select" data-row-id="${row.id}" ${selectedIds.has(row.id) ? 'checked' : ''} /></td>
          ${cells}
          <td class="detail-cell"><button type="button" class="btn-link" data-detail="${row.id}">詳細</button></td>
        </tr>
      `;
    })
    .join('');

  container.innerHTML = `
    <table class="master-table">
      <thead>
        <tr>
          <th class="select-cell"><input type="checkbox" id="select-all" ${allSelected ? 'checked' : ''} /></th>
          ${headerCells}
          <th></th>
        </tr>
      </thead>
      <tbody>
        ${bodyRows || `<tr><td colspan="${fields.length + 2}" class="empty-row">データがありません</td></tr>`}
      </tbody>
    </table>
  `;

  container.querySelector('#select-all')?.addEventListener('change', (e) => {
    opts.onToggleSelectAll(visibleRows.map((r) => r.id), e.target.checked);
  });

  container.querySelectorAll('.row-select').forEach((el) => {
    el.addEventListener('change', (e) => opts.onToggleSelect(el.dataset.rowId, e.target.checked));
  });

  container.querySelectorAll('[data-detail]').forEach((el) => {
    el.addEventListener('click', () => opts.onOpenDetail(el.dataset.detail));
  });

  container.querySelectorAll('th[data-sort]').forEach((el) => {
    el.addEventListener('click', () => opts.onSort(el.dataset.sort));
  });

  container.querySelectorAll('td[data-row-id] input, td[data-row-id] select').forEach((inputEl) => {
    const field = fields.find((f) => f.key === inputEl.dataset.field);
    inputEl.addEventListener('change', () => {
      opts.onChangeCell(inputEl.closest('td').dataset.rowId, field.key, readInputValue(field, inputEl));
    });
  });

  // Excelからの複数セル貼り付け：フォーカス中のセルを起点に、タブ区切り・改行区切りの
  // テキストを行列として展開し、呼び出し側へ（表示上の行・列インデックスで）渡す。
  // containerはrenderTable()が呼ばれるたびにinnerHTMLだけ入れ替わる（要素自体は再利用される）
  // ため、ここでのイベント登録は初回の1回だけに限定する（毎回登録するとリスナーが積み重なり、
  // 貼り付け時にonPasteBlockが複数回呼ばれてしまう）。呼び出し側は常に最新のoptsを
  // container.__lifeQuestTableOptsGetterから取得する。
  container.__lifeQuestTableOptsGetter = () => opts;
  if (!container.__lifeQuestPasteWired) {
    container.__lifeQuestPasteWired = true;
    container.addEventListener('paste', (e) => {
      const td = e.target.closest('td[data-row-id]');
      if (!td) return;
      const text = e.clipboardData.getData('text/plain');
      if (!text || (!text.includes('\t') && !text.includes('\n'))) return; // 単一セルなら既定の貼り付けに任せる
      e.preventDefault();
      const matrix = text
        .replace(/\r/g, '')
        .split('\n')
        .filter((line, idx, arr) => !(idx === arr.length - 1 && line === ''))
        .map((line) => line.split('\t'));
      container.__lifeQuestTableOptsGetter().onPasteBlock(Number(td.dataset.rowIndex), Number(td.dataset.colIndex), matrix);
    });
  }

  return { visibleRows, fields };
}

export { visibleFields, isRelevant };
