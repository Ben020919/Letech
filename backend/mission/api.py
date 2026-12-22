import os
import secrets

from fastapi import (
    BackgroundTasks,
    FastAPI,
    APIRouter,
    HTTPException,
    Request,
    Response,
    Header,
)
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from .store import database, now
from .planning import overview, planning, ACTIONS
from .auth import require, actor, login, public, unbind, passkey, on_shift, hashed
from .work import valid_day, change, generate
from .reminders import dispatch, tick, subscription, vapid, queue_test

load_dotenv()
router = APIRouter(prefix="/api/mission", tags=["Mission"])


def session(db, auth):
    people = db.get("people")
    me = actor(people, auth.removeprefix("Bearer "))
    require(me, "請重新登入", 401)
    return people, me


@router.get("/status")
def status():
    with database() as db:
        return {"setup": not db.get("people")}


@router.post("/login")
def signin(request: Request, data: dict):
    try:
        with database() as db:
            return login(db, data, request.client.host if request.client else "local")
    except (KeyError, TypeError, AttributeError, ValueError):
        raise HTTPException(422, "請檢查登入資料")


@router.post("/tick")
def cron(authorization: str = Header("")):
    secret = os.getenv("MISSION_CRON_KEY", "")
    require(
        len(secret) >= 24
        and secrets.compare_digest(hashed(authorization), hashed("Bearer " + secret))
    )
    return tick()


@router.get("/board")
def board(
    response: Response,
    day: str = "",
    weekly: bool = False,
    authorization: str = Header(""),
):
    response.headers["Cache-Control"] = "private, no-store"
    ts = now()
    today = ts.date().isoformat()
    day = day or today
    try:
        valid_day(day)
    except ValueError:
        raise HTTPException(422, "日期無效")
    with database() as db:
        people, me = session(db, authorization)
        pt = me["role"] == "PT"
        who = me["id"]
        data = db.day(day)
        if day == today:
            generate(db, day, data, people)
        sh = db.day(today)["shifts"].get(who)
        active = on_shift(sh, ts.strftime("%H:%M"))
        base = dict(
            me=public(me),
            today=today,
            day=day,
            clock=ts.isoformat(),
            vapid=vapid(),
            active=active,
        )
        if pt and (not active or day > today):
            return dict(**base, locked=True, shift=sh)
        rows = db.run(
            "SELECT id,stamp,body,seen,task FROM @notes WHERE recipient=? ORDER BY stamp DESC LIMIT 100",
            who,
        )
        base["notes"] = [
            dict(zip(("id", "time", "body", "seen", "task"), row)) for row in rows
        ]
        if pt:
            data["shifts"] = {who: data["shifts"].get(who)}
            data["tasks"] = [t for t in data["tasks"] if who in t["crew"]]
            data.pop("generated", None)
            for t in data["tasks"]:
                t["team"] = [people[i]["name"] for i in t["crew"]]
                t["crew"] = {who: t["crew"][who]}
                t["leader"] = people.get(t["lead"], {}).get("name", "")
                for k in ("owner", "lead", "reason"):
                    t.pop(k, None)
            return {**base, **data}
        if weekly:
            base["week"], base["draft"] = overview(db, day, me["role"] == "ADMIN")
        notices = {
            c["notice"]: c
            for t in data["tasks"]
            for c in t["crew"].values()
            if c.get("notice")
        }
        if notices:
            params = ",".join("?" for _ in notices)
            for key, retry, tries in db.run(
                f"SELECT id,retry,tries FROM @notes WHERE id IN ({params})", *notices
            ):
                notices[key]["delivery"] = (
                    "accepted"
                    if retry == -2
                    else "failed" if retry < 0 else "retry" if tries else "pending"
                )
        rows = db.run(
            "SELECT stamp,actor,body FROM @events WHERE day=? ORDER BY stamp DESC LIMIT 500",
            day,
        )
        base["events"] = [dict(time=x, actor=y, body=z) for x, y, z in rows]
        base["requests"] = [
            v for v in db.get("requests").values() if v["expires"] > ts.timestamp()
        ]
        base["templates"] = list(db.get("templates").values())
        return dict(
            **base,
            **data,
            people=[public(p) for p in people.values()],
            settings=db.get("settings"),
            lastTick=db.get("lastTick"),
        )


