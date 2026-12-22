import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { tm, groupStatus, pct, mins, shiftDate, companyHours } from './client';

export function Modal({ title, close, children }) {
  return (
    <section
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        role="dialog"
        aria-label={title}
        aria-modal="true"
        className="modal"
      >
        <header className="spread">
          <h2>{title}</h2>
          <button onClick={close}>關閉 ×</button>
        </header>
        {children}
      </section>
    </section>
  );
}
function Editor({ b, act, task: t, close, busy }) {
  async function save(e) {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.currentTarget));
    if (
      await act('save', {
        ...d,
        deadline: d.deadline || d.end,
        task: t.id,
        need: +d.need,
        reminder: +d.reminder,
        inspection: d.code ? d.zone + '_' + d.code : '',
        revision: t.revision,
      })
    )
      close();
  }
  const [zone, code] = t.inspection?.split('_') || [];
  return (
    <Modal title={t.id ? '修改工作' : '新增任務 · ' + b.day} close={close}>
      <form className="fields" onSubmit={save}>
        <label className="wide">
          任務名稱
          <input
            required
            name="title"
            maxLength="64"
            defaultValue={t.title}
            placeholder="例如 第一批執貨"
          />
        </label>
        <label>
          開始
          <input
            required
            type="time"
            name="start"
            defaultValue={t.start || '15:00'}
          />
        </label>
        <label>
          預計完成
          <input
            required
            type="time"
            name="end"
            defaultValue={t.end || '16:00'}
          />
        </label>
        <details className="wide task-options" open={Boolean(t.id)}>
          <summary>更多設定</summary>
          {!t.id && <small>預設 1 人 · 全體管理人員負責 · 跟系統提醒</small>}
          <div className="fields">
            <label>
              最遲完成（留空跟預計完成）
              <input
                type="time"
                name="deadline"
                defaultValue={t.deadline || ''}
              />
            </label>
            <label>
              需要人數
              <input
                name="need"
                type="number"
                min="1"
                max="100"
                required
                defaultValue={t.need || 1}
              />
            </label>
            <label>
              地點
              <input name="place" defaultValue={t.place} maxLength="60" />
            </label>
            <label>
              負責人
              <select name="lead" defaultValue={t.lead}>
                <option value="">全體管理人員</option>
                {b.people
                  .filter((p) => p.active && p.role !== 'PT')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              所需技能
              <input name="skill" defaultValue={t.skill} placeholder="例如 包裝" />
            </label>
            <label>
              提前提醒（分鐘）
              <input
                type="number"
                name="reminder"
                min="-1"
                max="180"
                defaultValue={t.reminder ?? -1}
              />
              <small>−1 跟系統設定，0 關閉</small>
            </label>
            <label className="wide">
              前置任務
              <select name="after" defaultValue={t.after}>
                <option value="">無</option>
                {b.tasks
                  .filter((x) => x.id !== t.id)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.title}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <span>
                <input name="early" type="checkbox" defaultChecked={t.early} />{' '}
                前置完成即提醒
              </span>
            </label>
            <label>
              <span>
                <input type="checkbox" name="urgent" defaultChecked={t.urgent} />{' '}
                緊急任務
              </span>
            </label>
            <label>
              關聯 3PL 區域
              <select name="zone" defaultValue={zone}>
                {['yummy', 'anymall', 'homey', 'hellobear'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              檢測碼（選填）
              <input
                name="code"
                inputMode="numeric"
                pattern="[0-9]{5}"
                defaultValue={code}
                placeholder="5 位數"
              />
            </label>
            <label className="wide">
              工作說明
              <textarea name="note" maxLength="600" defaultValue={t.note} />
            </label>
          </div>
        </details>
        <button className="primary wide" disabled={busy}>
          {b.planning ? '儲存草稿' : '儲存任務'}
        </button>
      </form>
    </Modal>
  );
}

function pushState(b, p, crew) {
  if (crew?.delivery === 'accepted') return '推送服務已接收';
  if (!b.vapid) return '未配置推送';
  if (!p.bound) return p.role === 'PT' ? '手機未綁定' : '未登入';
  if (p.signedIn === false) return '已登出，推送暫停';
  if (!p.push) return '未開手機通知';
  if (crew?.delivery === 'failed') return '推送失敗';
  if (crew?.delivery === 'retry') return '等待重試';
  const shift = b.shifts[p.id];
  if (p.role === 'PT' && (b.day > b.today || shift?.start > tm(b.clock)))
    return '上班後推送';
  if (p.role === 'PT' && (!shift || shift.end <= tm(b.clock)))
    return '非當值時段';
  return crew?.delivery ? '等候推送' : '已訂閱';
}

export function Assignment({ task: t, close, b, people, act, busy }) {
  const [ids, set] = useState(Object.keys(t.crew));
  const match = (i) => t.skill && people[i].skills.includes(t.skill);
  const list = Array.from(
    new Set([...Object.keys(b.shifts), ...Object.keys(t.crew)]),
  ).sort((a, d) => Number(!!match(d)) - Number(!!match(a)));
  return (
    <Modal title={'分配人手 · ' + t.title} close={close}>
      <p>
        {t.start} – {t.end} 已選 {ids.length} / {t.need} 人
      </p>
      <p>
        {b.planning
          ? '草稿不會通知員工。發佈後才生效。'
          : '只通知新加入嘅同事。未開推送仍會收到站內訊息，已分配可在任務內重發。'}
      </p>
      {!list.length && <p>請先到「人手調配」登記出勤。</p>}
      {list.map((i) => {
        const s = b.shifts[i],
          selected = ids.includes(i);
        const clash = b.tasks.find(
          (x) =>
            x.id !== t.id &&
            !x.closed &&
            x.crew[i] &&
            !x.crew[i].done &&
            t.start < x.end &&
            t.end > x.start,
        );
        const blocked =
          !s || !people[i].active
            ? '未出勤'
            : s.start > t.start || s.end < t.end
              ? '超出更次'
              : clash
                ? '撞期 · ' + clash.title
                : '';
        return (
          <label className="row line" key={i}>
            <input
              type="checkbox"
              checked={selected}
              disabled={!!t.crew[i]?.done || (!selected && !!blocked)}
              onChange={() =>
                set(selected ? ids.filter((x) => x !== i) : [...ids, i])
              }
            />
            {people[i].name} {match(i) ? ' · 技能吻合' : ''}{' '}
            <small>
              {s?.start}–{s?.end} {s?.lunch ? '午飯中' : ''} {blocked} ·{' '}
              {b.planning ? '草稿' : pushState(b, people[i])}
            </small>
          </label>
        );
      })}
      <button
        disabled={busy}
        className="primary"
        onClick={async () => {
          if (await act('assign', { ids, task: t.id, revision: t.revision }))
            close();
        }}
      >
        {b.planning ? '儲存草稿分配' : '確認分配並通知'}
      </button>
    </Modal>
  );
}

function Countdown({ b, t }) {
  const [sample, set] = useState(null);
  useEffect(() => {
    const time = Date.now();
    const timer = setInterval(
      () => set({ clock: b.clock, delta: Date.now() - time }),
      1000,
    );
    return () => clearInterval(timer);
  }, [b.clock]);
  const time =
    Date.parse(b.clock) + (sample?.clock === b.clock ? sample.delta : 0);
  const target = (k) => Date.parse(b.day + 'T' + t[k] + ':00+08:00');
  const before = time < target('start'),
    over = time >= target('end');
  const sec = Math.floor(
    Math.abs(target(before ? 'start' : 'end') - time) / 1000,
  );
  return (
    <strong className={over ? 'red' : 'green'}>
      {before ? '距開始 ' : over ? '已延誤 ' : '剩餘 '}
      {[Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
        .map((v) => String(v).padStart(2, '0'))
        .join(':')}
    </strong>
  );
}
function Inspection({ t, progress, b }) {
  const [zone, code] = t.inspection.split('_'),
    p = progress[t.inspection];
  const elapsed = b.day === b.today ? mins(tm(b.clock)) - mins(t.start) : 0;
  const eta =
    p?.scanned && elapsed > 0 && p.target > p.scanned
      ? Math.ceil((elapsed * (p.target - p.scanned)) / p.scanned)
      : 0;
  return (
    <div className="row">
      <Link to={'/inspection/' + zone + '?task=' + code} target="_blank">
        開啟 {zone} 檢測 #{code} ↗
      </Link>
      {p ? (
        <p>
          {p.scanned}/{p.target} 件 · {p.completed}/{p.sku} SKU · {p.boxes} 箱 ·{' '}
          {pct(p.scanned, p.target)}%{' '}
          {eta > 0 ? ' · 按排程估計尚需 ' + eta + ' 分鐘' : ''}
        </p>
      ) : (
        !t.closed && <small> 暫無同步進度，請核對任務碼</small>
      )}
    </div>
  );
}
export function Tasks(props) {
  const { b, me, pt, admin, name, busy, act, progress, setTab } = props;
  const [edit, setEdit] = useState(null),
    [assign, setAssign] = useState(null),
    [filter, select] = useState('');
  const list = b.tasks,
    old = b.day < b.today,
    today = !b.planning && b.day === b.today;
  const status = (t) => {
    if (!pt) return groupStatus(t, b);
    if (t.crew[me.id].done) return '已完成';
    const state = groupStatus(t, b);
    return state === '待分配' ? '未開始' : state;
  };
  const count = (s) => list.filter((t) => status(t) === s).length;
  const sorted = pt
    ? [...list].sort(
        (a, c) =>
          Number(status(a) === '已完成') - Number(status(c) === '已完成'),
      )
    : list;
  const visible = sorted.filter((t) => !filter || status(t) === filter);
  const unused = Object.keys(b.shifts).filter(
    (i) =>
      b.shifts[i] &&
      !b.shifts[i].lunch &&
      b.shifts[i].start <= tm(b.clock) &&
      b.shifts[i].end > tm(b.clock) &&
      !list.some((t) => !t.closed && t.crew[i]?.started && !t.crew[i].done),
  );
  return (
    <>
      <div className="stats">
        {['', '待分配', '未開始', '進行中', '已完成', '已逾時']
          .filter((s) => !pt || s !== '待分配')
          .map((s) => (
            <button
              key={s}
              className={s === filter ? 'chosen' : ''}
              onClick={() => select(s)}
            >
              {s || '全部'}
              <b className={s === '已逾時' ? 'red' : ''}>
                {s ? count(s) : list.length}
              </b>
            </button>
          ))}
      </div>
      {!pt && (
        <div className="spread tools">
          <p>
            已排更 {Object.keys(b.shifts).length} 人{' '}
            {today && ' · 當值未開始工作 ' + unused.length + ' 人'}
          </p>
          {!old && (
            <div className="line">
              <button onClick={() => setTab('任務範本')}>套用範本</button>
              <button
                className="primary"
                onClick={() => setEdit({ revision: b.revision })}
              >
                ＋ 新增任務
              </button>
            </div>
          )}
        </div>
      )}
      {!visible.length && (
        <div className="panel empty">
          <h2>{filter ? '這個狀態暫無任務' : '暫未安排工作'}</h2>
          <p>
            {pt
              ? '有新安排時會在這裏顯示。'
              : '可以新增工作、套用範本，或由昨日複製。'}
          </p>
        </div>
      )}
      {visible.map((t) => {
        const crew = Object.keys(t.crew),
          short = t.need - crew.length;
        const editable = !pt && !t.closed && !old;
        const call = (a, d) => act(a, { task: t.id, ...d });
        const late = nowLate(b, t);
        return (
          <section
            key={t.id}
            className={'panel task ' + (late ? 'over' : t.closed ? 'done' : '')}
          >
            <div className="spread">
              <div className="line">
                <b className="num">
                  {String(list.indexOf(t) + 1).padStart(2, '0')}
                </b>
                <h2>{t.title}</h2>
                {t.urgent && <b className="red">緊急</b>}
                <span className="badge">{status(t)}</span>
              </div>
              {today && !t.closed && (!pt || !t.crew[me.id].done) && (
                <Countdown {...{ b, t }} />
              )}
            </div>
            <div className="line">
              <b>
                {t.start} – {t.end}
              </b>
              <span>限期 {t.deadline}</span>
              {t.place && <span>⌖ {t.place}</span>}
              <span>負責 · {pt ? t.leader || '管理人員' : name(t.lead)}</span>
              {t.skill && <small>{t.skill}</small>}
            </div>
            {t.after && (
              <small>
                前置工作 ·{' '}
                {list.find((x) => x.id === t.after)?.title || '待負責人確認'}
              </small>
            )}
            {t.note && <p className="note">{t.note}</p>}
            {t.inspection && !b.planning && (
              <Inspection {...{ t, progress, b }} />
            )}
            {pt ? (
              <p>同組 · {t.team.join('、')}</p>
            ) : (
              <b className={short > 0 && !t.closed ? 'red' : ''}>
                {crew.length} / {t.need} 人{' '}
                {short > 0 && !t.closed ? ' · 尚欠 ' + short + ' 人' : ''}
              </b>
            )}
            {crew.map((i) => {
              const c = t.crew[i];
              return (
                <div key={i} className="spread row">
                  <span>
                    {name(i)}{' '}
                    <small>
                      {c.done
                        ? '完成 ' + tm(c.done)
                        : c.started
                          ? '開始 ' + tm(c.started)
                          : c.ack
                            ? '已確認'
                            : '待確認'}
                      {!pt &&
                        !b.planning &&
                        !c.ack &&
                        !t.closed &&
                        !old &&
                        ' · ' +
                          (tm(b.clock) >= t.deadline && today
                            ? '已過限期'
                            : pushState(b, props.people[i], c))}
                    </small>
                  </span>
                  {today && !t.closed && !c.done && (
                    <div className="line">
                      {!pt && !c.ack && tm(b.clock) < t.deadline && (
                        <button
                          disabled={
                            busy ||
                            c.reminded?.slice(0, 16) === b.clock.slice(0, 16)
                          }
                          onClick={() => call('resend', { person: i })}
                        >
                          {c.reminded?.slice(0, 16) === b.clock.slice(0, 16)
                            ? '已重發'
                            : '重發通知'}
                        </button>
                      )}
                      {!c.ack && (
                        <button
                          disabled={busy}
                          onClick={() => call('work', { person: i, op: 'ack' })}
                        >
                          {i === me.id ? '確認收到' : '代確認'}
                        </button>
                      )}
                      <button
                        disabled={busy}
                        className={pt ? 'primary' : ''}
                        onClick={() =>
                          call('work', {
                            person: i,
                            op: c.started ? 'done' : 'started',
                          })
                        }
                      >
                        {i !== me.id ? '代' : ''}
                        {c.started ? '完成工作' : '開始工作'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {t.closed ? (
              <p>
                已結案 · {tm(t.closed)} {t.reason}
              </p>
            ) : (
              <div className="line">
                {today && (
                  <button
                    onClick={() => {
                      const message = prompt(
                        '請說明問題或需要的支援',
                        '需要人手支援',
                      );
                      if (message) call('help', { message });
                    }}
                  >
                    需要支援 / 回報
                  </button>
                )}
                {editable && (
                  <>
                    <button
                      className="primary"
                      onClick={() => setAssign({ ...t, revision: b.revision })}
                    >
                      分配人手
                    </button>
                    {(admin || me.id === t.owner) && (
                      <button
                        onClick={() => setEdit({ ...t, revision: b.revision })}
                      >
                        修改
                      </button>
                    )}
                    {today && (
                      <button
                        onClick={() => {
                          const reason = prompt(
                            '確認整組結案？逾時、未齊人或代結案請填原因。',
                            '',
                          );
                          if (reason !== null) call('close', { reason });
                        }}
                      >
                        確認結案
                      </button>
                    )}
                    {admin && (
                      <button
                        className="flat red"
                        onClick={() =>
                          confirm('刪除「' + t.title + '」？') && call('remove')
                        }
                      >
                        刪除
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        );
      })}
      {edit && <Editor {...props} task={edit} close={() => setEdit(null)} />}
      {assign && (
        <Assignment {...props} task={assign} close={() => setAssign(null)} />
      )}
    </>
  );
}
function nowLate(b, t) {
  return (
    !t.closed &&
    (b.day < b.today || (b.day === b.today && tm(b.clock) >= t.end))
  );
}
export function Schedule(props) {
  const { b, admin, act } = props;
  const ids = b.tasks.map((t) => t.id);
  const editable = admin && b.day >= b.today;
  function move(id, target) {
    if (!editable || !ids.includes(id) || target < 0 || target >= ids.length)
      return;
    const next = ids.filter((k) => k !== id);
    next.splice(target, 0, id);
    act('order', { ids: next });
  }
  return (
    <>
      <div className="panel">
        <h2>工作次序</h2>
        <p>
          {editable
            ? '拖動工作或按箭嘴排序。更改次序會保留原定時間。'
            : '按主管指定次序顯示。'}
        </p>
        {b.tasks.map((t, i) => (
          <div
            key={t.id}
            draggable={editable}
            onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => move(e.dataTransfer.getData('text/plain'), i)}
            className="spread row"
          >
            <span>
              {i + 1} {t.title} {t.start} – {t.end}
            </span>
            {editable && (
              <div className="line">
                <button disabled={!i} onClick={() => move(t.id, i - 1)}>
                  ↑
                </button>
                <button
                  disabled={i === ids.length - 1}
                  onClick={() => move(t.id, i + 1)}
                >
                  ↓
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      <Timeline {...props} />
    </>
  );
}
export function Timeline({ b, name }) {
  const shifts = Object.keys(b.shifts);
  const hour = 60;
  const first = Math.min(
    mins(companyHours.start) / hour,
    ...shifts.map((i) => Math.floor(mins(b.shifts[i].start) / hour)),
  );
  const last = Math.max(
    mins(companyHours.end) / hour,
    ...shifts.map((i) => Math.ceil(mins(b.shifts[i].end) / hour)),
  );
  const range = (last - first) * hour;
  const pos = (t) => ({
    left: (100 * (mins(t.start) - first * hour)) / range + '%',
    width: (100 * (mins(t.end) - mins(t.start))) / range + '%',
  });
  return (
    <section className="panel">
      <h2>人手時間表</h2>
      <small>
        公司上班時間 {companyHours.start} – {companyHours.end}
      </small>
      <div className="scroll">
        <div className="timegrid">
          <div className="scale">
            {Array.from({ length: last - first }, (_, i) => (
              <small key={i}>{first + i}:00</small>
            ))}
          </div>
          {shifts.map((i) => (
            <div className="lane" key={i}>
              <b>{name(i)}</b>
              <div>
                <i style={pos(b.shifts[i])} />
                {b.tasks
                  .filter((t) => t.crew[i])
                  .map((t) => (
                    <span
                      style={pos(t)}
                      title={t.start + '–' + t.end + ' ' + t.title}
                      key={t.id}
                    >
                      {t.title}
                    </span>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
export function Report({ b, pt, me, name, act }) {
  const total = b.tasks.length;
  const done = (t) => (pt ? t.crew[me.id].done : t.closed);
  const completed = b.tasks.filter(done);
  const ontime = completed.filter((t) => tm(done(t)) <= t.deadline);
  const hours = (t) =>
    Object.values(t.crew).reduce(
      (a, c) =>
        a +
        (c.started && (c.done || t.closed)
          ? (Date.parse(c.done || t.closed) - Date.parse(c.started)) / 3600000
          : 0),
      0,
    );
  return (
    <>
      <section className="panel">
        <h2>
          完成 {completed.length} / {total} · 準時率 {pct(ontime.length, total)}
          %
        </h2>
        <p>
          以最遲完成時間計 · 已記錄{' '}
          {b.tasks.reduce((s, t) => s + hours(t), 0).toFixed(2)}{' '}
          人時（未扣午飯）
        </p>
        {b.tasks.map((t) => (
          <div className="row" key={t.id}>
            <b>
              {t.title} {done(t) ? tm(done(t)) : '未完成'}
            </b>
            <p>
              限期 {t.deadline} · {hours(t).toFixed(2)} 人時 {t.reason}
            </p>
            {Object.entries(t.crew).map(([i, c]) => (
              <small key={i}>
                {name(i)} {tm(c.started)} → {tm(c.done)}{' '}
              </small>
            ))}
          </div>
        ))}
        {!pt && (
          <>
            <h3>人手不足時段</h3>
            {b.tasks
              .filter((t) => Object.keys(t.crew).length < t.need)
              .map((t) => (
                <p key={t.id}>
                  {t.start} – {t.end} · {t.title} 欠{' '}
                  {t.need - Object.keys(t.crew).length} 人
                </p>
              ))}
            {total > completed.length && (
              <button
                onClick={() => {
                  const day = b.day < b.today ? b.today : shiftDate(b.day, 1);
                  if (confirm('複製未完成工作至 ' + day + '？'))
                    act('copy', {
                      from: b.day,
                      day,
                      openOnly: true,
                      revision: null,
                    });
                }}
              >
                複製未完成任務至{b.day < b.today ? '今天' : '翌日'}
              </button>
            )}
          </>
        )}
      </section>
      {!pt && (
        <section className="panel">
          <h2>操作紀錄</h2>
          {b.events.map((x, i) => (
            <div className="row" key={i}>
              <small>
                {x.time.slice(0, 19).replace('T', ' ')} · {x.actor}
              </small>{' '}
              {x.body}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
export function Screen({ b, name, exit }) {
  return (
    <div className="screen">
      <div className="spread">
        <h1>
          今日工作安排 {b.day} {tm(b.clock)}
        </h1>
        <button onClick={exit}>返回</button>
      </div>
      {b.tasks.map((t) => (
        <section className="panel spread" key={t.id}>
          <div>
            <h2>
              {t.start}–{t.end} {t.title} {t.place}
            </h2>
            <p>
              {Object.keys(t.crew).map(name).join('、') || '尚未分配'} ·{' '}
              {groupStatus(t, b)}
            </p>
          </div>
          {!t.closed && <Countdown {...{ b, t }} />}
        </section>
      ))}
    </div>
  );
}
