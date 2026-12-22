from datetime import date
import re
from .store import uid, now
from .auth import require, clean, managers, norm, set_password, unbind, public, on_shift


def valid_day(s):
    d = date.fromisoformat(s)
    require(d.isoformat() == s, "日期格式錯誤", 422)
    return d


def hm(s):
    require(
        isinstance(s, str) and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", s),
        "時間格式錯誤",
        422,
    )
    return s


def number(n, lo, hi):
    require(type(n) is int and lo <= n <= hi, "數字超出範圍", 422)
    return n


def task_fields(d):
    start, end, deadline = [hm(d[k]) for k in ("start", "end", "deadline")]
    require(
        start < end <= deadline,
        "開始時間要早於預計完成時間，限期不可早於預計完成時間",
        422,
    )
    link = clean(d.get("inspection", ""), 32)
    require(
        not link or re.fullmatch("(yummy|anymall|hellobear|homey)_[0-9]{5}", link),
        "檢測任務碼無效",
        422,
    )
    return dict(
        title=clean(d["title"], 64, True),
        start=start,
        end=end,
        deadline=deadline,
        need=number(d["need"], 1, 100),
        urgent=bool(d.get("urgent")),
        place=clean(d.get("place", "")),
        note=clean(d.get("note", ""), 600),
        skill=clean(d.get("skill", "")),
        inspection=link,
        lead=clean(d.get("lead", "")),
        after=clean(d.get("after", "")),
        early=bool(d.get("early")),
        reminder=number(d.get("reminder", -1), -1, 180),
    )


def spawn(db, day, source, when, people, actor, keep_link=False):
    mapping = {t["id"]: uid() for t in source}
    for row in source:
        t = task_fields(row)
        t["after"] = mapping.get(t["after"], "")
        if not keep_link:
            t["inspection"] = ""
        if not people.get(t["lead"], {}).get("active"):
            t["lead"] = ""
        day["tasks"].append(
            dict(**t, id=mapping[row["id"]], crew={}, owner=actor["id"])
        )
    db.log(actor["name"], f"加入 {len(source)} 項任務", when)


def generate(db, when, day, people):
    wd = valid_day(when).isoweekday()
    changed = False
    for k, temp in db.get("templates").items():
        if wd in temp["days"] and k not in day["generated"]:
            spawn(
                db, day, temp["rows"], when, people, dict(id="system", name="自動排程")
            )
            day["generated"].append(k)
            changed = True
    if changed:
        db.save(when, day)


def roster(db, me, people, d):
    a = d["action"]
    admin = me["role"] == "ADMIN"
    p = people.get(d.get("person"))
    if a in ("approve", "reject"):
        requests = db.get("requests")
        req = next((v for v in requests.values() if v["id"] == d["request"]), None)
        require(req and req["expires"] > now().timestamp(), "申請已過期", 409)
        p = people[req["person"]]
        if a == "approve":
            ts = now()
            require(
                p["active"]
                and not public(p)["bound"]
                and on_shift(
                    db.day(ts.date().isoformat())["shifts"].get(p["id"]),
                    ts.strftime("%H:%M"),
                ),
                "非當值或已綁定",
                409,
            )
            token = next(k for k, v in requests.items() if v == req)
            unbind(p)
            p.update(device=token, expires=int(ts.timestamp()) + 180 * 86400)
        db.put(
            "requests", {k: v for k, v in requests.items() if v["person"] != p["id"]}
        )
        msg = "批准綁定" if a == "approve" else "拒絕綁定"
    elif a == "unbind":
        require(p and (admin or p["role"] == "PT"))
        unbind(p)
        msg = "解除綁定"
    else:
        require(admin)
        if a == "staff":
            name = clean(d["name"], 32, True)
            require(
                not any(
                    norm(x["name"]) == norm(name) and x is not p
                    for x in people.values()
                ),
                "員工名稱已存在",
                409,
            )
            if not p:
                require(d["role"] in ("FT", "PT") and not d.get("person"))
                p = dict(id=uid(), role=d["role"], active=True)
                people[p["id"]] = p
            p.update(name=name, skills=clean(d.get("skills", ""), 150))
            if p["role"] != "PT" and (d.get("password") or not p.get("password")):
                set_password(p, d.get("password", ""))
            msg = "儲存員工"
        else:
            require(p and p != me)
            require(type(d["active"]) is bool)
            p["active"] = d["active"]
            unbind(p)
            msg = "啟用" if p["active"] else "停用"
    if p["role"] == "PT":
        db.put(
            "requests",
            {k: v for k, v in db.get("requests").items() if v["person"] != p["id"]},
        )
    db.log(me["name"], msg + " · " + p["name"])
    db.put("people", people)


