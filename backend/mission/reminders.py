"""Run via cloud cron even when every browser is closed."""

import asyncio
import json
import os
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from .store import database, now, uid
from starlette.concurrency import run_in_threadpool
from .auth import managers, on_shift, require, clean
from .work import generate, assignment_note


def minutes(hm):
    return int(hm[:2]) * 60 + int(hm[3:])


def queue_test(p, background):
    ts = now().timestamp()
    require(p.get("subscription"), "請先開啟通知", 409)
    require(ts >= p.get("testAfter", 0), "測試已安排，請稍後再試", 429)
    p["testAfter"] = ts + 30
    p["pushTest"] = dict(id=uid(), due=ts + 15)
    background.add_task(delayed_test, p["pushTest"]["id"])


async def delayed_test(key):
    await asyncio.sleep(15)
    await run_in_threadpool(dispatch, test_id=key)


def eligible(t, i, day, clock):
    c = t["crew"].get(i)
    shift = day["shifts"].get(i)
    return (
        c
        and not c.get("ack")
        and not c.get("started")
        and not c.get("done")
        and not t.get("closed")
        and clock < min(t["end"], t["deadline"])
        and on_shift(shift, clock)
        and not shift.get("lunch")
        and not any(x["id"] == t["after"] and not x.get("closed") for x in day["tasks"])
    )


def schedule(db, ts):
    people = db.get("people")
    cfg = db.get("settings")
    daykey = ts.date().isoformat()
    day = db.day(daykey)
    generate(db, daykey, day, people)
    clock = ts.strftime("%H:%M")
    current = minutes(clock)
    ft = managers(people)
    admins = [i for i in ft if people[i]["role"] == "ADMIN"]
    delivered = db.get("pushAccepted", {})
    original_count = len(delivered)
    activated = False
    for t in day["tasks"]:
        if t.get("closed"):
            continue
        start, end, limit = map(minutes, [t["start"], t["end"], t["deadline"]])
        lead = [t["lead"]] if t["lead"] in ft else ft
        before = t["reminder"] if t["reminder"] >= 0 else cfg["before"]

        def remind(ids, kind, msg, at):
            for i in set(ids):
                key = f"{daykey}:{t['id']}:{kind}:{at}"
                db.notify(i, t["title"] + " · " + msg, key, t["id"], kind)

        if current >= limit:
            remind(lead + admins, "deadline", "已到最遲完成時間，請立即跟進", limit)
        elif current >= end:
            remind(lead, "delay", "已到預計完成時間，請跟進", end)
        if start - before <= current < end and len(t["crew"]) < t["need"]:
            remind(lead, "short", f"尚欠 {t['need']-len(t['crew'])} 人", start)
        blocked = any(
            x["id"] == t["after"] and not x.get("closed") for x in day["tasks"]
        )
        if blocked and start <= current < end:
            remind(lead, "blocked", "前置工作尚未完成，請跟進", start)
        for i, c in t["crew"].items():
            if c.get("done") or not people[i]["active"]:
                continue
            if (
                c.get("notice", "") is None
                and not c.get("ack")
                and current < limit
                and on_shift(day["shifts"].get(i), clock)
            ):
                c["notice"] = assignment_note(db, i, t, daykey)
                activated = True
            if blocked or day["shifts"].get(i, {}).get("lunch"):
                continue
            if (
                current >= start + cfg["late"]
                and not c.get("started")
                and current < end
            ):
                remind(lead, "missing" + i, people[i]["name"] + " 尚未開始", start)
            if not on_shift(day["shifts"].get(i), clock):
                continue
            accepted = delivered.get(c.get("notice"))
            if (
                accepted
                and ts.timestamp() >= accepted + 300
                and eligible(t, i, day, clock)
                and current
                not in (start, start - before, max(start + 1, end - cfg["ending"]))
            ):
                db.notify(
                    i,
                    t["title"] + " · 尚未確認，請查看工作安排",
                    "ack:" + c["notice"],
                    t["id"],
                    "unconfirmed",
                )
                delivered.pop(c["notice"])
            if not c.get("started"):
                if start - before <= current < start:
                    remind([i], "before", t["start"] + " 開始，請準備", start)
                elif start <= current < end:
                    remind([i], "start", "請開始工作 · " + t["place"], start)
            if max(start + 1, end - cfg["ending"]) <= current < end:
                remind([i], "ending", t["end"] + " 預計完成，請確認進度", end)
    if len(delivered) != original_count:
        db.put("pushAccepted", delivered)
    if activated:
        db.save(daykey, day)
    db.put("lastTick", ts.isoformat(timespec="seconds"))


def vapid():
    return (
        os.getenv("MISSION_VAPID_PUBLIC", "")
        if os.getenv("MISSION_VAPID_PRIVATE") and os.getenv("MISSION_VAPID_SUBJECT")
        else ""
    )


def subscription(d):
    endpoint = clean(d["endpoint"], 2048, True)
    require(
        re.fullmatch(
            r"https://(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)/[A-Za-z0-9%_:.?&=+/-]+",
            endpoint,
        ),
        "不支援此推送服務",
        422,
    )
    return dict(
        endpoint=endpoint,
        keys={k: clean(d["keys"][k], 200, True) for k in ("auth", "p256dh")},
    )


