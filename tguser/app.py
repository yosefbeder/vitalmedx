"""v2.40 the academy's own Telegram account (a real user account, not a bot), driven by the team server.
Used for: private channels per module inside a «Nerdio» folder, and talking to students (late installments,
students who didn't renew, customer service). One session per academy (acc = "a<academy id>").
Only the team server talks to it (inside the Docker network, with a shared key). It never logs phone numbers.
"""
import asyncio, hashlib, json, os, random, sqlite3, time, traceback
from aiohttp import web
from telethon import TelegramClient, events, errors, functions, types

API_ID = int(os.environ.get("TELEGRAM_API_ID") or 0)
API_HASH = os.environ.get("TELEGRAM_API_HASH") or ""
KEY = hashlib.sha256(("tguser:" + API_HASH).encode()).hexdigest()
DATA = os.environ.get("TGU_DATA", "/data")
FILES = os.environ.get("TGU_FILES", "/app/data")
os.makedirs(DATA, exist_ok=True)

db = sqlite3.connect(os.path.join(DATA, "inbox.db"), check_same_thread=False)
db.execute("CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY, acc TEXT, msg_id INTEGER, user_id INTEGER, username TEXT, phone TEXT, name TEXT, text TEXT, media TEXT, at INTEGER)")
db.execute("DELETE FROM inbox WHERE user_id IN (777000, 42777)"); db.commit()
try:  # v2.44 outgoing messages too (only for the Nerdio support account): to know when the staff answered from their phone
    db.execute("ALTER TABLE inbox ADD COLUMN out INTEGER NOT NULL DEFAULT 0")
except Exception:
    pass
db.commit()

clients = {}   # acc -> TelegramClient
pending = {}   # acc -> {"phone": .., "hash": ..}


def ok(**kw):
    return web.json_response({"ok": True, **kw})


def bad(code, msg, status=400, **kw):
    return web.json_response({"ok": False, "code": code, "error": msg, **kw}, status=status)


def acc_of(x):
    a = str(x or "").strip()
    if a == "nerdio":  # v2.44 Nerdio's own support account
        return a
    if not a or not a.replace("a", "").isdigit():
        raise web.HTTPBadRequest(text="acc")
    return a


async def client_for(acc, create=True):
    c = clients.get(acc)
    if c is None and create:
        c = TelegramClient(os.path.join(DATA, acc), API_ID, API_HASH, device_model="Academy", system_version="Server", app_version="2.40")
        clients[acc] = c
        await c.connect()
        attach(acc, c)
    elif c is not None and not c.is_connected():
        await c.connect()
    return c


def attach(acc, c):
    @c.on(events.NewMessage(incoming=True))
    async def _in(ev):
        try:
            if not ev.is_private:
                return
            s = await ev.get_sender()
            # v2.41 never keep Telegram's own service messages (login codes come from 777000) or anything from bots
            if s is None or getattr(s, "bot", False) or getattr(s, "id", 0) in (777000, 42777) or getattr(s, "support", False) or getattr(s, "verified", False):
                return
            if (ev.chat_id or 0) == 777000:
                return
            media = None
            if ev.message.media:
                media = type(ev.message.media).__name__
            db.execute("INSERT INTO inbox(acc,msg_id,user_id,username,phone,name,text,media,at) VALUES(?,?,?,?,?,?,?,?,?)",
                       (acc, ev.message.id, s.id, getattr(s, "username", None), getattr(s, "phone", None),
                        " ".join(x for x in [getattr(s, "first_name", None), getattr(s, "last_name", None)] if x), ev.raw_text or "", media, int(time.time() * 1000)))
            db.commit()
        except Exception:
            traceback.print_exc()

    if acc != "nerdio":
        return

    @c.on(events.NewMessage(outgoing=True))
    async def _out(ev):  # v2.44 what the support staff wrote from the Nerdio account (phone / desktop)
        try:
            if not ev.is_private or (ev.chat_id or 0) in (777000, 42777):
                return
            me = await c.get_me()
            if ev.chat_id == me.id:
                return
            db.execute("INSERT INTO inbox(acc,msg_id,user_id,username,phone,name,text,media,at,out) VALUES(?,?,?,?,?,?,?,?,?,1)",
                       (acc, ev.message.id, ev.chat_id, None, None, None, ev.raw_text or "", type(ev.message.media).__name__ if ev.message.media else None, int(time.time() * 1000)))
            db.commit()
        except Exception:
            traceback.print_exc()


async def me_of(c):
    try:
        if not await c.is_user_authorized():
            return None
        m = await c.get_me()
        ph = m.phone or ""
        return {"id": m.id, "username": m.username, "name": " ".join(x for x in [m.first_name, m.last_name] if x), "phone": ("…" + ph[-3:]) if ph else None}
    except Exception:
        return None