def assignment_note(db, i, t, when):
    # A future assignment is only materialized once its shift starts.
    if when > now().date().isoformat():
        return None
    return db.notify(
        i,
        f"{when} {t['start']} · {t['title']} · 新工作，請確認",
        task=t["id"],
        kind="assignment",
    )


def change(db, me, people, when, d):
    a = d["action"]
    today = now().date().isoformat()
    clock = now().strftime("%H:%M")
    stamp = now().isoformat(timespec="seconds")
    day = db.day(when)
    tasks = day["tasks"]
    shifts = day["shifts"]
    byid = {t["id"]: t for t in tasks}
    t = byid.get(d.get("task"))
    admin = me["role"] == "ADMIN"
    pt = me["role"] == "PT"
    who = me["id"]

    def log(message):
        db.log(me["name"], message, when)

    def tell(task, msg, ids):
        for i in set(ids):
            if when > today and people[i]["role"] == "PT":
                if i in task["crew"]:
                    task["crew"][i]["notice"] = None
                continue
            db.notify(
                i, f"{when} {task['start']} · {task['title']} · {msg}", task=task["id"]
            )

    if pt:
        require(
            a in ("lunch", "work", "help")
            and when == today
            and on_shift(shifts.get(who), clock),
            "非當值或未獲授權",
        )
    if a in ("approve", "reject", "staff", "toggle", "unbind"):
        return roster(db, me, people, d)
    if a == "settings":
        require(admin)
        db.put(
            "settings", {k: number(d[k], 1, 180) for k in ("before", "late", "ending")}
        )
        log("更新提醒時間")
        return
    templates = db.get("templates")
    if a in ("template", "dropTemplate"):
        require(admin)
        if a == "template":
            require(
                d.get("revision") == day["revision"], "排程已更新，請重新開啟表格", 409
            )
            days = list(set(number(n, 1, 7) for n in d["days"]))
            require(tasks, "當日未有任務", 422)
            k = d.get("template") or uid()
            require(not d.get("template") or k in templates, "範本已移除", 409)
            templates[k] = dict(
                id=k,
                name=clean(d["name"], 40, True),
                days=days,
                rows=[dict(**task_fields(x), id=x["id"]) for x in tasks],
            )
            day["generated"].append(k)
            db.save(when, day)
        else:
            templates.pop(d["template"])
        db.put("templates", templates)
        log("儲存範本" if a == "template" else "刪除範本")
        return
    require(when >= today, "歷史資料只供查閱", 409)
    if a not in ("work", "help", "lunch") and not (a == "copy" and d.get("openOnly")):
        require(
            d.get("revision") == day["revision"], "同事剛更新安排，請重新開啟表格", 409
        )
    if a == "shifts":
        new = {}
        for i, v in d["shifts"].items():
            require(
                people[i]["active"] and hm(v["start"]) < hm(v["end"]),
                "請檢查員工及上下班時間",
                422,
            )
            new[i] = dict(
                start=v["start"],
                end=v["end"],
                lunch=shifts.get(i, {}).get("lunch", False),
            )
        for x in tasks:
            if x.get("closed"):
                continue
            for i, c in x["crew"].items():
                if c.get("done"):
                    continue
                require(
                    i in new
                    and new[i]["start"] <= x["start"]
                    and new[i]["end"] >= x["end"],
                    f"請先調整 {people[i]['name']} 的「{x['title']}」分配",
                    409,
                )
        for i in set(new) | set(shifts):
            if new.get(i) != shifts.get(i):
                text = (new[i]["start"] + "–" + new[i]["end"]) if i in new else "取消"
                log(f"{people[i]['name']} 出勤 · {text}")
                if i in new and (when == today or people[i]["role"] != "PT"):
                    db.notify(i, when + " 出勤安排 · " + text)
        day["shifts"] = new
    elif a == "lunch":
        i = d.get("person", who)
        require(
            when == today and (not pt or i == who) and on_shift(shifts.get(i), clock)
        )
        require(
            type(d["lunch"]) is bool and shifts[i]["lunch"] != d["lunch"],
            "午飯狀態已更新",
            409,
        )
        shifts[i]["lunch"] = d["lunch"]
        log(people[i]["name"] + (" 開始午飯" if shifts[i]["lunch"] else " 結束午飯"))
    elif a in ("apply", "copy"):
        if a == "apply":
            k = d["template"]
            require(k not in day["generated"], "此範本已套用", 409)
            source = templates[k]["rows"]
            day["generated"].append(k)
        else:
            origin = d["from"]
            require(valid_day(origin) < valid_day(when))
            source = [
                r
                for r in db.day(origin)["tasks"]
                if (not d.get("openOnly") or not r.get("closed"))
                and "copy:" + r["id"] not in day["generated"]
            ]
            day["generated"].extend("copy:" + r["id"] for r in source)
        require(source, "未有可複製任務", 422)
        spawn(db, day, source, when, people, me)
    elif a == "order":
        require(admin and sorted(d["ids"]) == sorted(byid))
        day["tasks"] = [byid[k] for k in d["ids"]]
        log("更改任務次序")
    elif a == "save":
        require(
            not d.get("task")
            or (t and not t.get("closed") and (admin or t["owner"] == who))
        )
        fields = task_fields(d)
        if fields["lead"]:
            require(fields["lead"] in managers(people))
        parent = fields["after"]
        while parent:
            require(parent in byid and byid[parent] != t, "前置任務不可循環", 422)
            parent = byid[parent]["after"]
        if not t:
            t = dict(id=uid(), crew={}, owner=who)
            tasks.append(t)
        old = t.get("start", "") + "–" + t.get("end", "")
        t.update(fields)
        validate_crew(t, list(t["crew"]), tasks, people, shifts)
        tell(t, "工作安排更新", list(t["crew"]) + ([t["lead"]] if t["lead"] else []))
        log(f"排程 {t['title']} · {old} → {t['start']}–{t['end']} 限期 {t['deadline']}")
    else:
        require(t and not t.get("closed"), "任務不存在或已結案", 409)
        crew = t["crew"]
        leads = (
            [t["lead"]]
            if t["lead"] and people[t["lead"]]["active"]
            else managers(people)
        )
        if a == "remove":
            require(
                admin and not any(c.get("started") for c in crew.values()),
                "只有主管可刪除未開始任務",
            )
            require(
                not any(x["after"] == t["id"] for x in tasks),
                "請先解除其他任務的前置關聯",
                409,
            )
            tasks.remove(t)
            tell(t, "任務已取消", crew)
            log("刪除 " + t["title"])
        elif a == "assign":
            ids = list(dict.fromkeys(d["ids"]))
            validate_crew(t, ids, tasks, people, shifts)
            for i in set(crew) - set(ids):
                require(not crew[i].get("done"), "已完成的個人紀錄需要保留", 409)
                log(
                    f"{t['title']} 移除 {people[i]['name']} · {crew[i].get('started','未開始')}"
                )
                del crew[i]
                tell(t, "已取消分配", [i])
            for i in ids:
                if i not in crew:
                    crew[i] = dict(assigned=stamp)
                    crew[i]["notice"] = assignment_note(db, i, t, when)
                    log(f"{t['title']} 分配予 {people[i]['name']}")
        elif a == "resend":
            i = d["person"]
            require(
                i in crew and not crew[i].get("ack") and not crew[i].get("done"),
                "對方已確認或不在名單",
                409,
            )
            require(
                stamp > crew[i].get("reminded", "")
                and stamp[:16] != crew[i].get("reminded", "")[:16],
                "每分鐘只可重發一次",
                409,
            )
            crew[i].update(notice=assignment_note(db, i, t, when), reminded=stamp)
            log(f"重發 {t['title']} · {people[i]['name']}")
        elif a == "work":
            i = d["person"]
            require((not pt or i == who) and when == today and i in crew)
            c = crew[i]
            op = d["op"]
            require(
                op in ("ack", "started", "done")
                and not c.get(op)
                and not c.get("done"),
                "已處理",
                409,
            )
            if op == "started":
                require(
                    not t["after"] or byid[t["after"]].get("closed"),
                    "請等前置任務結案",
                    409,
                )
                require(
                    not any(
                        x != t
                        and not x.get("closed")
                        and x["crew"].get(i, {}).get("started")
                        and not x["crew"][i].get("done")
                        for x in tasks
                    ),
                    "請先完成進行中的工作",
                    409,
                )
                require(
                    not shifts[i]["lunch"] and on_shift(shifts[i], clock),
                    "同事尚未當值或午飯中",
                    409,
                )
                c.setdefault("ack", stamp)
            if op == "done":
                require(c.get("started"), "請先開始工作", 409)
            c[op] = stamp
            label = {"ack": "確認收到", "started": "開始", "done": "完成"}[op]
            log(f"{people[i]['name']} · {label} {t['title']}")
            if op == "done":
                tell(t, people[i]["name"] + " 完成，可調配", leads)
                if all(v.get("done") for v in crew.values()):
                    tell(t, "全組完成，請確認結案", leads)
                nxt = next(
                    (
                        x
                        for x in tasks
                        if x != t
                        and i in x["crew"]
                        and not x.get("closed")
                        and not x["crew"][i].get("started")
                    ),
                    None,
                )
                if nxt:
                    tell(nxt, "下一項工作，請留意開始時間及前置安排", [i])
        elif a == "help":
            require(when == today and (not pt or who in crew))
            msg = clean(d["message"], 300, True)
            tell(t, me["name"] + " 求助 · " + msg, leads)
            log(t["title"] + " 求助 · " + msg)
        elif a == "close":
            reason = clean(d.get("reason", ""), 300)
            require(
                when == today
                and (
                    reason
                    or (
                        clock <= t["deadline"]
                        and len(crew) >= t["need"]
                        and all(c.get("done") for c in crew.values())
                    )
                ),
                "逾時、缺人或代結案請填寫原因",
                422,
            )
            t.update(closed=stamp, reason=reason)
            tell(t, "已結案", crew)
            log("結案 " + t["title"] + " " + reason)
            for x in tasks:
                if (
                    x["after"] == t["id"]
                    and x["early"]
                    and not x.get("closed")
                    and clock < x["start"]
                ):
                    tell(
                        x,
                        "前置工作完成，可以提早開始",
                        [
                            i
                            for i in x["crew"]
                            if on_shift(shifts.get(i), clock) and not shifts[i]["lunch"]
                        ],
                    )
        else:
            raise ValueError()
    db.save(when, day)


def validate_crew(t, ids, tasks, people, shifts):
    for i in ids:
        if t["crew"].get(i, {}).get("done"):
            continue
        sh = shifts.get(i)
        require(
            sh
            and people[i]["active"]
            and sh["start"] <= t["start"]
            and sh["end"] >= t["end"],
            "未出勤或更次未涵蓋工作時間",
            409,
        )
        for other in tasks:
            if (
                other == t
                or other.get("closed")
                or i not in other["crew"]
                or other["crew"][i].get("done")
            ):
                continue
            require(
                other["end"] <= t["start"] or other["start"] >= t["end"],
                f"{people[i]['name']} 同時段已有「{other['title']}」",
                409,
            )
