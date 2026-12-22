"""Supervisor drafts share the live editor's validation, never its side effects."""

from datetime import timedelta
import json
from .auth import require, managers
from .store import uid, now
from .work import valid_day, change, spawn, assignment_note, validate_crew, task_fields

EDIT = {"save", "order", "assign", "remove", "shifts", "apply", "copy"}
ACTIONS = {"copyWeek", "publish", "publishWeek", "discard"}


def week(day):
    first = valid_day(day)
    first -= timedelta(days=first.weekday())
    return [(first + timedelta(days=i)).isoformat() for i in range(7)]


def overview(db, when, admin):
    days = week(when)
    keys = [
        prefix + d
        for prefix in (["day:", "draft:"] if admin else ["day:"])
        for d in days
    ]
    params = ",".join("?" for _ in keys)
    docs = {
        key: json.loads(value)
        for key, value in db.run(
            f"SELECT id,data FROM @docs WHERE id IN ({params})", *keys
        )
    }
    result = []
    for day in days:
        live = docs.get("day:" + day, {})
        draft = docs.get("draft:" + day)
        plan = draft or live
        tasks = plan.get("tasks", [])
        result.append(
            dict(
                day=day,
                total=len(tasks),
                staffed=sum(len(t["crew"]) >= t["need"] for t in tasks),
                shifts=len(plan.get("shifts", {})),
                liveCount=len(live.get("tasks", [])),
                draft=bool(draft),
                revision=plan.get("revision", 0),
                stale=bool(draft and draft["base"] != live.get("revision", 0)),
            )
        )
    return result, docs.get("draft:" + when)


class Draft:
    def __init__(self, db, when):
        self.db = db
        self.when = when
        self.plan = db.get("draft:" + when) or db.day(when)
        self.plan.setdefault("base", self.plan["revision"])

    def day(self, when):
        return self.plan if when == self.when else self.db.day(when)

    def get(self, key):
        return self.db.get(key)

    def log(self, *args):
        pass

    def notify(self, *args, **kwargs):
        pass

    def save(self, when, day):
        # Unique revisions also prevent old editors overwriting a recreated draft.
        day["revision"] = uid()
        self.db.put("draft:" + when, day)


def publish(db, when, plan, people, me):
    live = db.day(when)
    require(
        plan["base"] == live["revision"],
        when + " 正式安排或進度已改動。請比對後重建草稿。",
        409,
    )
    ts = now()
    today = ts.date().isoformat()
    leads = managers(people)
    for i in plan["shifts"]:
        require(people[i]["active"], people[i]["name"] + " 已停用，請移除更次", 409)
    old = {t["id"]: t for t in live["tasks"]}
    for task in plan["tasks"]:
        previous = old.pop(task["id"], None)
        if task.get("closed"):
            continue
        require(not task["lead"] or task["lead"] in leads, "請更新已停用的負責人", 409)
        crew = task["crew"]
        validate_crew(task, list(crew), plan["tasks"], people, plan["shifts"])
        before = previous["crew"] if previous else {}
        changed = previous and task_fields(task) != task_fields(previous)
        for i, c in crew.items():
            if not c.get("started") and (
                i not in before or changed or not c.get("notice")
            ):
                c.clear()
                c.update(
                    assigned=ts.isoformat(timespec="seconds"),
                    notice=assignment_note(db, i, task, when),
                )
        if when == today:
            for i in before.keys() - crew.keys():
                db.notify(i, task["title"] + " · 已取消分配", task=task["id"])
    if when == today:
        for task in old.values():
            for i in task["crew"]:
                db.notify(i, task["title"] + " · 任務已取消", task=task["id"])
        for i, s in plan["shifts"].items():
            if s != live["shifts"].get(i):
                db.notify(i, when + " 出勤安排 · " + s["start"] + "–" + s["end"])
    for i in leads:
        if i != me["id"]:
            db.notify(i, f"{when} 排程已發佈 · {len(plan['tasks'])} 項工作，請核對人手")
    plan["revision"] = plan.pop("base")
    plan["publishedAt"] = ts.isoformat(timespec="seconds")
    db.save(when, plan)
    db.log(me["name"], "發佈排程 · " + str(len(plan["tasks"])) + " 項工作", when)
    db.run("DELETE FROM @docs WHERE id=?", "draft:" + when)


def planning(db, me, people, when, d):
    require(me["role"] == "ADMIN")
    today = now().date().isoformat()
    action = d["action"]
    if action in EDIT:
        require(when >= today and not d.get("openOnly"))
        change(Draft(db, when), me, people, when, d)
        return
    require(action in ACTIONS)
    many = action in ("copyWeek", "publishWeek")
    changed = []
    for day in week(when) if many else [when]:
        if day < today and action != "discard":
            continue
        draft = db.get("draft:" + day)
        expected = d["versions"].get(day) if many else d.get("revision")
        if action == "copyWeek":
            origin = (valid_day(day) - timedelta(days=7)).isoformat()
            source = db.day(origin)
            if not source["tasks"]:
                continue
            editor = Draft(db, day)
            target = editor.plan
            require(expected == target["revision"], day + " 已更新，請重新整理", 409)
            rows = [
                t
                for t in source["tasks"]
                if "copy:" + t["id"] not in target["generated"]
            ]
            if not rows:
                continue
            spawn(editor, target, rows, day, people, me)
            target["generated"].extend("copy:" + t["id"] for t in rows)
            # A template already included in the copied day must not run again at midnight.
            target["generated"].extend(
                k
                for k in source["generated"]
                if not k.startswith("copy:") and k not in target["generated"]
            )
            editor.save(day, target)
        else:
            if many and not draft:
                require(not isinstance(expected, str), day + " 草稿已變更", 409)
                continue
            require(
                draft and expected == draft["revision"],
                day + " 草稿已變更，請重新整理",
                409,
            )
            if action == "discard":
                db.run("DELETE FROM @docs WHERE id=?", "draft:" + day)
            else:
                require(day >= today)
                publish(db, day, draft, people, me)
        changed.append(day)
    require(
        changed,
        "沒有可複製的新工作" if action == "copyWeek" else "沒有可發佈的草稿",
        422,
    )
    return changed