@router.post("/change")
def mutate(data: dict, background: BackgroundTasks, authorization: str = Header("")):
    try:
        with database() as db:
            people, me = session(db, authorization)
            op = data["action"]
            day = data.get("day") or now().date().isoformat()
            valid_day(day)
            if data.get("draft") or op in ACTIONS:
                dates = planning(db, me, people, day, data)
                if (
                    op in ("publish", "publishWeek")
                    and now().date().isoformat() in dates
                ):
                    background.add_task(dispatch, assignments_only=True)
                return {"ok": True, "dates": dates}
            if op == "signout" and me["role"] == "PT":
                resume = secrets.token_urlsafe(32)
                me.pop("device")
                me.pop("pushTest", None)
                me["resume"] = hashed(resume)
                db.put("people", people)
                db.log(me["name"], "登出並保留手機綁定")
                return {"resume": resume}
            if op == "logout":
                unbind(me)
                db.log(me["name"], "登出")
            elif me["role"] == "PT" and not on_shift(
                db.day(now().date().isoformat())["shifts"].get(me["id"]),
                now().strftime("%H:%M"),
            ):
                raise HTTPException(403, "非當值時段")
            elif op == "read":
                db.run("UPDATE @notes SET seen=1 WHERE recipient=?", me["id"])
            elif op == "subscribe":
                require(vapid(), "未配置推送金鑰", 503)
                sub = subscription(data["subscription"])
                for p in people.values():
                    if p.get("subscription", {}).get("endpoint") == sub["endpoint"]:
                        p.pop("subscription")
                        p.pop("pushTest", None)
                me["subscription"] = sub
                if data.get("test"):
                    queue_test(me, background)
            elif op == "testPush":
                require(vapid(), "未配置推送金鑰", 503)
                queue_test(me, background)
            elif op == "unsubscribe":
                me.pop("subscription", None)
                me.pop("pushTest", None)
            elif op in ("registerOptions", "register"):
                require(me["role"] != "PT")
                result = passkey(me, op, data)
                db.put("people", people)
                return result
            else:
                change(db, me, people, day, data)
                if op in ("assign", "resend"):
                    background.add_task(dispatch, data["task"])
                return {"ok": True}
            db.put("people", people)
            return {"ok": True}
    except (KeyError, ValueError, AttributeError, TypeError, OverflowError):
        raise HTTPException(422, "資料有誤，請刷新後再試")


@router.get("/progress")
def progress(day: str, authorization: str = Header("")):
    with database() as db:
        people, me = session(db, authorization)
        if me["role"] == "PT":
            require(
                day == now().date().isoformat()
                and on_shift(
                    db.day(day)["shifts"].get(me["id"]), now().strftime("%H:%M")
                )
            )
        keys = {
            t["inspection"]
            for t in db.day(day)["tasks"]
            if t["inspection"] and (me["role"] != "PT" or me["id"] in t["crew"])
        }
    if not keys:
        return {}
    from routers.inspection import _fetch_items_paginated

    result = {}
    for item in _fetch_items_paginated(sorted(keys)):
        r = result.setdefault(
            item["zone"], dict(scanned=0, target=0, boxes=0, sku=0, completed=0)
        )
        q = item.get("Scanned_Qty") or 0
        target = item.get("Target_Qty") or 0
        r["scanned"] += q
        r["target"] += target
        r["boxes"] += item.get("Box_Qty") or 0
        r["sku"] += 1
        r["completed"] += int(q >= target)
    return result


# Standalone local server for testing without warehouse credentials.
app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "Authorization"],
)
app.include_router(router)
