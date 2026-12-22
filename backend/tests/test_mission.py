from unittest import TestCase
from unittest.mock import patch
from tempfile import TemporaryDirectory
import os
from datetime import datetime
from fastapi.testclient import TestClient
from mission.api import app
from mission.store import HK, database
from mission.keys import generate
from mission.reminders import tick


class Mission(TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.env = generate()
        self.enterContext(
            patch.dict(
                os.environ,
                dict(
                    self.env,
                    MISSION_DATABASE_URL="",
                    MISSION_SQLITE=tmp.name + "/test.db",
                    MISSION_VAPID_SUBJECT="mailto:test@example.org",
                    RENDER="",
                ),
            )
        )
        self.clock("14:50")
        for mod in ("api", "work", "auth", "reminders", "store", "planning"):
            self.enterContext(
                patch("mission." + mod + ".now", side_effect=lambda: self.ts)
            )
        self.client = TestClient(app)
        self.assertTrue(self.call("status")["setup"])
        self.admin = self.login(
            "setup",
            name="主管",
            key=self.env["MISSION_SETUP_KEY"],
            password="a password 123",
        )["token"]
        self.change("staff", name="阿明", role="PT")
        self.change("staff", name="FT1", role="FT", password="a password 345")
        self.ft = self.login("password", name="FT1", password="a password 345")["token"]
        self.pt = next(x["id"] for x in self.board()["people"] if x["role"] == "PT")

    def clock(self, hm):
        self.ts = datetime.fromisoformat("2026-12-19T" + hm).replace(tzinfo=HK)

    def call(self, path, data=None, token="", status=200):
        h = {"Authorization": "Bearer " + token}
        url = "/api/mission/" + path
        r = (
            self.client.get(url, headers=h)
            if data is None
            else self.client.post(url, headers=h, json=data)
        )
        self.assertEqual(r.status_code, status, r.text)
        return r.json()

    def login(self, action, **args):
        return self.call("login", dict(action=action, **args))

    def board(self, token=None, day=""):
        return self.call("board?day=" + day, token=token or self.admin)

    def change(self, action, token=None, status=200, **args):
        args.setdefault("revision", self.board()["revision"])
        return self.call(
            "change", dict(action=action, **args), token or self.admin, status
        )

    def bind(self):
        self.change(
            "shifts", self.ft, shifts={self.pt: dict(start="09:00", end="18:00")}
        )
        req = self.login("join", name="阿明")
        self.phone = req["token"]
        a = self.board(self.ft)["requests"][0]
        self.assertEqual(a["code"], req["code"])
        self.change("approve", self.ft, request=a["id"])
        self.assertTrue(self.login("poll", token=self.phone)["approved"])

    def task(self, **extra):
        self.change(
            "save",
            title="包裝",
            start="15:00",
            end="16:00",
            deadline="16:15",
            need=1,
            **extra
        )
        return self.board()["tasks"][-1]["id"]

    def test_codes_only_for_submitted_requests(self):
        for name in ("阿明", "舊名"):
            result = self.login("join", name=name)
            self.assertIn("error", result)
            self.assertNotIn("code", result)
        self.bind()
        self.assertIn("error", self.login("join", name="阿明"))
        self.assertFalse(self.board()["requests"])

    def test_devices(self):
        self.call("board", status=401)
        self.change("staff", self.ft, 403, name="A", role="PT")
        self.change("staff", status=409, name=" 阿明 ", role="PT")
        self.login("join", name="阿明")
        self.assertFalse(self.board()["requests"])
        self.bind()
        self.login("join", name="阿明")
        self.assertFalse(self.board()["requests"])
        self.assertNotIn("people", self.board(self.phone))
        self.change("shifts", self.phone, 403, shifts={})
        self.assertIn("challenge", self.change("registerOptions"))
        self.clock("18:00")
        self.assertTrue(self.board(self.phone)["locked"])
        self.change("lunch", self.phone, 403, lunch=True)
        self.change("unbind", self.ft, person=self.pt)
        self.call("board", token=self.phone, status=401)

    def test_work(self):
        self.bind()
        a = self.task()
        b = self.task(after=a)
        self.change("assign", self.ft, 409, task=a, ids=[self.pt], revision=0)
        self.change("assign", self.ft, task=a, ids=[self.pt])
        self.change("assign", self.ft, 409, task=b, ids=[self.pt])
        self.assertEqual(len(self.board(self.phone)["tasks"]), 1)
        self.change("help", self.phone, task=a, message="缺貨")
        self.change("work", self.phone, 403, task=a, person="else", op="ack")
        self.change("lunch", self.ft, lunch=True, person=self.pt)
        self.change("work", self.phone, 409, task=a, person=self.pt, op="started")
        self.change("lunch", self.phone, lunch=False)
        for op in ("ack", "started", "done"):
            self.change("work", self.phone, task=a, person=self.pt, op=op)
        self.change("assign", self.ft, task=b, ids=[self.pt])
        self.change("work", self.phone, 409, task=b, person=self.pt, op="started")
        self.change("close", self.ft, task=a)
        self.change("work", self.ft, task=b, person=self.pt, op="started")
        self.change("close", self.ft, 422, task=b)
        self.change("close", self.ft, task=b, reason="主管核實")

    def test_templates(self):
        self.task()
        self.change("template", name="例行", days=[7])
        self.ts = self.ts.replace(day=20)
        self.admin = self.login("password", name="主管", password="a password 123")[
            "token"
        ]
        tick()
        self.assertEqual(len(self.board()["tasks"]), 1)
        self.assertEqual(len(self.board()["tasks"]), 1)
        args = dict(day="2026-12-21", openOnly=True, revision=None)
        args["from"] = "2026-12-20"
        self.change("copy", **args)
        self.change("copy", status=422, **args)

    def test_notifications(self):
        self.bind()
        self.change("assign", task=self.task(), ids=[self.pt])
        self.call("tick", {}, status=403)
        self.change(
            "subscribe",
            self.phone,
            422,
            subscription={"endpoint": "https://example.net/path"},
        )
        self.change(
            "subscribe",
            self.phone,
            subscription=dict(
                endpoint="https://fcm.googleapis.com/test",
                keys={"auth": "abcd", "p256dh": "abc"},
            ),
        )
        with patch(
            "mission.reminders.send", side_effect=lambda job: (job, 201)
        ) as sent:
            for hm in ("14:50", "15:00", "15:05", "15:45", "16:00", "16:15"):
                self.clock(hm)
                tick()
                self.assertEqual(tick()["sent"], 0)
            self.assertTrue(sent.called)
        with database() as db:
            kinds = [x[0] for x in db.run("SELECT kind FROM @notes")]
            for k in ("before", "start", "ending"):
                self.assertEqual(kinds.count(k), 1)
            self.assertEqual(kinds.count("deadline"), 2)
        self.assertEqual(kinds.count("missing" + self.pt), 2)

    @patch("mission.reminders.send", side_effect=lambda job: (job, 201))
    def test_lock_screen(self, send):
        from datetime import timedelta

        self.bind()
        tick()  # Flush the separate shift notification before subscribing.
        self.subscribe()

        async def advance(seconds):
            self.assertEqual(seconds, 15)
            self.ts += timedelta(seconds=seconds)

        with patch("mission.reminders.asyncio.sleep", side_effect=advance):
            self.change("testPush", self.phone)
        self.assertEqual(send.call_count, 1)
        self.assertIn("鎖屏", send.call_args.args[0][3])
        self.change("testPush", self.phone, 429)
        tick()
        self.assertEqual(send.call_count, 1)

    @patch("mission.reminders.send", side_effect=lambda job: (job, 201))
    def test_delayed_fallback(self, send):
        from datetime import timedelta

        self.bind()
        tick()  # Flush the separate shift notification before subscribing.
        with patch("fastapi.BackgroundTasks.add_task"):
            self.change(
                "subscribe",
                self.phone,
                test=True,
                subscription=dict(
                    endpoint="https://fcm.googleapis.com/test",
                    keys={"auth": "abcd", "p256dh": "abc"},
                ),
            )
        self.ts += timedelta(seconds=14)
        tick()
        self.assertFalse(send.called)
        self.ts += timedelta(seconds=1)
        tick()
        self.assertEqual(send.call_count, 1)
        self.clock("14:52")
        with patch("fastapi.BackgroundTasks.add_task"):
            self.change("testPush", self.phone)
        self.change("unsubscribe", self.phone)
        self.clock("14:53")
        tick()
        self.assertEqual(send.call_count, 1)

    @patch("mission.reminders.send", side_effect=lambda job: (job, 201))
    def test_followup_once(self, send):
        self.bind()
        self.subscribe()
        task = self.task()
        self.change("assign", task=task, ids=[self.pt])

        def count():
            return sum("尚未確認" in call.args[0][3] for call in send.call_args_list)

        self.clock("14:54")
        tick()
        self.assertEqual(count(), 0)
        self.clock("14:55")
        self.change("lunch", self.phone, lunch=True)
        tick()
        self.assertEqual(count(), 0)
        self.change("lunch", self.phone, lunch=False)
        tick()
        tick()
        self.assertEqual(count(), 1)
        self.change("resend", task=task, person=self.pt)
        self.change("work", self.phone, task=task, person=self.pt, op="ack")
        self.clock("15:02")
        tick()
        self.assertEqual(count(), 1)

    def test_push_encoding(self):
        from mission.reminders import send
        from base64 import urlsafe_b64encode
        from requests import Response

        response = Response()
        response.status_code = 201
        sub = {
            "endpoint": "https://fcm.googleapis.com/test",
            "keys": {
                "auth": urlsafe_b64encode(os.urandom(16)).decode(),
                "p256dh": generate()["MISSION_VAPID_PUBLIC"],
            },
        }
        with patch("requests.Session.request", return_value=response) as http:
            self.assertEqual(send(("example", self.pt, sub, "測試", 0))[1], 201)
            self.assertFalse(http.call_args.kwargs["allow_redirects"])
            self.assertEqual(http.call_args.kwargs["headers"]["Urgency"], "high")
            self.assertNotIn("測試".encode(), http.call_args.kwargs["data"])

    def test_blocked_reminders(self):
        self.bind()
        a = self.task()
        b = self.task(after=a)
        self.change("assign", task=b, ids=[self.pt])
        self.clock("15:05")
        tick()
        self.assertTrue(any("前置工作" in n["body"] for n in self.board()["notes"]))

        def prompts():
            return [
                n for n in self.board(self.phone)["notes"] if "請開始工作" in n["body"]
            ]

        self.assertFalse(prompts())
        self.change("lunch", self.phone, lunch=True)
        self.change("close", task=a, reason="檢查完成")
        tick()
        self.assertFalse(prompts())
        self.change("lunch", self.phone, lunch=False)
        tick()
        self.assertEqual(len(prompts()), 1)

    def test_resume(self):
        self.bind()
        key = self.change("signout", self.phone)["resume"]
        self.call("board", token=self.phone, status=401)
        self.assertFalse(
            self.login("join", name="阿明", token="invalid").get("approved")
        )
        self.assertFalse(self.board()["requests"])
        self.clock("18:00")
        self.call("login", dict(action="join", name="阿明", token=key), status=403)
        self.clock("16:00")
        fresh = self.login("join", name="阿明", token=key)["token"]
        self.assertEqual(self.board(fresh)["me"]["id"], self.pt)
        self.assertFalse(self.login("join", name="阿明", token=key).get("approved"))
        key = self.change("signout", fresh)["resume"]
        self.change("unbind", self.ft, person=self.pt)
        self.assertFalse(self.login("join", name="阿明", token=key).get("approved"))
        self.assertEqual(len(self.board()["requests"]), 1)

    def subscribe(self):
        self.change(
            "subscribe",
            self.phone,
            subscription=dict(
                endpoint="https://fcm.googleapis.com/test",
                keys={"auth": "abcd", "p256dh": "abc"},
            ),
        )

    @patch("mission.reminders.send", side_effect=lambda job: (job, 201))
    def test_immediate(self, send):
        self.bind()
        self.subscribe()
        task = self.task()
        self.change("assign", task=task, ids=[self.pt])
        self.assertEqual(send.call_count, 1)
        self.assertEqual(
            self.board()["tasks"][0]["crew"][self.pt]["delivery"], "accepted"
        )
        self.change("assign", task=task, ids=[self.pt])
        self.assertEqual(send.call_count, 1)
        self.change("resend", task=task, person=self.pt)
        self.assertEqual(send.call_count, 2)
        self.change("resend", status=409, task=task, person=self.pt)
        self.change("work", self.phone, task=task, person=self.pt, op="ack")
        self.change("resend", status=409, task=task, person=self.pt)

    @patch("mission.reminders.send", side_effect=lambda job: (job, 201))
    def test_shift_delivery(self, send):
        self.bind()
        self.subscribe()
        self.change("shifts", shifts={self.pt: dict(start="15:00", end="18:00")})
        self.clock("14:00")
        task = self.task()
        self.change("assign", task=task, ids=[self.pt])
        tick()
        self.assertFalse(send.called)
        self.clock("15:00")
        tick()
        tick()
        self.assertEqual(sum("新工作" in c.args[0][3] for c in send.call_args_list), 1)

    @patch("mission.reminders.send", side_effect=lambda job: (job, 201))
    def test_cancelled_delivery(self, send):
        self.bind()
        task = self.task()
        self.change("assign", task=task, ids=[self.pt])
        self.change("assign", task=task, ids=[])
        self.subscribe()
        tick()
        self.assertFalse(any("新工作" in c.args[0][3] for c in send.call_args_list))

    def weekly(self, day="", token=None):
        return self.call("board?weekly=true&day=" + day, token=token or self.admin)

    def plan(self, action, day="", **fields):
        board = self.weekly(day)
        plan = board["draft"] or board
        fields.setdefault("revision", plan["revision"])
        fields.setdefault("versions", {x["day"]: x["revision"] for x in board["week"]})
        return self.change(action, day=day, draft=True, **fields)

    def draft_task(self, day="", **fields):
        self.plan(
            "save",
            day,
            title="草稿工作",
            need=1,
            start="15:00",
            end="16:00",
            deadline="16:15",
            **fields
        )
        return self.weekly(day)["draft"]["tasks"][-1]["id"]

    def test_draft_is_private(self):
        self.bind()
        ft = self.board(self.ft)["notes"]
        pt = self.board(self.phone)["notes"]
        task = self.draft_task()
        self.plan("assign", task=task, ids=[self.pt])
        with patch("mission.reminders.send") as send:
            tick()
            self.assertFalse(send.called)
        self.assertEqual(self.board(self.ft)["notes"], ft)
        self.assertEqual(self.board(self.phone)["notes"], pt)
        self.assertNotIn("week", self.weekly(token=self.phone))
        self.assertFalse(self.weekly(token=self.ft)["draft"])
        self.assertFalse(self.weekly(token=self.ft)["week"][5]["total"])
        self.assertFalse(self.board()["tasks"])
        self.change("publish", self.ft, 403)
        self.change("save", self.ft, 403, draft=True)
        self.change("shifts", self.phone, 403, draft=True)
        self.plan("publish")
        self.assertEqual(self.board(self.phone)["tasks"][0]["id"], task)
        self.assertTrue(
            any("草稿工作" in x["body"] for x in self.board(self.phone)["notes"])
        )
        self.assertIsNone(self.weekly()["draft"])
        self.plan("publish", status=409)

    def test_draft_does_not_replace_progress(self):
        self.bind()
        task = self.task()
        self.change("assign", task=task, ids=[self.pt])
        self.draft_task()
        self.change("work", self.phone, person=self.pt, task=task, op="started")
        self.assertTrue(self.weekly()["week"][5]["stale"])
        self.plan("publish", status=409)
        self.plan("discard")
        self.assertTrue(self.board()["tasks"][0]["crew"][self.pt]["started"])
        self.assertIsNone(self.weekly()["draft"])

    def test_copy_and_publish_week(self):
        self.bind()
        first = self.task(inspection="homey_12345")
        self.task(after=first)
        self.change("assign", task=first, ids=[self.pt])
        self.change(
            "save",
            day="2026-12-20",
            revision=0,
            title="週日",
            start="14:00",
            end="16:00",
            deadline="16:00",
            need=1,
        )
        day = "2026-12-26"
        self.plan("copyWeek", day)
        self.plan("copyWeek", day, status=422)
        board = self.weekly(day)
        self.assertEqual(board["week"][0]["day"], "2026-12-21")
        self.assertEqual(board["week"][6]["total"], 1)
        rows = board["draft"]["tasks"]
        self.assertEqual(len(rows), 2)
        self.assertNotEqual(rows[0]["id"], first)
        self.assertEqual(rows[1]["after"], rows[0]["id"])
        self.assertFalse(
            rows[0]["inspection"] or rows[0]["crew"] or board["draft"]["shifts"]
        )
        self.change(
            "shifts",
            self.ft,
            day="2026-12-27",
            revision=0,
            shifts={self.pt: dict(start="10:00", end="14:00")},
        )
        self.plan("publishWeek", day, status=409)
        self.assertFalse(self.board(day=day)["tasks"])
        self.plan("discard", "2026-12-27")
        self.plan("publishWeek", day)
        self.assertEqual(len(self.board(day=day)["tasks"]), 2)

    @patch("mission.reminders.send", side_effect=lambda job: (job, 201))
    def test_future_publication(self, send):
        self.bind()
        self.subscribe()
        day = "2026-12-20"
        self.plan("shifts", day, shifts={self.pt: dict(start="14:00", end="18:00")})
        task = self.draft_task(day)
        self.plan("assign", day, task=task, ids=[self.pt])
        self.plan("publishWeek", day)
        self.assertFalse(any(day in n["body"] for n in self.board(self.phone)["notes"]))
        self.change("read", self.phone)
        tick()
        self.ts = self.ts.replace(day=20, hour=13)
        tick()
        self.assertTrue(self.board(self.phone)["locked"])
        self.assertFalse(any("草稿工作" in c.args[0][3] for c in send.call_args_list))
        self.ts = self.ts.replace(hour=14, minute=0)
        tick()
        tick()
        self.assertEqual(
            sum("草稿工作" in c.args[0][3] for c in send.call_args_list), 1
        )
        self.ts = self.ts.replace(minute=50)
        tick()
        self.assertEqual(
            sum("開始，請準備" in c.args[0][3] for c in send.call_args_list), 1
        )
        self.ts = self.ts.replace(hour=15, minute=0)
        tick()
        self.assertEqual(
            sum("請開始工作" in c.args[0][3] for c in send.call_args_list), 1
        )
        self.assertTrue(
            any(
                not n["seen"] and day in n["body"]
                for n in self.board(self.phone)["notes"]
            )
        )
