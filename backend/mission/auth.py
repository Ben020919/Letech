import base64
import hashlib
import secrets
import unicodedata
import os
from urllib.parse import urlparse
from fastapi import HTTPException
from .store import uid, now


def require(ok, detail="權限不足", code=403):
    if not ok:
        raise HTTPException(code, detail)


def clean(value, size=60, required=False):
    require(
        isinstance(value, str)
        and len(value.strip()) <= size
        and (not required or value.strip()),
        "請檢查必填欄位及字數",
        422,
    )
    return value.strip()


def norm(name):
    return unicodedata.normalize("NFKC", name).strip().casefold()


def hashed(value):
    return hashlib.sha256(value.encode()).hexdigest()


def password(value, salt=None):
    salt = salt or uid()
    return (
        salt
        + ":"
        + hashlib.scrypt(
            value.encode(),
            salt=salt.encode(),
            n=2**15,
            r=8,
            p=3,
            maxmem=64 * 1024 * 1024,
        ).hex()
    )


def set_password(p, value):
    require(
        isinstance(value, str) and len(value.strip()) >= 12 and 12 <= len(value) <= 128,
        "管理密碼需要 12–128 個字元",
        422,
    )
    p["password"] = password(value)
    p.pop("passkey", None)
    p.pop("challenge", None)
    unbind(p)


def unbind(p):
    for k in ("device", "expires", "subscription", "resume", "pushTest", "testAfter"):
        p.pop(k, None)


def issue(p, token):
    unbind(p)
    p["device"] = hashed(token)
    p["expires"] = int(now().timestamp()) + (
        180 * 86400 if p["role"] == "PT" else 12 * 3600
    )


def actor(people, token):
    digest = hashed(token)
    return next(
        (
            p
            for p in people.values()
            if p["active"]
            and p.get("device") == digest
            and p.get("expires", 0) > now().timestamp()
        ),
        None,
    )


def public(p):
    return {
        **{k: p[k] for k in ("id", "name", "role", "active", "skills")},
        "bound": p.get("expires", 0) > now().timestamp(),
        "push": bool(p.get("subscription")),
        "signedIn": bool(p.get("device")) and p.get("expires", 0) > now().timestamp(),
        "passkey": bool(p.get("passkey")),
    }


def managers(people):
    return [p["id"] for p in people.values() if p["active"] and p["role"] != "PT"]


def alert(db, people, msg, key=None):
    for i in managers(people):
        db.notify(i, msg, key, kind="security")


def on_shift(shift, clock):
    return bool(shift and shift["start"] <= clock < shift["end"])


def throttle(db, ip):
    ts = int(now().timestamp())
    rates = {k: v for k, v in db.get("rates", {}).items() if v[0] > ts - 300}
    k = hashed(ip)
    r = rates.setdefault(k, [ts, 0])
    require(
        r[1] < 50 and sum(x[1] for x in rates.values()) < 300,
        "嘗試太頻密，請稍後再試",
        429,
    )
    r[1] += 1
    db.put("rates", rates)


def passkey(p, action, data):
    import webauthn as web
    from webauthn.helpers.structs import (
        AuthenticatorSelectionCriteria,
        UserVerificationRequirement,
        PublicKeyCredentialDescriptor,
    )

    origin = os.getenv("MISSION_ORIGIN", "http://localhost:5173").rstrip("/")
    rp = urlparse(origin).hostname
    uv = UserVerificationRequirement.REQUIRED
    register = action.startswith("register")
    saved = p.get("passkey")
    require(register or saved, "未設定通行密鑰")
    if action.endswith("Options"):
        if register:
            opts = web.generate_registration_options(
                rp_id=rp,
                rp_name="Letech Mission",
                user_id=p["id"].encode(),
                user_name=p["name"],
                authenticator_selection=AuthenticatorSelectionCriteria(
                    user_verification=uv
                ),
            )
        else:
            opts = web.generate_authentication_options(
                rp_id=rp,
                user_verification=uv,
                allow_credentials=[
                    PublicKeyCredentialDescriptor(id=bytes.fromhex(saved["id"]))
                ],
            )
        p["challenge"] = [opts.challenge.hex(), now().timestamp() + 120, register]
        import json

        return json.loads(web.options_to_json(opts))
    ch, until, mode = p.pop("challenge", ["", 0, None])
    require(mode == register and until > now().timestamp(), "驗證已過期")
    args = dict(
        credential=data["credential"],
        expected_challenge=bytes.fromhex(ch),
        expected_origin=origin,
        expected_rp_id=rp,
        require_user_verification=True,
    )
    try:
        if register:
            result = web.verify_registration_response(**args)
            p["passkey"] = dict(
                id=result.credential_id.hex(),
                key=result.credential_public_key.hex(),
                count=result.sign_count,
            )
        else:
            result = web.verify_authentication_response(
                **args,
                credential_public_key=bytes.fromhex(saved["key"]),
                credential_current_sign_count=saved["count"],
            )
            require(result.credential_id.hex() == saved["id"])
            saved["count"] = result.new_sign_count
    except Exception:
        raise HTTPException(403, "通行密鑰驗證失敗")
    return {}


