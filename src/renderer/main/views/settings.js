'use strict';

export async function renderSettings(root) {
  const [settings, budget] = await Promise.all([window.api.settings.get(), window.api.budget.get()]);
  const fontScale = settings.fontScale || 1;

  root.innerHTML = `
    <div class="view-header">
      <div>
        <div class="view-title">⚙️ 設定</div>
        <div class="view-sub">通知・音・ウィジェットの挙動やデータの管理ができます</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">🛠️ Life Quest Editor</div>
      <p style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">
        活動・クエスト・実績・報酬交換所・報酬予算の内容を、表形式でまとめて編集できる別ウィンドウです。
        編集した内容は、ここでの「反映」操作を行うまでゲーム本体には影響しません。
      </p>
      <div class="toolbar">
        <button class="btn gold" id="btn-open-editor">エディターを開く</button>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">通知・演出</div>
      <div class="form-row checkbox-row">
        <input type="checkbox" id="notifications-enabled" ${settings.notificationsEnabled !== false ? 'checked' : ''} />
        <label for="notifications-enabled">クエスト達成・実績解除のポップアップ通知を表示する</label>
      </div>
      <div class="form-row checkbox-row">
        <input type="checkbox" id="sound-enabled" ${settings.soundEnabled !== false ? 'checked' : ''} />
        <label for="sound-enabled">通知音を再生する</label>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">常駐ウィジェット</div>
      <div class="form-row checkbox-row">
        <input type="checkbox" id="widget-always-on-top" ${settings.widgetAlwaysOnTop !== false ? 'checked' : ''} />
        <label for="widget-always-on-top">常に最前面に表示する</label>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">文字の大きさ</div>
      <p style="font-size:12px;color:var(--text-dim);margin-bottom:10px;">
        管理画面・ウィジェットの文字サイズを調整できます（見づらい場合は大きくしてください）。
      </p>
      <div class="form-row">
        <label for="font-scale">文字サイズ: <span id="font-scale-label">${Math.round(fontScale * 100)}%</span></label>
        <input type="range" id="font-scale" min="0.85" max="1.5" step="0.05" value="${fontScale}" />
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">💠 報酬予算（金銭報酬）</div>
      <p style="font-size:12px;color:var(--text-dim);margin-bottom:10px;">
        報酬交換所の「金銭報酬」に使う、月あたりの予算とMP換算レートの設定です。各交換所アイテムの金額は個別に設定できます。
      </p>
      <div class="form-row">
        <label for="budget-monthly">月あたりの予算（円）</label>
        <input type="number" id="budget-monthly" min="0" step="1" value="${budget.monthlyBudgetYen}" />
      </div>
      <div class="form-row">
        <label for="budget-rate">MP → 円 の目安レート（1MPあたり円）</label>
        <input type="number" id="budget-rate" min="0" step="0.1" value="${budget.mpToYenRate}" />
      </div>
      <div class="form-row checkbox-row">
        <input type="checkbox" id="budget-carryover" ${budget.carryOverUnused ? 'checked' : ''} />
        <label for="budget-carryover">使い切らなかった予算を翌月に繰り越す</label>
      </div>
    </div>

    <div class="panel">
      <div class="panel-title">サンプル報酬の追加</div>
      <p style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">
        Ver.0.2のサンプル（クエスト・実績の報酬設定、交換所アイテム）を追加します。既存のデータは上書きされません（同名のものはスキップされます）。
      </p>
      <div class="toolbar">
        <button class="btn" id="btn-apply-samples">サンプル報酬を追加</button>
      </div>
      <div id="samples-status" style="font-size:12px;color:var(--text-dim);margin-top:8px;"></div>
    </div>

    <div class="panel">
      <div class="panel-title">データのバックアップ・復元</div>
      <p style="font-size:12px;color:var(--text-dim);margin-bottom:12px;">
        活動カウンター・活動履歴・クエスト・実績などすべてのデータをJSONファイルとして保存・復元できます。
      </p>
      <div class="toolbar">
        <button class="btn gold" id="btn-export">バックアップを保存</button>
        <button class="btn" id="btn-import">バックアップから復元</button>
      </div>
      <div id="backup-status" style="font-size:12px;color:var(--text-dim);margin-top:8px;"></div>
    </div>

    <div class="panel">
      <div class="panel-title">このアプリについて</div>
      <div style="font-size:12px;color:var(--text-dim);line-height:1.8;">
        Life Quest Ver.0.3<br/>
        自分の学習・制作活動をクエストや実績のように記録・管理するデスクトップ常駐アプリです。<br/>
        データはこのPC内（Electronのユーザーデータフォルダ）にのみ保存され、外部サーバーへは送信されません。
      </div>
    </div>
  `;

  root.querySelector('#btn-open-editor').addEventListener('click', () => {
    window.api.editor.open();
  });

  root.querySelector('#notifications-enabled').addEventListener('change', (e) => {
    window.api.settings.update({ notificationsEnabled: e.target.checked });
  });
  root.querySelector('#sound-enabled').addEventListener('change', (e) => {
    window.api.settings.update({ soundEnabled: e.target.checked });
  });
  root.querySelector('#widget-always-on-top').addEventListener('change', (e) => {
    window.api.widget.setAlwaysOnTop(e.target.checked);
  });

  const fontScaleInput = root.querySelector('#font-scale');
  const fontScaleLabel = root.querySelector('#font-scale-label');
  fontScaleInput.addEventListener('input', () => {
    fontScaleLabel.textContent = `${Math.round(Number(fontScaleInput.value) * 100)}%`;
  });
  fontScaleInput.addEventListener('change', async () => {
    const value = Number(fontScaleInput.value);
    await window.api.settings.update({ fontScale: value });
    document.documentElement.style.setProperty('--font-scale', String(value));
  });

  root.querySelector('#budget-monthly').addEventListener('change', (e) => {
    window.api.budget.update({ monthlyBudgetYen: Math.max(0, Number(e.target.value) || 0) });
  });
  root.querySelector('#budget-rate').addEventListener('change', (e) => {
    window.api.budget.update({ mpToYenRate: Math.max(0, Number(e.target.value) || 0) });
  });
  root.querySelector('#budget-carryover').addEventListener('change', (e) => {
    window.api.budget.update({ carryOverUnused: e.target.checked });
  });

  const samplesStatusEl = root.querySelector('#samples-status');
  root.querySelector('#btn-apply-samples').addEventListener('click', async () => {
    const result = await window.api.samples.applyRewards();
    samplesStatusEl.textContent = `サンプルを追加しました（クエスト${result.questsUpdated.length}件・実績${result.achievementsUpdated.length}件・交換所${result.shopItemsAdded.length}件）`;
  });

  const statusEl = root.querySelector('#backup-status');
  root.querySelector('#btn-export').addEventListener('click', async () => {
    const result = await window.api.backup.export();
    statusEl.textContent = result.ok ? `保存しました: ${result.filePath}` : 'キャンセルされました';
  });
  root.querySelector('#btn-import').addEventListener('click', async () => {
    const result = await window.api.backup.import();
    if (result.ok) {
      statusEl.textContent = '復元しました。';
    } else if (result.error) {
      statusEl.textContent = `復元に失敗しました: ${result.error}`;
    } else {
      statusEl.textContent = 'キャンセルされました';
    }
  });
}