@web.middleware
async def guard(req, handler):
    if req.path != "/healthz" and req.headers.get("x-key") != KEY:
        return bad("key", "forbidden", 403)
    try:
        return await handler(req)
    except web.HTTPException:
        raise
    except errors.FloodWaitError as e:
        return bad("flood", f"wait {e.seconds}s", 429, wait=e.seconds)
    except errors.PeerFloodError:
        return bad("peer_flood", "Telegram limited this account for messaging new people", 429, wait=86400)
    except Exception as e:
        traceback.print_exc()
        return bad("error", str(e)[:300], 500)


async def healthz(req):
    return ok(api=bool(API_ID and API_HASH))


async def status(req):
    acc = acc_of(req.query.get("acc"))
    exists = os.path.exists(os.path.join(DATA, acc + ".session"))
    if not exists and acc not in clients:
        return ok(authorized=False, me=None, waiting=acc in pending)
    c = await client_for(acc)
    me = await me_of(c)
    return ok(authorized=bool(me), me=me, waiting=acc in pending)


async def login_start(req):
    b = await req.json(); acc = acc_of(b.get("acc")); phone = str(b.get("phone") or "").strip().replace(" ", "")
    if not API_ID or not API_HASH:
        return bad("api", "TELEGRAM_API_ID / TELEGRAM_API_HASH missing in .env")
    if not phone.startswith("+") or len(phone) < 8:
        return bad("phone", "phone must start with + and the country code")
    c = await client_for(acc)
    if await me_of(c):
        return ok(already=True, me=await me_of(c))
    sent = await c.send_code_request(phone)
    pending[acc] = {"phone": phone, "hash": sent.phone_code_hash, "at": time.time()}
    return ok(need="code")


async def login_code(req):
    b = await req.json(); acc = acc_of(b.get("acc")); p = pending.get(acc)
    if not p:
        return bad("expired", "start again")
    c = await client_for(acc)
    try:
        await c.sign_in(phone=p["phone"], code=str(b.get("code") or "").strip(), phone_code_hash=p["hash"])
    except errors.SessionPasswordNeededError:
        return ok(need="password")
    except (errors.PhoneCodeInvalidError, errors.PhoneCodeExpiredError) as e:
        return bad("code", type(e).__name__)
    pending.pop(acc, None)
    return ok(me=await me_of(c))


async def login_password(req):
    b = await req.json(); acc = acc_of(b.get("acc"))
    c = await client_for(acc)
    try:
        await c.sign_in(password=str(b.get("password") or ""))
    except errors.PasswordHashInvalidError:
        return bad("password", "wrong password")
    pending.pop(acc, None)
    return ok(me=await me_of(c))


async def logout(req):
    b = await req.json(); acc = acc_of(b.get("acc"))
    c = await client_for(acc, create=False)
    if c:
        try:
            await c.log_out()
        except Exception:
            pass
        clients.pop(acc, None)
    for f in (acc + ".session", acc + ".session-journal"):
        try:
            os.remove(os.path.join(DATA, f))
        except FileNotFoundError:
            pass
    return ok()


async def authorized(acc):
    c = await client_for(acc)
    if not await c.is_user_authorized():
        raise web.HTTPConflict(text=json.dumps({"ok": False, "code": "login", "error": "not logged in"}), content_type="application/json")
    return c


async def resolve(c, to, name=None):
    """@username or +phone → a user entity (a phone is added to the account's contacts first, as Telegram requires)."""
    t = str(to or "").strip()
    if t.startswith("+") or t.replace(" ", "").isdigit():
        ph = "+" + t.lstrip("+").replace(" ", "")
        r = await c(functions.contacts.ImportContactsRequest([types.InputPhoneContact(client_id=random.randint(1, 2**31), phone=ph, first_name=(name or "Student")[:60], last_name="")]))
        if not r.users:
            return None
        return r.users[0]
    if t.startswith("https://t.me/"):
        t = t[len("https://t.me/"):]
    return await c.get_entity(t.lstrip("@"))


async def send(req):
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    try:
        u = await resolve(c, b.get("to"), b.get("name"))
    except (ValueError, errors.UsernameNotOccupiedError, errors.UsernameInvalidError):
        u = None
    if not u:
        return bad("not_found", "no Telegram account for this username/phone", 404)
    try:
        m = await c.send_message(u, str(b.get("text") or "")[:4000])
    except (errors.UserPrivacyRestrictedError, errors.UserIsBlockedError, errors.InputUserDeactivatedError) as e:
        return bad("privacy", type(e).__name__, 403)
    return ok(user_id=u.id, username=getattr(u, "username", None), msg_id=m.id)


