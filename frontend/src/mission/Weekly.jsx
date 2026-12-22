import { useState } from 'react';
import { shiftDate, tm } from './client';
import { Tasks, Schedule } from './Tasks';
import { Planner } from './Management';

const labels = ['一', '二', '三', '四', '五', '六', '日'];
const sections = ['任務', '次序', '人手及更次', '套用範本'];

export function Weekly(props) {
  const { b, admin, setDate, busy, act } = props;
  const [section, select] = useState(sections[0]);
  const [preview, showLive] = useState(false);
  const [message, notify] = useState('');
  if (!b.week) return <p>載入每週安排中…</p>;
  const week = b.week,
    first = week[0].day,
    last = week[6].day;
  const past = b.day < b.today;
  const editing = admin && !past && !preview;
  const selected = week.find((d) => d.day === b.day);
  const plan = editing && b.draft ? { ...b, ...b.draft } : b;
  const drafts = week.filter((d) => d.draft && d.day >= b.today);
  const versions = Object.fromEntries(week.map((d) => [d.day, d.revision]));
  const jump = (day) => {
    notify('');
    showLive(false);
    setDate(day);
  };
  async function execute(action, prompt, success) {
    if (!confirm(prompt)) return;
    notify('');
    if (await act(action, { versions, revision: selected.revision })) {
      notify(success);
      showLive(false);
    }
  }
  const editProps = {
    ...props,
    b: { ...plan, planning: editing },
    setTab: () => select('套用範本'),
    act: async (action, args = {}) => {
      notify('');
      const ok = await act(action, {
        revision: plan.revision,
        ...args,
        draft: true,
      });
      if (ok) notify(b.day + ' 草稿已儲存');
      return ok;
    },
  };
  return (
    <>
      <section className="panel">
        <div className="spread">
          <h2>
            {first} 至 {last}
          </h2>
          <div className="line">
            <button onClick={() => jump(shiftDate(b.day, -7))}>上週</button>
            <button onClick={() => jump(b.today)}>本週</button>
            <button onClick={() => jump(shiftDate(b.day, 7))}>下週</button>
          </div>
        </div>
        <div className="week-grid">
          {week.map((d, i) => {
            const status = !d.total
              ? '未安排'
              : d.staffed === d.total
                ? '已安排'
                : d.staffed
                  ? '待分配'
                  : '已排程';
            return (
              <button
                key={d.day}
                aria-pressed={d.day === b.day}
                onClick={() => jump(d.day)}
              >
                <span>
                  週{labels[i]} · {d.day.slice(5).replace('-', '/')}
                </span>
                <b>{d.total} 項</b>
                <span>{d.staffed} 項齊人</span>
                <span>{d.shifts} 人上班</span>
                <strong className={d.stale ? 'red' : 'green'}>
                  {d.stale
                    ? '有衝突'
                    : d.draft
                      ? '草稿'
                      : d.total || d.shifts
                        ? '已發佈'
                        : '未發佈'}
                </strong>
                <span>{status}</span>
              </button>
            );
          })}
        </div>
        {admin && last >= b.today && (
          <div className="line">
            <button
              disabled={busy}
              onClick={() =>
                execute(
                  'copyWeek',
                  '將上一週已發佈任務按星期加入本週未過期日期的草稿？保留現有安排，不複製出勤、人手、進度及檢測碼。',
                  '上週任務已加入草稿，請核對各日安排。',
                )
              }
            >
              複製上週任務
            </button>
            <button
              className="primary"
              disabled={busy || !drafts.length || drafts.some((d) => d.stale)}
              onClick={() =>
                execute(
                  'publishWeek',
                  '發佈以下日期的草稿？未排足人手仍可發佈。\n' +
                    drafts
                      .map(
                        (d) =>
                          d.day + ' · ' + d.total + ' 項 · ' + d.shifts + ' 人',
                      )
                      .join('\n'),
                  '本週草稿已發佈',
                )
              }
            >
              發佈全週草稿（{drafts.length} 日）
            </button>
          </div>
        )}
      </section>
      <section className="panel">
        <div className="spread">
          <h2>
            {b.day} · {editing ? '編輯草稿' : '正式安排'}
          </h2>
          {admin && !past && (
            <button onClick={() => showLive(!preview)}>
              {preview ? '返回草稿' : '查看正式安排'}
            </button>
          )}
        </div>
        {editing && (
          <p>
            儲存後只有主管可見。發佈後 FT 可調配人手，PT
            到當日上班才收到工作提醒。
          </p>
        )}
        {b.draft && (
          <div className="line">
            <span>
              正式 {selected.liveCount} 項 · 草稿 {selected.total} 項
            </span>
            {!past && (
              <button
                disabled={busy || selected.stale}
                className="primary"
                onClick={() =>
                  execute(
                    'publish',
                    '確認發佈 ' +
                      b.day +
                      ' 的 ' +
                      selected.total +
                      ' 項工作及 ' +
                      selected.shifts +
                      ' 人更次？',
                    b.day + ' 已發佈',
                  )
                }
              >
                發佈當日
              </button>
            )}
            <button
              disabled={busy}
              onClick={() =>
                execute(
                  'discard',
                  '放棄 ' + b.day + ' 的草稿？正式安排不受影響。',
                  '已放棄草稿',
                )
              }
            >
              放棄草稿
            </button>
          </div>
        )}
        {selected.stale && (
          <p className="notice">
            正式安排或工作進度已更新。請先查看正式安排，核對後放棄舊草稿再重新編排。
          </p>
        )}
        {message && (
          <p role="status" className="green">
            {message}
          </p>
        )}
        {editing && (
          <div className="line">
            {sections.map((s) => (
              <button
                key={s}
                className={section === s ? 'selected' : ''}
                onClick={() => select(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {!editing && (
          <>
            {b.publishedAt && (
              <p>
                最近發佈 · {b.publishedAt.slice(0, 10)} {tm(b.publishedAt)}
              </p>
            )}
            {b.tasks.map((t, i) => (
              <div key={t.id} className="row">
                <b>
                  {i + 1}. {t.title} · {t.start} – {t.end}
                </b>{' '}
                限期 {t.deadline} · 負責 {props.name(t.lead)}
                <p>
                  {Object.keys(t.crew).map(props.name).join('、') || '待分配'} ·{' '}
                  {Object.keys(t.crew).length}/{t.need} 人
                </p>
              </div>
            ))}
            {Object.entries(b.shifts).map(([i, s]) => (
              <div className="row" key={i}>
                {props.name(i)} · {s.start} – {s.end}
              </div>
            ))}
            {!past && (
              <button onClick={() => props.setTab('人手調配')}>
                前往正式人手調配
              </button>
            )}
          </>
        )}
      </section>
      {editing && (
        <div key={b.day + section}>
          {section === '任務' && <Tasks {...editProps} />}
          {section === '次序' && <Schedule {...editProps} />}
          {section === '人手及更次' && <Planner {...editProps} />}
          {section === '套用範本' && (
            <section className="panel">
              <button
                disabled={busy}
                onClick={() =>
                  editProps.act('copy', { from: shiftDate(b.day, -1) })
                }
              >
                複製前一日正式任務
              </button>
              {b.templates.map((t) => (
                <div key={t.id} className="spread row">
                  <span>
                    {t.name} · {t.rows.length} 項
                  </span>
                  <button
                    disabled={busy || plan.generated.includes(t.id)}
                    onClick={() => editProps.act('apply', { template: t.id })}
                  >
                    {plan.generated.includes(t.id) ? '已套用' : '加入草稿'}
                  </button>
                </div>
              ))}
            </section>
          )}
        </div>
      )}
    </>
  );
}
