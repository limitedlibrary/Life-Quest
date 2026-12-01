'use strict';

export async function renderSettings(root) {
  const settings = await window.api.settings.get();

  root.innerHTML = `
    <div class="view-header">
      <div>
        <div class="view-title">⚙️ 設定</div>
        <div class="view-sub">通知・音・ウィジェットの挙動やデータの管理ができます</div>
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
        Life Quest Ver.0.1<br/>
        自分の学習・制作活動をクエストや実績のように記録・管理するデスクトップ常駐アプリです。<br/>
        データはこのPC内（Electronのユーザーデータフォルダ）にのみ保存され、外部サーバーへは送信されません。
      </div>
    </div>
  `;

  root.querySelector('#notifications-enabled').addEventListener('change', (e) => {
    window.api.settings.update({ notificationsEnabled: e.target.checked });
  });
  root.querySelector('#sound-enabled').addEventListener('change', (e) => {
    window.api.settings.update({ soundEnabled: e.target.checked });
  });
  root.querySelector('#widget-always-on-top').addEventListener('change', (e) => {
    window.api.widget.setAlwaysOnTop(e.target.checked);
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