def send(job):
    from pywebpush import webpush, WebPushException
    from requests import Session

    class Direct(Session):
        def request(self, *args, **kw):
            kw["allow_redirects"] = False
            return super().request(*args, **kw)

    key, i, sub, body, tries = job
    status = 0
    try:
        with Direct() as session:
            r = webpush(
                subscription_info=sub,
                data=json.dumps(dict(id=key, body=body), ensure_ascii=False),
                vapid_private_key=os.environ["MISSION_VAPID_PRIVATE"],
                vapid_claims={"sub": os.environ["MISSION_VAPID_SUBJECT"]},
                headers={"Urgency": "high"},
                ttl=300,
                timeout=6,
                requests_session=session,
            )
            status = r.status_code
    except WebPushException as exc:
        status = getattr(exc.response, "status_code", 0)
    except Exception:
        status = 0
    return job, status


def tick():
    with database() as db:
        schedule(db, now())
    return dispatch()


def dispatch(task_id=None, assignments_only=False, test_id=None):
    ts = now()
    jobs = []
    with database() as db:
        if not vapid():
            return {"push": False}
        people = db.get("people")
        day = db.day(ts.date().isoformat())
        shifts = day["shifts"]
        clock = ts.strftime("%H:%M")
        if not task_id and not assignments_only:
            # Scheduled ticks also pick up tests interrupted by a worker restart.
            for i, p in people.items():
                test = p.get("pushTest")
                if (
                    not test
                    or (test_id and test["id"] != test_id)
                    or ts.timestamp() < test["due"]
                ):
                    continue
                p.pop("pushTest")
                if (
                    ts.timestamp() - test["due"] < 120
                    and p.get("device")
                    and p.get("subscription")
                ):
                    db.notify(
                        i,
                        "Mission 鎖屏測試 · 如在鎖屏見到此訊息，通知設定正常",
                        test["id"],
                        kind="test",
                    )
                db.put("people", people)
        # Only current, outstanding assignments are eligible. Reassignment replaces
        # the notice ID, so a cancelled or superseded job cannot fire on shift start.
        pending = [
            c["notice"]
            for t in day["tasks"]
            if not t.get("closed")
            and (not task_id or t["id"] == task_id)
            and clock < t["deadline"]
            for c in t["crew"].values()
            if c.get("notice") and not c.get("ack")
        ]
        rows = (
            []
            if task_id or assignments_only or test_id
            else db.run(
                """SELECT id,recipient,body,tries,kind,task FROM @notes WHERE retry>=0 AND retry<=?
            AND kind!='assignment' AND stamp>? ORDER BY stamp LIMIT 100""",
                int(ts.timestamp()),
                (ts - timedelta(minutes=10)).isoformat(),
            ).fetchall()
        )
        if test_id:
            rows = db.run(
                "SELECT id,recipient,body,tries,kind,task FROM @notes WHERE kind='test' AND id LIKE ? AND retry>=0 AND retry<=?",
                test_id + ":%",
                int(ts.timestamp()),
            ).fetchall()
        if pending and not test_id:
            params = ",".join("?" for _ in pending)
            rows.extend(
                db.run(
                    f"SELECT id,recipient,body,tries,kind,task FROM @notes WHERE retry>=0 AND retry<=? AND id IN ({params})",
                    int(ts.timestamp()),
                    *pending,
                ).fetchall()
            )
        # Combine simultaneous shift-start and task reminders into one phone notification.
        assignments = {
            (i, task) for _, i, _, _, kind, task in rows if kind == "assignment"
        }
        extras = {}
        for key, i, body, tries, kind, task in rows:
            if kind in ("before", "start") and (i, task) in assignments:
                extras.setdefault((i, task), []).append(body)
                db.run("UPDATE @notes SET retry=-1 WHERE id=?", key)
        for key, i, body, tries, kind, task in rows:
            if kind in ("before", "start") and (i, task) in assignments:
                continue
            if kind == "assignment" and (i, task) in extras:
                body = " · ".join([body, *extras[i, task]])
            p = people[i]
            sub = p.get("subscription")
            valid = (
                sub
                and p.get("device")
                and p["active"]
                and p.get("expires", 0) > ts.timestamp()
            )
            if p["role"] == "PT" and not on_shift(shifts.get(i), ts.strftime("%H:%M")):
                valid = False
            if kind == "unconfirmed":
                t = next((x for x in day["tasks"] if x["id"] == task), None)
                valid = (
                    valid
                    and t
                    and eligible(t, i, day, clock)
                    and key == f"ack:{t['crew'][i].get('notice')}:{i}"
                )
            if not valid and kind == "assignment":
                continue
            if valid:
                jobs.append((key, i, sub, body, tries))
            db.run(
                "UPDATE @notes SET retry=? WHERE id=?",
                int(ts.timestamp()) + 120 if valid else -1,
                key,
            )
    if not jobs:
        return {"push": True, "sent": 0}
    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(send, jobs))
    with database() as db:
        people = db.get("people")
        accepted = {
            k: v
            for k, v in db.get("pushAccepted", {}).items()
            if v > ts.timestamp() - 86400
        }
        for (key, i, sub, body, tries), status in results:
            if key in pending and 200 <= status < 300:
                accepted[key] = now().timestamp()
            # -2 means accepted by push provider, not acknowledged by employee.
            retry = -2 if 200 <= status < 300 else -1
            if not 200 <= status < 300:
                if status in (404, 410):
                    if people[i].get("subscription") == sub:
                        people[i].pop("subscription", None)
                elif tries < 2:
                    retry = int(now().timestamp()) + 30
                if retry < 0:
                    db.log("系統", people[i]["name"] + f" 推送未送達 ({status})")
            db.run("UPDATE @notes SET tries=tries+1,retry=? WHERE id=?", retry, key)
        db.put("pushAccepted", accepted)
        db.put("people", people)
    return {"push": True, "sent": sum(200 <= s < 300 for _, s in results)}


if __name__ == "__main__":
    from dotenv import load_dotenv

    load_dotenv()
    print(tick())
