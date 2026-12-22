import { useEffect, useState } from 'react';
import { needsHomeScreen } from './client';

export function PushGuide({ me, b, enable, busy, inbox = false, act }) {
  const key = 'mission.push.guide.' + me.id;
  const [later, setLater] = useState(
    () => localStorage.getItem(key) === 'later',
  );
  const [testing, setTesting] = useState(false);
  useEffect(() => {
    if (!testing) return;
    const timer = setTimeout(() => setTesting(false), 30000);
    return () => clearTimeout(timer);
  }, [testing]);
  const permission = window.Notification?.permission;
  const ready = me.push && permission === 'granted';
  if (!inbox && !testing && (ready || later)) return null;

  async function test() {
    setTesting(false);
    const ok = ready && inbox ? await act('testPush') : await enable();
    if (ok) setTesting(true);
  }

  return (
    <section className="panel">
      <h2>
        {inbox ? '手機通知' : '鎖屏都收到工作通知'} ·{' '}
        {ready ? '已訂閱' : '待設定'}
      </h2>
      {needsHomeScreen ? (
        <p className="notice">
          iPhone 需 iOS 16.4 或以上。用 Safari 分享 → 加入主畫面，再從 Mission
          圖示開啟。如果已綁定 Safari，請先找 FT 解除舊綁定。
        </p>
      ) : (
        <p>
          按下方按鈕，允許通知，再鎖屏等候測試。當值期間保持登入，毋須一直開住頁面。
        </p>
      )}
      {!b.vapid && (
        <p className="notice">尚未設定推送金鑰。仍可查看站內通知。</p>
      )}
      {permission === 'denied' && (
        <p className="notice">
          通知已被封鎖。請在手機或瀏覽器設定允許 Mission 通知，再重新開啟。
        </p>
      )}
      <div className="line">
        <button
          className="primary"
          disabled={
            busy || !b.vapid || needsHomeScreen || permission === 'denied'
          }
          onClick={test}
        >
          {ready ? '15 秒鎖屏測試' : '開啟通知並於 15 秒後測試'}
        </button>
        {!inbox && (
          <button
            onClick={() => {
              localStorage.setItem(key, 'later');
              setLater(true);
              setTesting(false);
            }}
          >
            {testing ? '完成' : '稍後設定'}
          </button>
        )}
        {inbox && me.push && (
          <button
            disabled={busy}
            onClick={async () => {
              if (await act('unsubscribe')) setTesting(false);
            }}
          >
            停止推送
          </button>
        )}
      </div>
      {testing && (
        <p role="status" className="notice">
          已安排測試，請立即鎖屏。約 15 秒後發送，網絡或省電設定可能令通知延遲。
        </p>
      )}
      <details>
        <summary>鎖屏收唔到通知？</summary>
        <p>iPhone：設定 → 通知 → Mission，開啟鎖定畫面及聲音，檢查專注模式。</p>
        <p>
          Android：允許 Chrome
          網站通知，在系統通知設定開啟鎖定畫面通知，檢查勿擾及省電模式。
        </p>
        {inbox && ready && (
          <button
            disabled={busy}
            onClick={async () => setTesting(await enable())}
          >
            重新訂閱及測試
          </button>
        )}
      </details>
    </section>
  );
}
