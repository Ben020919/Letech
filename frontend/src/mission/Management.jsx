import { PushGuide } from './PushGuide';
import { useState } from 'react';
import { roles, tm, shiftDate, companyHours } from './client';
import { Assignment, Modal, Timeline } from './Tasks';

export function Staff({ b, admin, me, act, name, busy }) {
  const pts = b.people.filter((p) => p.active && p.role === 'PT');
  const [shiftOnly, setShiftOnly] = useState(false);
  const monitored = pts.filter((p) => !shiftOnly || b.shifts[p.id]);
  const missing = monitored.filter((p) => !p.push);
  const offline = monitored.filter((p) => p.push && !p.signedIn);
  const [edit, set] = useState(null);
  async function save(e) {
    e.preventDefault();
    if (
      await act('staff', {
        person: edit.id,
        ...Object.fromEntries(new FormData(e.currentTarget)),
      })
    )
      set(null);
  }
  return (
    <>
      {b.requests.map((r) => (
        <section key={r.id} className="panel spread">
          <div>
            <h2>
              {name(r.person)} {r.code}
            </h2>
            <p>請當面核對本人及手機確認碼，兩者吻合才批准。</p>
          </div>
          <div className="line">
            <button
              disabled={busy}
              onClick={() => act('reject', { request: r.id })}
            >
              拒絕
            </button>
            <button
              disabled={busy}
              className="primary"
              onClick={() => act('approve', { request: r.id })}
            >
              已核對，批准
            </button>
          </div>
        </section>
      ))}
      <section className="panel">
        <div className="spread">
          <h2>
            PT 手機通知 · 已登入並訂閱{' '}
            {monitored.length - missing.length - offline.length} /{' '}
            {monitored.length}
          </h2>
          <button
            aria-pressed={shiftOnly}
            onClick={() => setShiftOnly(!shiftOnly)}
          >
            {shiftOnly ? '查看全部 PT' : '只看 ' + b.day + ' 有更人員'}
          </button>
        </div>
        {!b.vapid && <p className="notice">推送服務未設定</p>}
        <p>
          未訂閱（{missing.length}） ·{' '}
          {missing.map((p) => p.name).join('、') || '無'}
        </p>
        <p>
          已訂閱但未登入（{offline.length}） ·{' '}
          {offline.map((p) => p.name).join('、') || '無'}
        </p>
        <small>
          只反映系統訂閱及登入紀錄，鎖屏顯示和聲音請由員工在通知中心測試。
        </small>
      </section>
      <section className="panel">
        <div className="spread">
          <h2>員工名單 · {b.people.filter((p) => p.active).length} 人啟用中</h2>
          {admin && (
            <button className="primary" onClick={() => set({ role: 'PT' })}>
              ＋ 新增員工
            </button>
          )}
        </div>
        {b.people.map((p) => (
          <div key={p.id} className="row spread">
            <div>
              <b>
                {p.name} {roles[p.role]}
              </b>{' '}
              {p.skills}
              <p>
                {!p.active
                  ? '已停用'
                  : p.bound
                    ? p.signedIn === false
                      ? '已綁定，已登出'
                      : '已綁定'
                    : '未登入'}{' '}
                · 推送
                {p.push ? '已訂閱' : '未訂閱'}{' '}
                {p.passkey ? ' · 已設定通行密鑰' : ''}
              </p>
            </div>
            <div className="line">
              {admin && <button onClick={() => set(p)}>編輯</button>}
              {p.bound && (admin || p.role === 'PT') && (
                <button
                  onClick={() =>
                    confirm('解除 ' + p.name + ' 的裝置並登出？') &&
                    act('unbind', { person: p.id })
                  }
                >
                  解除綁定
                </button>
              )}
              {admin && me.id !== p.id && (
                <button
                  onClick={() =>
                    confirm('更改 ' + p.name + ' 的帳戶狀態？') &&
                    act('toggle', { person: p.id, active: !p.active })
                  }
                >
                  {p.active ? '停用' : '啟用'}
                </button>
              )}
            </div>
          </div>
        ))}
      </section>
      {edit && (
        <Modal
          title={edit.id ? '編輯員工' : '新增員工'}
          close={() => set(null)}
        >
          <form className="fields" onSubmit={save}>
            <label>
              員工名稱
              <input
                required
                maxLength="32"
                name="name"
                defaultValue={edit.name}
              />
            </label>
            <label>
              職位
              <select
                disabled={!!edit.id}
                name="role"
                value={edit.role}
                onChange={(e) => set({ ...edit, role: e.target.value })}
              >
                {Object.entries(roles)
                  .filter(([k]) => k !== 'ADMIN' || edit.id)
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
            </label>
            <label className="wide">
              技能
              <input
                name="skills"
                defaultValue={edit.skills}
                maxLength="150"
                placeholder="例如 執貨、包裝"
              />
            </label>
            {edit.role !== 'PT' && (
              <label className="wide">
                管理密碼（最少 12 個字元）
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required={!edit.id}
                  minLength="12"
                  maxLength="128"
                />
                {edit.id && (
                  <small>留空保留原有密碼。重設會登出並移除通行密鑰。</small>
                )}
              </label>
            )}
            <button className="primary wide" disabled={busy}>
              儲存員工
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

const shiftPresets = {
  A: { start: '10:00', end: '14:00' },
  B: { start: '14:00', end: '18:00' },
  AB: { start: '10:00', end: '19:00' },
  'B+': { start: '14:00', end: '19:00' },
  BC: { start: '14:00', end: '23:00' },
  C: { start: '19:00', end: '23:00' },
  ABC: companyHours,
};

function shiftCode(shift) {
  if (!shift) return '';
  return (
    Object.keys(shiftPresets).find((code) => {
      const { start, end } = shiftPresets[code];
      return shift.start === start && shift.end === end;
    }) ?? 'custom'
  );
}

export function Planner(props) {
  const { b, name, act, busy } = props;
  const [draft, set] = useState(null),
    [task, assign] = useState(null);
  const can = b.day >= b.today;
  function update(i, v) {
    const shifts = { ...draft.shifts };
    if (v) shifts[i] = v;
    else delete shifts[i];
    set({ ...draft, shifts });
  }
  return (
    <>
      <section className="panel">
        <div className="spread">
          <h2>當日出勤 · {Object.keys(b.shifts).length} 人</h2>
          {can && (
            <button
              className="primary"
              onClick={() => set({ revision: b.revision, shifts: b.shifts })}
            >
              編輯出勤及更次
            </button>
          )}
        </div>
        {Object.entries(b.shifts).map(([i, s]) => {
          const current =
            !b.planning &&
            b.day === b.today &&
            s.start <= tm(b.clock) &&
            s.end > tm(b.clock);
          const working = b.tasks.filter(
            (t) => !t.closed && t.crew[i]?.started && !t.crew[i].done,
          );
          return (
            <div className="spread row" key={i}>
              <span>
                <b>{name(i)}</b>{' '}
                <span className="badge">
                  {shiftCode(s) === 'custom' ? '自訂' : shiftCode(s) + '更'}
                </span>{' '}
                {s.start} – {s.end}{' '}
                {current
                  ? s.lunch
                    ? '午飯中'
                    : working.map((t) => t.title).join('、') || '可調配'
                  : ''}
              </span>
              {current && (
                <button
                  disabled={busy}
                  onClick={() => act('lunch', { person: i, lunch: !s.lunch })}
                >
                  {s.lunch ? '結束午飯' : '開始午飯'}
                </button>
              )}
            </div>
          );
        })}
      </section>
      <Timeline {...props} />
      <section className="panel">
        <h2>分配工作</h2>
        {b.tasks.map((t) => (
          <div className="spread row" key={t.id}>
            <div>
              <b>
                {t.start} – {t.end} {t.title}
              </b>
              <p>
                {Object.keys(t.crew).map(name).join('、') || '待分配'} ·{' '}
                {Object.keys(t.crew).length}/{t.need} 人
              </p>
            </div>
            {can && !t.closed && (
              <button onClick={() => assign({ ...t, revision: b.revision })}>
                分配人手
              </button>
            )}
          </div>
        ))}
      </section>
      {task && <Assignment {...props} task={task} close={() => assign(null)} />}
      {draft && (
        <Modal title={'出勤 · ' + b.day} close={() => set(null)}>
          <p>直接選更即可登記出勤。勾選姓名預設為 ABC 更，亦可手動調整時間。</p>
          {b.people
            .filter((p) => p.active || draft.shifts[p.id])
            .map((p) => {
              const i = p.id,
                s = draft.shifts[i];
              return (
                <div className="spread row" key={i}>
                  <label className="line">
                    <input
                      type="checkbox"
                      checked={!!s}
                      onChange={() => update(i, s ? null : { ...companyHours })}
                    />
                    {p.name} · {roles[p.role]}
                    {!p.active && '（已停用）'}
                  </label>
                  <div className="shift-picker">
                    <select
                      aria-label={p.name + '更次'}
                      value={shiftCode(s)}
                      onChange={(e) => {
                        const preset = shiftPresets[e.target.value];
                        update(i, preset ? { ...s, ...preset } : null);
                      }}
                    >
                      <option value="">未排更</option>
                      {Object.entries(shiftPresets).map(([code, times]) => (
                        <option key={code} value={code}>
                          {code}更 · {times.start} – {times.end}
                        </option>
                      ))}
                      {shiftCode(s) === 'custom' && (
                        <option value="custom" disabled>
                          自訂時間
                        </option>
                      )}
                    </select>
                    {s && (
                      <div className="shift-times">
                        {['start', 'end'].map((k) => (
                          <input
                            key={k}
                            aria-label={
                              p.name + (k === 'start' ? '上班' : '下班')
                            }
                            type="time"
                            value={s[k]}
                            onChange={(e) =>
                              update(i, { ...s, [k]: e.target.value })
                            }
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              if (await act('shifts', draft)) set(null);
            }}
          >
            {b.planning ? '儲存草稿更次' : '儲存出勤'}
          </button>
        </Modal>
      )}
    </>
  );
}

export function Templates({ b, admin, act, busy }) {
  const [edit, set] = useState(null);
  const days = ['一', '二', '三', '四', '五', '六', '日'];
  async function save(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    if (
      await act('template', {
        template: edit.id,
        name: data.get('name'),
        days: data.getAll('days').map(Number),
        revision: edit.revision,
      })
    )
      set(null);
  }
  return (
    <>
      <section className="panel">
        <h2>重用排程</h2>
        <p>保留工作次序及時間，清空人手、進度及檢測碼。套用會加入當日清單。</p>
        <div className="line">
          {b.day >= b.today && (
            <button
              disabled={busy}
              onClick={() => act('copy', { from: shiftDate(b.day, -1) })}
            >
              複製前一日任務
            </button>
          )}
          {admin && (
            <button
              className="primary"
              disabled={!b.tasks.length}
              onClick={() => set({ days: [], revision: b.revision })}
            >
              將這天儲存為範本
            </button>
          )}
        </div>
      </section>
      {b.templates.map((t) => (
        <section className="panel" key={t.id}>
          <h2>{t.name}</h2>
          <p>
            {t.days.length
              ? '每星期' +
                t.days.map((n) => days[n - 1]).join('、') +
                ' 自動加入'
              : '手動套用'}
          </p>
          {t.rows.map((x) => (
            <div className="row" key={x.id}>
              {x.start} – {x.end} {x.title} · {x.need} 人
            </div>
          ))}
          <div className="line">
            {b.day >= b.today && (
              <button
                disabled={busy || b.generated.includes(t.id)}
                onClick={() => act('apply', { template: t.id })}
              >
                {b.generated.includes(t.id) ? '已套用' : '套用至 ' + b.day}
              </button>
            )}
            {admin && (
              <>
                <button
                  disabled={!b.tasks.length}
                  onClick={() => set({ ...t, revision: b.revision })}
                >
                  用這天的排程更新
                </button>
                <button
                  className="red"
                  onClick={() =>
                    confirm('刪除範本？已生成任務會保留。') &&
                    act('dropTemplate', { template: t.id })
                  }
                >
                  刪除
                </button>
              </>
            )}
          </div>
        </section>
      ))}
      {edit && (
        <Modal
          title={
            (edit.id ? '覆寫' : '建立') + '範本 · ' + b.tasks.length + ' 項工作'
          }
          close={() => set(null)}
        >
          <form onSubmit={save}>
            <label>
              範本名稱
              <input
                required
                maxLength="40"
                name="name"
                defaultValue={edit.name}
              />
            </label>
            <p>自動套用日（不選則手動套用）</p>
            <div className="line">
              {days.map((s, i) => (
                <label key={s}>
                  <input
                    type="checkbox"
                    name="days"
                    value={i + 1}
                    defaultChecked={edit.days.includes(i + 1)}
                  />
                  {s}
                </label>
              ))}
            </div>
            <button className="primary" disabled={busy}>
              儲存 {b.day} 排程
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

export function Inbox({ me, b, pt, admin, act, busy, enable, register }) {
  return (
    <>
      <PushGuide inbox {...{ me, b, act, busy, enable }} />
      {!pt && (
        <button disabled={busy} onClick={register}>
          {me.passkey ? '更換' : '設定'}通行密鑰
        </button>
      )}
      {admin && (
        <section className="panel">
          <h2>全倉提醒時間（分鐘）</h2>
          <form
            className="line"
            onSubmit={(e) => {
              e.preventDefault();
              act(
                'settings',
                Object.fromEntries(
                  [...new FormData(e.currentTarget)].map(([k, v]) => [k, +v]),
                ),
              );
            }}
          >
            {Object.entries({
              before: '開始前提醒',
              late: '未開始多久通知 FT',
              ending: '預計完成前提醒',
            }).map(([k, v]) => (
              <label key={k}>
                {v}
                <input
                  required
                  type="number"
                  min="1"
                  max="180"
                  name={k}
                  defaultValue={b.settings[k]}
                />
              </label>
            ))}
            <button disabled={busy}>儲存設定</button>
          </form>
        </section>
      )}
      <section className="panel">
        <div className="spread">
          <h2>最近通知</h2>
          <button onClick={() => act('read')}>全部已讀</button>
        </div>
        {!b.notes.length && <p>暫無通知</p>}
        {b.notes.map((n) => (
          <div className="row" key={n.id}>
            <small>
              {!n.seen && '● '}
              {n.time.slice(0, 10)} {tm(n.time)}
            </small>
            <div>{n.body}</div>
          </div>
        ))}
      </section>
    </>
  );
}