async def reply(req):  # answer someone who already wrote to us (by user id)
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    m = await c.send_message(int(b.get("user_id")), str(b.get("text") or "")[:4000])
    return ok(msg_id=m.id)


async def send_file(req):  # v2.44 a file to a person (by user id, @username or +phone)
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    f = str(b.get("file") or "")
    fp = os.path.realpath(os.path.join(FILES, f.lstrip("/")))
    if not fp.startswith(os.path.realpath(FILES) + os.sep) or not os.path.exists(fp):
        return bad("file", "file not found", 404)
    to = b.get("user_id")
    try:
        u = int(to) if to else await resolve(c, b.get("to"), b.get("name"))
    except (ValueError, errors.UsernameNotOccupiedError, errors.UsernameInvalidError):
        u = None
    if not u:
        return bad("not_found", "no Telegram account for this username/phone", 404)
    try:
        m = await c.send_file(u, fp, caption=str(b.get("caption") or "")[:1000], supports_streaming=True)
    except (errors.UserPrivacyRestrictedError, errors.UserIsBlockedError, errors.InputUserDeactivatedError) as e:
        return bad("privacy", type(e).__name__, 403)
    return ok(msg_id=m.id, user_id=getattr(u, "id", u))


async def typing(req):  # v2.44 «typing…» for a few seconds before a reply (doesn't wait)
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    uid = int(b.get("user_id")); secs = max(1, min(25, int(b.get("seconds") or 5)))

    async def run():
        try:
            async with c.action(uid, "typing"):
                await asyncio.sleep(secs)
        except Exception:
            pass
    asyncio.create_task(run())
    return ok()


async def channel_create(req):
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    r = await c(functions.channels.CreateChannelRequest(title=str(b.get("title") or "Module")[:120], about=str(b.get("about") or "")[:250], megagroup=False))
    ch = r.chats[0]
    return ok(id=ch.id, access_hash=ch.access_hash)


async def channel_post(req):
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    peer = await c.get_entity(types.PeerChannel(int(b.get("channel_id"))))
    f = b.get("file")
    if f:
        fp = os.path.realpath(os.path.join(FILES, str(f).lstrip("/")))
        if not fp.startswith(os.path.realpath(FILES) + os.sep) or not os.path.exists(fp):
            return bad("file", "file not found", 404)
        m = await c.send_file(peer, fp, caption=str(b.get("caption") or "")[:1000], supports_streaming=True, force_document=bool(b.get("document")))
    else:
        m = await c.send_message(peer, str(b.get("text") or "")[:4000])
    return ok(msg_id=m.id)


async def msg_stats(req):
    """v2.43 how a channel's posts did: views, forwards, reactions, poll voters (+ the channel's members). The account must be in the channel."""
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    ch = str(b.get("chat") or "").strip()
    try:
        peer = await c.get_entity(int(ch) if ch.lstrip("-").isdigit() else ch)
    except Exception as e:
        return bad("chat", type(e).__name__, 404)
    ids = [int(x) for x in (b.get("ids") or []) if str(x).isdigit()][:100]
    members = None
    try:
        full = await c(functions.channels.GetFullChannelRequest(peer))
        members = getattr(full.full_chat, "participants_count", None)
    except Exception:
        pass
    out = []
    if ids:
        for m in await c.get_messages(peer, ids=ids):
            if not m:
                continue
            reacts = 0
            try:
                for r in (m.reactions.results if m.reactions else []):
                    reacts += r.count
            except Exception:
                pass
            voters = None
            try:
                if m.media and getattr(m.media, "results", None):
                    voters = m.media.results.total_voters
            except Exception:
                pass
            out.append({"id": m.id, "views": m.views or 0, "forwards": m.forwards or 0, "reactions": reacts, "voters": voters})
    return ok(members=members, posts=out)


async def folder(req):
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    peers = []
    for cid in b.get("channel_ids") or []:
        try:
            e = await c.get_entity(types.PeerChannel(int(cid)))
            peers.append(types.InputPeerChannel(e.id, e.access_hash))
        except Exception:
            pass
    title = str(b.get("title") or "Nerdio")[:12]
    fid = int(b.get("folder_id") or 42)
    kw = dict(id=fid, pinned_peers=[], include_peers=peers[:100], exclude_peers=[], contacts=False, non_contacts=False, groups=False, broadcasts=False, bots=False)
    try:
        f = types.DialogFilter(title=title, **kw)
        await c(functions.messages.UpdateDialogFilterRequest(id=fid, filter=f))
    except (TypeError, AttributeError):
        f = types.DialogFilter(title=types.TextWithEntities(text=title, entities=[]), **kw)
        await c(functions.messages.UpdateDialogFilterRequest(id=fid, filter=f))
    return ok(count=len(peers[:100]), skipped=max(0, len(peers) - 100))


