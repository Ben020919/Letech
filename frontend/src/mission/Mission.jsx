import { PushGuide } from './PushGuide';
import { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  request,
  needsHomeScreen,
  tokenKey,
  pendingKey,
  push,
  keyAuth,
  roles,
  shiftDate,
  tm,
} from './client';
import { Tasks, Schedule, Report, Screen } from './Tasks';
import { Staff, Planner, Templates, Inbox } from './Management';
import { Weekly } from './Weekly';
import './mission.css';

const resumeKey = 'letech.mission.resume';
const menus = [
  '今日任務',
  '每週排程',
  '任務排程',
  '人手調配',
  '員工管理',
  '任務範本',
  '通知中心',
  '歷史及報告',
];
const personalMenus = ['我的工作', '通知中心', '個人紀錄'];
function Brand() {
  return (
    <strong className="brand">
      <i>↗</i> Mission
    </strong>
  );
}
function Login({ api, enter, personal }) {
  const remembered = localStorage.getItem(resumeKey);
  const [mode, setMode] = useState(
    personal || remembered ? 'join' : 'password',
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(() =>
    JSON.parse(localStorage.getItem(pendingKey) || 'null'),
  );
  useEffect(() => {
    let alive = true;
    request(api, 'status')
      .then((d) => {
        if (alive && d.setup) setMode('setup');
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    if (!pending)
      return () => {
        alive = false;
      };
    const id = setInterval(async () => {
      try {
        const r = await request(api, 'login', {
          action: 'poll',
          token: pending.token,
        });
        if (!alive) return;
        if (r.approved) {
          localStorage.removeItem(resumeKey);
          enter(pending.token);
        } else if (!r.pending) {
          localStorage.removeItem(pendingKey);
          setPending(null);
          setError(
            pending.expires && Date.now() >= pending.expires * 1000
              ? '確認碼已過 5 分鐘有效期，請重新申請並即時向 FT 展示新碼。'
              : '呢個確認碼已失效。請向 FT 核對有冇批咗另一個確認碼。',
          );
        }
      } catch {
        if (alive) setError('未能連線，正重試');
      }
    }, 4000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [api, pending, enter]);
  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const fields = Object.fromEntries(new FormData(e.currentTarget));
      const res =
        e.nativeEvent.submitter?.value === 'key'
          ? await keyAuth(api, fields.name, false)
          : await request(api, 'login', {
              ...fields,
              action: mode,
              token: mode === 'join' ? remembered || '' : undefined,
            });
      if (res.approved) {
        if (mode === 'join') localStorage.removeItem(resumeKey);
        enter(res.token);
      } else {
        localStorage.setItem(pendingKey, JSON.stringify(res));
        setPending(res);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  const pt = mode === 'join',
    setup = mode === 'setup';
  return (
    <main className="gate">
      <section>
        <div className="intro">
          <Brand />
          <div>
            <small>LETECH / 倉務協作</small>
            <h1>
              每一更，
              <br />
              都知道下一步。
            </h1>
            <p>
              查看當日工作、確認進度，
              <br />
              需要支援時聯絡負責同事。
            </p>
          </div>
          <svg viewBox="0 0 360 158" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((n) => (
              <g
                key={n}
                transform={
                  'translate(' + (n * 74 - 6) + ' ' + (96 - n * 20) + ')'
                }
              >
                <path
                  fill={n === 4 ? '#65e6bf' : '#29615f'}
                  d="M0 20 36 0 72 20 36 40Z"
                />
                <path
                  fill={n === 4 ? '#36b799' : '#204f50'}
                  d="M0 20 36 40V84L0 64Z"
                />
                <path
                  fill={n === 4 ? '#248576' : '#153f41'}
                  d="M72 20 36 40V84L72 64Z"
                />
                <path
                  stroke="#b1e8c7"
                  opacity=".6"
                  strokeWidth="5"
                  fill="none"
                  d="M18 10 54 30V44"
                />
              </g>
            ))}
          </svg>
        </div>
        <form onSubmit={submit}>
          <small>LETECH / MISSION</small>
          <h2>
            {pending
              ? '等候 FT 確認'
              : setup
                ? '建立首位主管'
                : pt
                  ? '進入我的工作'
                  : '管理人員登入'}
          </h2>
          {pending ? (
            <>
              <p>請向當值 FT 展示以下確認碼，5 分鐘內有效。</p>
              <h1>{pending.code}</h1>
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem(pendingKey);
                  setPending(null);
                }}
              >
                返回登入
              </button>
            </>
          ) : (
            <>
              <p>
                {pt
                  ? remembered
                    ? '已保留手機綁定。當值時請用最新員工名登入，已改英文名嘅同事只需輸入英文名。'
                    : '已綁定請用原本瀏覽器或主畫面圖示。首次使用請於當值時輸入最新員工名，並請 FT 當面確認。'
                  : '供主管及全職同事使用。'}
              </p>
              {pt && needsHomeScreen && !remembered && (
                <p className="notice">
                  想收鎖屏通知？請先用 Safari 分享 →
                  加入主畫面，從圖示開啟後才申請綁定。
                </p>
              )}
              <label>
                員工名稱
                <input
                  name="name"
                  autoComplete="username"
                  required
                  maxLength="32"
                  placeholder="輸入名字"
                />
              </label>
              {setup && (
                <label>
                  首次設定碼
                  <input name="key" required type="password" />
                </label>
              )}
              {!pt && (
                <label>
                  管理密碼
                  <input
                    name="password"
                    type="password"
                    minLength="12"
                    required
                    autoComplete={setup ? 'new-password' : 'current-password'}
                    placeholder="最少 12 個字元"
                  />
                </label>
              )}
              <button className="primary" disabled={busy}>
                {busy
                  ? '處理中…'
                  : pt
                    ? remembered
                      ? '重新登入'
                      : '申請綁定手機'
                    : setup
                      ? '完成設定'
                      : '登入'}{' '}
                →
              </button>
              {!pt && !setup && (
                <button value="key" formNoValidate disabled={busy}>
                  用通行密鑰登入
                </button>
              )}
              {!setup && (
                <button
                  type="button"
                  className="flat"
                  onClick={() => {
                    setError('');
                    setMode(pt ? 'password' : 'join');
                  }}
                >
                  {pt ? '主管 / FT 登入' : '兼職同事登入'}
                </button>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <Link to="/">← 返回 Letech</Link>
        </form>
      </section>
    </main>
  );
}

export default function Mission({ api, personal }) {
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey));
  const [date, setDate] = useState('');
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('');
  const [err, setErr] = useState('');
  const [progress, setProgress] = useState({});
  const [busy, setBusy] = useState(false);
  const [tv, setTv] = useState(false);
  const nav = useNavigate();
  const seq = useRef(0);
  const enter = useCallback((t) => {
    seq.current++;
    localStorage.removeItem(pendingKey);
    if (t) localStorage.setItem(tokenKey, t);
    else localStorage.removeItem(tokenKey);
    setData(null);
    setDate('');
    setToken(t);
    setTab('');
    setProgress({});
    setErr('');
    setTv(false);
  }, []);
  const weekly = tab === '每週排程';
  const refresh = useCallback(async () => {
    if (!token) return;
    const n = ++seq.current;
    try {
      const d = await request(
        api,
        'board?day=' + date + (weekly ? '&weekly=true' : ''),
        null,
        token,
      );
      if (n !== seq.current) return;
      setData(d);
      setErr((old) => (old.startsWith('同步失敗') ? '' : old));
      if (d.me.role === 'PT' && !personal) nav('/my-tasks', { replace: true });
      if (d.me.role !== 'PT' && personal) nav('/mission', { replace: true });
    } catch (e) {
      if (n !== seq.current) return;
      if (e.status === 401) enter(null);
      else {
        setErr('同步失敗 · ' + e.message);
        setData(null);
      }
    }
  }, [api, token, date, enter, nav, personal, weekly]);
  useEffect(() => {
    if ('serviceWorker' in navigator)
      navigator.serviceWorker.register('/mission-sw.js').catch(() => {});
    const invalidate = () => {
      seq.current++;
    };
    const onStorage = (e) => {
      if (e.key === tokenKey) location.reload();
    };
    window.addEventListener('storage', onStorage);
    const timer = setInterval(refresh, 10000);
    const initial = setTimeout(refresh, 0);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(timer);
      clearTimeout(initial);
      invalidate();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [refresh]);
  const hasLinks = data?.tasks?.some((t) => t.inspection && !t.closed);
  const pday = data?.day;
  useEffect(() => {
    if (!hasLinks) return;
    let alive = true;
    const load = () =>
      request(api, 'progress?day=' + pday, null, token)
        .then((p) => {
          if (alive) setProgress(p);
        })
        .catch(() => {
          if (alive) setProgress({});
        });
    load();
    const id = setInterval(load, 20000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [hasLinks, pday, token, api]);
  async function run(fn) {
    if (busy) return false;
    setBusy(true);
    setErr('');
    try {
      await fn();
      await refresh();
      return true;
    } catch (e) {
      if (e.status === 409) await refresh();
      setErr(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function act(action, args = {}) {
    if (action === 'logout' || action === 'signout') {
      try {
        const result = await request(api, 'change', { action }, token);
        if (result.resume) localStorage.setItem(resumeKey, result.resume);
        else if (data.me.role === 'PT') localStorage.removeItem(resumeKey);
      } catch {
        setErr('登出失敗，請檢查網絡再試');
        return;
      }
      enter(null);
      return;
    }
    return run(() =>
      request(
        api,
        'change',
        { day: data.day, revision: data.revision, action, ...args },
        token,
      ),
    );
  }
  if (!token)
    return (
      <div className="ms">
        <Login {...{ api, personal, enter }} />
      </div>
    );
  if (!data)
    return (
      <div className="ms">
        <section className="panel">
          {err || '正在載入工作安排…'}{' '}
          {err && <button onClick={refresh}>重試</button>}
        </section>
      </div>
    );
  const b = data,
    me = b.me,
    pt = me.role === 'PT',
    admin = me.role === 'ADMIN';
  const menu = pt ? personalMenus : menus;
  const page = menu.includes(tab) ? tab : menu[0];
  const people = Object.fromEntries((b.people || [me]).map((p) => [p.id, p]));
  const name = (i) => people[i]?.name || '未指定';
  const props = {
    b,
    people,
    me,
    pt,
    admin,
    name,
    act,
    busy,
    progress,
    setTab,
    setDate,
    api,
  };
  const pending = b.requests?.length || 0;
  const unread = b.notes?.filter((n) => !n.seen).length || 0;
  const old = b.day < b.today;
  const switchPage = (item) => {
    setTab(item);
    if (item === '今日任務' || item === '我的工作') setDate('');
    setErr('');
  };
  if (tv && !pt && b.day === b.today)
    return (
      <div className="ms">
        <Screen {...props} exit={() => setTv(false)} />
      </div>
    );
  return (
    <div className={'ms ' + (pt ? 'pt' : '')}>
      <div className="shell">
        <header className="mast">
          <Brand />
          <div className="line">
            <span>
              {me.name} · {roles[me.role]}
            </span>
            {!pt && (
              <>
                <Link to="/">返回 Letech</Link>
                <button
                  onClick={() => {
                    setDate('');
                    setTv(true);
                  }}
                >
                  電視看板
                </button>
              </>
            )}
            <button
              onClick={() => {
                if (
                  confirm(
                    pt
                      ? '登出會暫停推送並保留手機綁定。同一瀏覽器下次輸入名字即可登入。公用手機請用「解除綁定」。'
                      : '確認登出？',
                  )
                )
                  act(pt ? 'signout' : 'logout');
              }}
            >
              登出
            </button>
            {pt && (
              <button
                onClick={() => {
                  if (confirm('解除綁定會登出及移除推送，下次需 FT 重新批准。'))
                    act('logout');
                }}
              >
                解除綁定
              </button>
            )}
          </div>
        </header>
        {!b.locked && (
          <nav>
            {menu.map((item) => (
              <button
                key={item}
                className={page === item ? 'selected' : ''}
                onClick={() => switchPage(item)}
              >
                {item}
                {item === '通知中心' && unread > 0
                  ? ' · ' + unread
                  : item === '員工管理' && pending
                    ? ' · ' + pending
                    : ''}
              </button>
            ))}
          </nav>
        )}
        {err && (
          <aside role="alert" onClick={() => setErr('')}>
            {err} ×
          </aside>
        )}
        {b.locked ? (
          <section className="panel">
            <h2>目前未在當值時段</h2>
            <p>
              {b.shift
                ? b.shift.start + ' – ' + b.shift.end
                : '今日尚未安排更次'}
              。請聯絡 FT 核對。已保留手機綁定。
            </p>
          </section>
        ) : (
          <>
            <section className="heading">
              <div>
                <small>
                  {b.day} / 香港時間 {tm(b.clock)}
                </small>
                <h1>{page}</h1>
              </div>
              {(!pt || page === '個人紀錄') &&
                !['通知中心', '員工管理'].includes(page) && (
                  <div className="line dates">
                    <button onClick={() => setDate(shiftDate(b.day, -1))}>
                      ‹
                    </button>
                    <input
                      aria-label="工作日期"
                      type="date"
                      value={b.day}
                      max={pt ? b.today : undefined}
                      onChange={(e) => setDate(e.target.value)}
                    />
                    <button
                      disabled={pt && !old}
                      onClick={() => setDate(shiftDate(b.day, 1))}
                    >
                      ›
                    </button>
                    <button onClick={() => setDate('')}>今天</button>
                  </div>
                )}
            </section>
            {!pt && b.vapid && !me.push && page === '今日任務' && (
              <button className="notice" onClick={() => switchPage('通知中心')}>
                本次登入未開啟手機推送 · 前往設定 →
              </button>
            )}
            {!pt && pending > 0 && page !== '員工管理' && (
              <button className="notice" onClick={() => switchPage('員工管理')}>
                {pending} 個裝置申請等候核對 →
              </button>
            )}
            {!pt &&
              (!b.lastTick ||
                Date.parse(b.clock) - Date.parse(b.lastTick) > 180000) && (
                <p className="notice">
                  提醒排程未連線或已超過 3 分鐘未執行。請檢查雲端排程。
                </p>
              )}
            {pt && page === '我的工作' && (
              <PushGuide
                {...props}
                enable={() => run(() => push(api, b.vapid))}
              />
            )}
            {pt && page === '我的工作' && (
              <section className="panel line">
                {b.shifts[me.id]?.start} – {b.shifts[me.id]?.end}
                <button
                  onClick={() =>
                    act('lunch', { lunch: !b.shifts[me.id]?.lunch })
                  }
                >
                  {b.shifts[me.id]?.lunch ? '結束午飯' : '開始午飯'}
                </button>
                {(!me.push ||
                  window.Notification?.permission !== 'granted') && (
                  <button className="notice" onClick={() => setTab('通知中心')}>
                    手機未開通知 · 前往設定
                  </button>
                )}
              </section>
            )}
            {pt &&
              page !== '通知中心' &&
              b.tasks.some((t) => !t.closed && !t.crew[me.id]?.ack) && (
                <button
                  className="notice"
                  role="status"
                  onClick={() => switchPage('我的工作')}
                >
                  有新工作待確認 ·{' '}
                  {b.tasks
                    .filter((t) => !t.closed && !t.crew[me.id]?.ack)
                    .map((t) => t.title)
                    .join('、')}
                </button>
              )}
            {!pt &&
              page !== '每週排程' &&
              !old &&
              ['今日任務', '人手調配', '任務排程', '任務範本'].includes(page) &&
              admin && (
                <button
                  className="notice"
                  onClick={() => switchPage('每週排程')}
                >
                  此頁直接更新正式安排 · 前往每週排程編輯草稿 →
                </button>
              )}
            <article key={weekly ? page : page + b.day}>
              {page === '每週排程' &&
                (!date || date === b.day ? (
                  <Weekly {...props} />
                ) : (
                  <p>載入排程中…</p>
                ))}
              {page === menu[0] && <Tasks {...props} />}
              {page === '任務排程' && <Schedule {...props} />}
              {page === '人手調配' && <Planner {...props} />}
              {page === '員工管理' && <Staff {...props} />}
              {page === '任務範本' && <Templates {...props} />}
              {page === '通知中心' && (
                <Inbox
                  {...props}
                  enable={() => run(() => push(api, b.vapid))}
                  register={() => run(() => keyAuth(api, me.name, true))}
                />
              )}
              {(page === '歷史及報告' || page === '個人紀錄') && (
                <Report {...props} />
              )}
            </article>
          </>
        )}
      </div>
    </div>
  );
}