def login(db, data, ip):
    people = db.get("people")
    action = data.get("action")
    token = clean(data.get("token", ""), 100)
    ts = now()
    date, clock = ts.date().isoformat(), ts.strftime("%H:%M")
    requests = {
        k: v for k, v in db.get("requests").items() if v["expires"] > ts.timestamp()
    }
    if action == "poll":
        if actor(people, token):
            return {"approved": True}
        return {"pending": hashed(token) in requests}
    throttle(db, ip)
    name = clean(data.get("name", ""), 32, True)
    p = next(
        (p for p in people.values() if norm(p["name"]) == norm(name) and p["active"]),
        None,
    )
    if (
        action == "join"
        and token
        and p
        and p["role"] == "PT"
        and public(p)["bound"]
        and secrets.compare_digest(p.get("resume", ""), hashed(token))
    ):
        require(
            on_shift(db.day(date)["shifts"].get(p["id"]), clock),
            "未到當值時間，已保留手機綁定。",
        )
        session_token = secrets.token_urlsafe(32)
        p.pop("resume")
        p["device"] = hashed(session_token)
        db.put("people", people)
        db.log(p["name"], "已綁定手機重新登入")
        return dict(approved=True, token=session_token)
    if action == "join":
        token = secrets.token_urlsafe(32)
        code = str(secrets.randbelow(9000) + 1000)
        if p and p["role"] == "PT":
            reason = None
            if not on_shift(db.day(date)["shifts"].get(p["id"]), clock):
                reason = "非當值時段申請"
            elif public(p)["bound"]:
                reason = "另一部裝置申請"
            if reason:
                msg = f"{p['name']} · {reason}，已阻止"
                db.log("系統", msg)
                alert(
                    db, people, msg, reason + p["id"] + str(int(ts.timestamp()) // 600)
                )
            elif sum(x["person"] == p["id"] for x in requests.values()) < 3:
                requests[hashed(token)] = dict(
                    id=uid(), person=p["id"], code=code, expires=ts.timestamp() + 300
                )
                db.put("requests", requests)
                alert(db, people, p["name"] + " 申請綁定，請當面核對手機確認碼")
                db.log("系統", p["name"] + " 申請綁定")
                return dict(token=token, code=code, expires=ts.timestamp() + 300)
        return dict(
            error="未送出申請。請用最新員工名，確認已到更並用原本綁定嘅瀏覽器或主畫面圖示。仍未能登入，請 FT 核對出勤、綁定及待批申請。"
        )
    if action == "setup" and not people:
        secret = os.getenv("MISSION_SETUP_KEY", "")
        if len(secret) < 24 or not secrets.compare_digest(
            hashed(secret), hashed(data.get("key", ""))
        ):
            return {"error": "設定碼無效或未設定"}
        p = dict(id=uid(), name=name, role="ADMIN", active=True, skills="")
        set_password(p, data["password"])
        people[p["id"]] = p
    elif action in ("authenticateOptions", "authenticate") and p and p["role"] != "PT":
        try:
            result = passkey(p, action, data)
        except HTTPException:
            return {"error": "通行密鑰驗證失敗，請用管理密碼登入"}
        if action.endswith("Options"):
            db.put("people", people)
            return result
    else:
        stored = (p or {}).get("password", "")
        value = data.get("password", "")
        require(isinstance(value, str) and len(value) <= 128)
        ok = secrets.compare_digest(stored, password(value, stored.split(":")[0]))
        if action != "password" or not ok or not stored:
            if p and p["role"] != "PT":
                db.log("系統", p["name"] + " 管理登入失敗")
            return {"error": "登入資料不符"}
    token = secrets.token_urlsafe(32)
    issue(p, token)
    db.put("people", people)
    db.log(p["name"], "管理登入成功")
    return dict(token=token, approved=True)