async def folder_chats(req):  # v2.44.6 the people in a chat folder (e.g. «مدرسون») with their last messages: only reads
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    want = (req.query.get("title") or "").strip(); lim = max(1, min(int(req.query.get("limit") or 30), 100))
    res = await c(functions.messages.GetDialogFiltersRequest())
    fl = getattr(res, "filters", res) or []
    def title_of(f):
        t = getattr(f, "title", "")
        return (getattr(t, "text", None) or t or "").strip()
    titles = [title_of(f) for f in fl if title_of(f)]
    f = next((f for f in fl if title_of(f) == want), None)
    if f is None:
        return ok(found=False, titles=titles, chats=[])
    me = await c.get_me()
    out = []
    for peer in list(getattr(f, "pinned_peers", []) or []) + list(getattr(f, "include_peers", []) or []):
        try:
            e = await c.get_entity(peer)
            if not isinstance(e, types.User) or getattr(e, "bot", False) or e.id == me.id:
                continue
            msgs = []
            for m in await c.get_messages(e, limit=lim):
                msgs.append({"id": m.id, "out": 1 if m.out else 0, "text": m.message or "", "media": type(m.media).__name__ if m.media else None, "at": int(m.date.timestamp() * 1000)})
            out.append({"user_id": e.id, "username": getattr(e, "username", None), "phone": getattr(e, "phone", None),
                        "name": " ".join(x for x in [getattr(e, "first_name", None), getattr(e, "last_name", None)] if x), "msgs": msgs})
            await asyncio.sleep(0.4)
        except errors.FloodWaitError as fw:
            await asyncio.sleep(min(fw.seconds, 30) + 1)
        except Exception:
            traceback.print_exc()
    return ok(found=True, titles=titles, chats=out)


async def channel_dms(req):  # v2.44.6 «Direct Messages» of the channels this account runs: only reads (needs a Telethon that knows them)
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    after = int(req.query.get("after") or 0); out = []; seen = 0; supported = hasattr(types.Channel, "__init__") and "linked_monoforum_id" in types.Channel.__init__.__code__.co_varnames
    if not supported:
        return ok(supported=False, channels=0, msgs=[])
    async for d in c.iter_dialogs():
        e = d.entity
        if not isinstance(e, types.Channel) or not getattr(e, "broadcast", False):
            continue
        mid = getattr(e, "linked_monoforum_id", None)
        if not mid:
            continue
        try:
            mf = await c.get_entity(types.PeerChannel(mid)); seen += 1
            for m in await c.get_messages(mf, limit=200):
                at = int(m.date.timestamp() * 1000)
                if at <= after or m.out:
                    continue
                sp = getattr(m, "saved_peer_id", None) or m.from_id
                uid = getattr(sp, "user_id", None)
                if not uid:
                    continue
                out.append({"channel": getattr(e, "title", ""), "msg_id": m.id, "user_id": uid, "text": m.message or "", "media": type(m.media).__name__ if m.media else None, "at": at})
        except Exception:
            traceback.print_exc()
    return ok(supported=True, channels=seen, msgs=out)


async def inbox(req):
    acc = acc_of(req.query.get("acc")); after = int(req.query.get("after") or 0)
    rows = db.execute("SELECT id,msg_id,user_id,username,phone,name,text,media,at,out FROM inbox WHERE acc=? AND id>? ORDER BY id LIMIT 200", (acc, after)).fetchall()
    db.execute("DELETE FROM inbox WHERE at<?", (int(time.time() * 1000) - 30 * 86400000,)); db.commit()
    return ok(rows=[dict(zip(["id", "msg_id", "user_id", "username", "phone", "name", "text", "media", "at", "out"], r)) for r in rows])


async def startup(app):
    for f in os.listdir(DATA):
        if f.endswith(".session"):
            try:
                await client_for(f[:-8])
            except Exception:
                traceback.print_exc()


app = web.Application(middlewares=[guard], client_max_size=4 * 1024 * 1024)
app.add_routes([web.get("/healthz", healthz), web.get("/status", status), web.post("/login/start", login_start), web.post("/login/code", login_code),
                web.post("/login/password", login_password), web.post("/logout", logout), web.post("/send", send), web.post("/reply", reply),
                web.post("/channel/create", channel_create), web.post("/channel/post", channel_post), web.post("/folder", folder), web.get("/inbox", inbox), web.post("/stats", msg_stats),
                web.post("/sendfile", send_file), web.post("/typing", typing), web.get("/folder/chats", folder_chats), web.get("/channel/dms", channel_dms)])
app.on_startup.append(startup)

if __name__ == "__main__":
    web.run_app(app, host="0.0.0.0", port=8790)
