'use strict';

const path = require('path');
const { app, Tray, Menu, nativeImage } = require('electron');

const { Store } = require('./store');
const windows = require('./windows');
const { registerIpcHandlers } = require('./ipc');

const PRELOAD_PATH = path.join(__dirname, '..', 'preload', 'preload.js');

global.__lifeQuestQuitting = false;

let store = null;
let tray = null;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const widget = windows.getWidgetWindow();
    if (widget) {
      if (widget.isMinimized()) widget.restore();
      widget.show();
      widget.focus();
    }
  });

  app.whenReady().then(bootstrap);
}

function bootstrap() {
  store = new Store(path.join(app.getPath('userData'), 'data'));
  store.load();

  windows.init({
    preloadPath: PRELOAD_PATH,
    getSettings: () => store.getSettings(),
    onBoundsChange: (bounds) => store.updateSettings({ widgetBounds: bounds }),
  });

  registerIpcHandlers({ store, windows });

  windows.createWidgetWindow();
  createTray();

  if (process.env.LIFE_QUEST_SMOKE_TEST === '1') {
    runSmokeTest();
  }

  app.on('activate', () => {
    const widget = windows.getWidgetWindow();
    if (widget) widget.show();
  });
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 開発確認用の自走スモークテスト（LIFE_QUEST_SMOKE_TEST=1 のときだけ実行）。
// 各画面の切り替え・モーダル表示・ウィジェットからの記録操作をヘッドレスに検証する。
async function runSmokeTest() {
  try {
    await runSmokeTestSteps();
  } catch (err) {
    console.error('[smoke-test] FAILED', err);
  }
  global.__lifeQuestQuitting = true;
  app.quit();
}

async function runSmokeTestSteps() {
  const mainWin = windows.openMainWindow();
  await new Promise((resolve) => mainWin.webContents.once('did-finish-load', resolve));
  await wait(800);

  const views = ['dashboard', 'activities', 'quests', 'achievements', 'rewards', 'history', 'settings'];
  for (const view of views) {
    await mainWin.webContents.executeJavaScript(
      `document.querySelector('[data-view="${view}"]').click()`
    );
    await wait(500);
    const len = await mainWin.webContents.executeJavaScript('document.getElementById("view-root").innerText.length');
    console.log(`[smoke-test] view=${view} text length=${len}`);
  }

  await mainWin.webContents.executeJavaScript(`document.querySelector('[data-view="rewards"]').click()`);
  await wait(500);
  for (const tab of ['receive', 'shop', 'owned', 'mp-history']) {
    await mainWin.webContents.executeJavaScript(`document.querySelector('[data-tab="${tab}"]').click()`);
    await wait(400);
    const len = await mainWin.webContents.executeJavaScript('document.getElementById("reward-tab-body").innerText.length');
    console.log(`[smoke-test] reward-tab=${tab} text length=${len}`);
  }

  await mainWin.webContents.executeJavaScript(`document.querySelector('[data-view="activities"]').click()`);
  await wait(400);
  await mainWin.webContents.executeJavaScript(`document.getElementById('btn-new-activity').click()`);
  await wait(300);
  const modalOpen = await mainWin.webContents.executeJavaScript(
    `!document.getElementById('modal-root').classList.contains('hidden')`
  );
  console.log(`[smoke-test] activity modal opened=${modalOpen}`);
  await mainWin.webContents.executeJavaScript(`document.getElementById('cancel-btn').click()`);

  const widget = windows.getWidgetWindow();
  await wait(300);
  const addBtnCount = await widget.webContents.executeJavaScript(`document.querySelectorAll('.counter-add').length`);
  console.log(`[smoke-test] widget counter buttons=${addBtnCount}`);
  if (addBtnCount > 0) {
    await widget.webContents.executeJavaScript(`document.querySelector('.counter-add').click()`);
    await wait(500);
    const toastVisible = await widget.webContents.executeJavaScript(
      `!document.getElementById('toast').classList.contains('hidden')`
    );
    console.log(`[smoke-test] widget toast visible after add=${toastVisible}`);
    await widget.webContents.executeJavaScript(`document.getElementById('toast-undo').click()`);
    await wait(500);

    // 今度は取り消さずに記録する → デイリークエスト達成 → 報酬グラント(未受け取り)が作られるはず
    await widget.webContents.executeJavaScript(`document.querySelector('.counter-add').click()`);
    await wait(500);
  }

  const mpBefore = await mainWin.webContents.executeJavaScript(`window.api.mp.summary()`);
  console.log(`[smoke-test] mp balance before claim=${mpBefore.balance}`);

  await mainWin.webContents.executeJavaScript(`document.querySelector('[data-view="rewards"]').click()`);
  await wait(500);
  await mainWin.webContents.executeJavaScript(`document.querySelector('[data-tab="receive"]').click()`);
  await wait(500);
  const claimBtnCount = await mainWin.webContents.executeJavaScript(`document.querySelectorAll('[data-action="claim"]').length`);
  console.log(`[smoke-test] pending claim buttons=${claimBtnCount}`);
  if (claimBtnCount > 0) {
    await mainWin.webContents.executeJavaScript(`document.querySelector('[data-action="claim"]').click()`);
    await wait(500);
  }

  const mpAfter = await mainWin.webContents.executeJavaScript(`window.api.mp.summary()`);
  console.log(`[smoke-test] mp balance after claim=${mpAfter.balance}`);

  console.log('[smoke-test] done');
}

function createTray() {
  // 専用アイコン画像は未同梱のため空アイコンを使用（README参照：任意で置き換え可能）。
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip('Life Quest');

  const rebuildMenu = () => {
    const widget = windows.getWidgetWindow();
    const widgetVisible = widget ? widget.isVisible() : false;
    const menu = Menu.buildFromTemplate([
      {
        label: widgetVisible ? 'ウィジェットを隠す' : 'ウィジェットを表示',
        click: () => windows.toggleWidgetVisibility(),
      },
      { label: '管理画面を開く', click: () => windows.openMainWindow() },
      { type: 'separator' },
      {
        label: '終了',
        click: () => {
          global.__lifeQuestQuitting = true;
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(menu);
  };

  rebuildMenu();
  tray.on('click', () => windows.toggleWidgetVisibility());
  // メニューを開く直前に毎回再構築し、表示/非表示ラベルを最新化する
  tray.on('right-click', rebuildMenu);
}

app.on('window-all-closed', () => {
  // 常駐アプリのため、ウィンドウを閉じてもアプリは終了しない（トレイの「終了」で終了する）
});

app.on('before-quit', () => {
  global.__lifeQuestQuitting = true;
});
