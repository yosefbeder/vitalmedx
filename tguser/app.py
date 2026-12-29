"""v2.40 the academy's own Telegram account (a real user account, not a bot), driven by the team server.
Used for: private channels per module inside a «Nerdio» folder, and talking to students (late installments,
students who didn't renew, customer service). One session per academy (acc = "a<academy id>").
Only the team server talks to it (inside the Docker network, with a shared key). It never logs phone numbers.
"""
import asyncio, hashlib, json, os, random, re, sqlite3, time, traceback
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
    u = None
    if b.get("user_id"):  # v2.47 a student linked to his chat: by his Telegram id (no username or phone needed)
        try:
            u = await c.get_input_entity(int(b.get("user_id")))
        except (ValueError, TypeError):
            u = None
    try:
        if not u and b.get("to"):
            u = await resolve(c, b.get("to"), b.get("name"))
    except (ValueError, errors.UsernameNotOccupiedError, errors.UsernameInvalidError):
        u = None
    if not u:
        return bad("not_found", "no Telegram account for this username/phone", 404)
    try:
        m = await c.send_message(u, str(b.get("text") or "")[:4000])
    except (errors.UserPrivacyRestrictedError, errors.UserIsBlockedError, errors.InputUserDeactivatedError) as e:
        return bad("privacy", type(e).__name__, 403)
    return ok(user_id=getattr(u, "id", None) or getattr(u, "user_id", None), username=getattr(u, "username", None), msg_id=m.id)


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


# ---------------- v2.50 «📢 قنوات التفاعل»: the academy account joins a channel the owner added, reacts on its new posts ----------------
def _inv_hash(link):
    m = re.search(r"(?:t\.me/\+|t\.me/joinchat/|telegram\.me/joinchat/|^\+)([A-Za-z0-9_-]{10,})", link)
    return m.group(1) if m else None


def _rpc(ex):
    """the error's Telegram name (USER_ALREADY_PARTICIPANT …) and class name, whatever Telethon version"""
    return ((getattr(ex, "message", "") or "") + " " + type(ex).__name__).upper()


def _ch_out(e):
    return {"chat_id": e.id, "title": getattr(e, "title", "") or "", "username": getattr(e, "username", None), "broadcast": bool(getattr(e, "broadcast", False))}


async def channel_join(req):
    """join a channel by its link (public @name / t.me/name, or a private invite t.me/+hash); already in → just its details"""
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    link = str(b.get("link") or "").strip()
    h = _inv_hash(link)
    if h:
        try:
            r = await c(functions.messages.ImportChatInviteRequest(h))
            chats = getattr(r, "chats", None) or []
            if not chats:
                return bad("join", "joined, but no channel came back", 500)
            return ok(joined=True, **_ch_out(chats[0]))
        except errors.FloodWaitError:
            raise
        except errors.RPCError as ex:
            k = _rpc(ex)
            if "ALREADY_PARTICIPANT" in k or "USERALREADYPARTICIPANT" in k:
                r = await c(functions.messages.CheckChatInviteRequest(h))
                ch = getattr(r, "chat", None)
                if not ch:
                    return bad("join", "already in, but the channel wasn't found", 404)
                return ok(joined=False, **_ch_out(ch))
            if "INVITE_REQUEST_SENT" in k or "INVITEREQUESTSENT" in k:
                return bad("requested", "the channel approves new members: the join request was sent", 409)
            if "INVITE_HASH" in k or "INVITEHASH" in k:
                return bad("invite", "the invite link expired or is wrong", 404)
            raise
    name = re.sub(r"^(https?://)?(t\.me/|telegram\.me/)?@?", "", link).split("/")[0].split("?")[0]
    if not re.match(r"^[A-Za-z][A-Za-z0-9_]{3,}$", name):
        return bad("link", "not a channel link", 400)
    try:
        e = await c.get_entity(name)
    except Exception as ex:
        return bad("link", type(ex).__name__, 404)
    if not isinstance(e, types.Channel):
        return bad("link", "not a channel", 400)
    joined = False
    if getattr(e, "left", False):
        await c(functions.channels.JoinChannelRequest(e)); joined = True
    return ok(joined=joined, **_ch_out(e))


async def channel_info(req):
    """the reactions a channel allows (all / some / none, how many per person) and whether the account has Premium (3 reactions instead of 1)"""
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    e = await c.get_entity(types.PeerChannel(int(req.query.get("chat_id"))))
    full = await c(functions.channels.GetFullChannelRequest(e)); fc = full.full_chat
    ar = getattr(fc, "available_reactions", None); allowed = "all"
    if isinstance(ar, types.ChatReactionsNone) or ar is None:
        allowed = []
    elif isinstance(ar, types.ChatReactionsSome):
        allowed = [x.emoticon for x in ar.reactions if isinstance(x, types.ReactionEmoji)]
    me = await c.get_me()
    return ok(allowed=allowed, limit=getattr(fc, "reactions_limit", None), premium=bool(getattr(me, "premium", False)), members=getattr(fc, "participants_count", None), **_ch_out(e))


async def channel_posts(req):
    """a channel's posts after an id (or its newest N): text, when, views, forwards, reactions, and the reactions the account already put"""
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    e = await c.get_entity(types.PeerChannel(int(req.query.get("chat_id"))))
    after = int(req.query.get("after") or 0); lim = max(1, min(int(req.query.get("limit") or 30), 200))
    out = []
    async for m in c.iter_messages(e, limit=lim, min_id=after):
        if getattr(m, "action", None):
            continue
        reacts, mine = 0, []
        try:
            for r in (m.reactions.results if m.reactions else []):
                reacts += r.count
                if getattr(r, "chosen_order", None) is not None and isinstance(r.reaction, types.ReactionEmoji):
                    mine.append(r.reaction.emoticon)
        except Exception:
            pass
        out.append({"id": m.id, "text": (m.message or "")[:800], "media": _media(m), "at": int(m.date.timestamp() * 1000), "views": m.views or 0, "forwards": m.forwards or 0,
                    "reactions": reacts, "mine": mine, "album": m.grouped_id or None})
    out.reverse()
    return ok(posts=out)


async def react(req):
    """put the account's reactions on a post (1, or up to 3 with Premium); fewer when the channel refuses some"""
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    e = await c.get_entity(types.PeerChannel(int(b.get("chat_id"))))
    ems = [str(x) for x in (b.get("emojis") or []) if str(x).strip()][:3]
    if not ems:
        return bad("emoji", "no reaction", 400)
    while ems:
        try:
            await c(functions.messages.SendReactionRequest(peer=e, msg_id=int(b.get("msg_id")), reaction=[types.ReactionEmoji(emoticon=x) for x in ems], big=False, add_to_recent=False))
            return ok(put=ems)
        except errors.FloodWaitError:
            raise
        except errors.RPCError as ex:
            k = _rpc(ex)
            if "MESSAGE_ID_INVALID" in k or "MESSAGEIDINVALID" in k:
                return bad("msg", "the post isn't there", 404)
            if "REACTION" in k:
                ems = ems[:-1]
                continue
            raise
    return bad("emoji", "the channel refused these reactions", 400)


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


def _name_of(e):
    return " ".join(x for x in [getattr(e, "first_name", None), getattr(e, "last_name", None)] if x) or getattr(e, "title", None) or ""


def _media(m):
    # v2.47.2 a sticker says «got it» (no answer needed); any other file or photo may need one
    if getattr(m, "sticker", None):
        return "sticker"
    return type(m.media).__name__ if m.media else None


async def dialogs(req):
    """v2.47 every private chat with a person (not bots, not the account itself): who and when. Only reads, marks nothing as read."""
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    lim = max(1, min(int(req.query.get("limit") or 4000), 6000))
    me = await c.get_me(); out = []; groups = []
    async for d in c.iter_dialogs(limit=lim):
        e = d.entity
        try:
            last_at = int(d.date.timestamp() * 1000) if d.date else None
            if isinstance(e, types.User):
                if getattr(e, "bot", False) or e.id == me.id or e.id in (777000, 42777) or getattr(e, "support", False):
                    continue
                m = d.message
                out.append({"user_id": e.id, "name": _name_of(e), "username": getattr(e, "username", None), "phone": getattr(e, "phone", None),
                            "contact": bool(getattr(e, "contact", False)), "top_id": d.message.id if d.message else 0, "last_at": last_at,
                            "last_out": 1 if (m and m.out) else 0, "unread": d.unread_count or 0})
            elif isinstance(e, (types.Chat, types.Channel)):
                groups.append({"chat_id": d.id, "title": getattr(e, "title", ""), "type": "channel" if getattr(e, "broadcast", False) else "group",
                               "members": getattr(e, "participants_count", None), "top_id": d.message.id if d.message else 0, "last_at": last_at,
                               "username": getattr(e, "username", None), "admin": bool(getattr(e, "admin_rights", None) or getattr(e, "creator", False))})
        except Exception:
            traceback.print_exc()
    return ok(chats=out, groups=groups)


async def recent(req):
    """v2.50 the newest private chats with their last message (who, what, when, unread), to read the account without opening Telegram.
    Only reads: nothing is marked as read."""
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    lim = max(1, min(int(req.query.get("limit") or 40), 200)); unread_only = req.query.get("unread") == "1"
    me = await c.get_me(); out = []; seen = 0
    async for d in c.iter_dialogs(limit=lim * 4 if unread_only else lim + 20):
        seen += 1
        e = d.entity
        try:
            if not isinstance(e, types.User) or getattr(e, "bot", False) or e.id == me.id or e.id in (777000, 42777) or getattr(e, "support", False):
                continue
            if unread_only and not d.unread_count:
                continue
            m = d.message
            out.append({"user_id": e.id, "name": _name_of(e), "username": getattr(e, "username", None), "contact": bool(getattr(e, "contact", False)),
                        "last_at": int(d.date.timestamp() * 1000) if d.date else None, "last_out": 1 if (m and m.out) else 0,
                        "text": ((m.message or "") if m else "")[:300], "media": _media(m) if m else None, "unread": d.unread_count or 0,
                        "read_out": 1 if (m and m.out and getattr(d.dialog, "read_outbox_max_id", 0) >= m.id) else 0})
        except Exception:
            traceback.print_exc()
        if len(out) >= lim:
            break
    return ok(chats=out)


async def history(req):
    """v2.47 the messages of one private chat (both ways) after a message id, oldest first. Only reads: nothing is marked as read."""
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    uid = int(req.query.get("user_id")); after = int(req.query.get("after") or 0); lim = max(1, min(int(req.query.get("limit") or 400), 1000))
    last = int(req.query.get("last") or 0)  # v2.47 the newest N messages (the student's file), still oldest first
    try:
        ent = await c.get_input_entity(uid)
    except Exception:
        return bad("peer", "unknown chat", 404)
    out = []
    it = c.iter_messages(ent, limit=min(last, 500)) if last else c.iter_messages(ent, min_id=after, limit=lim, reverse=True)
    async for m in it:
        if getattr(m, "action", None):
            continue
        out.append({"id": m.id, "out": 1 if m.out else 0, "text": (m.message or "")[:4000], "media": _media(m), "at": int(m.date.timestamp() * 1000)})
    first_at = None
    if last:
        out.reverse()
        if req.query.get("first"):  # v2.47 when the chat started (its very first message), for a chat read the first time from its newest messages
            async for m in c.iter_messages(ent, limit=1, reverse=True):
                first_at = int(m.date.timestamp() * 1000)
    return ok(msgs=out, first_at=first_at)


async def chat_stats(req):
    """v2.47 a group or channel: members now, and how many messages / different senders per day (last N days). Only reads."""
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    cid = int(req.query.get("chat_id")); days = max(1, min(int(req.query.get("days") or 30), 120))
    try:
        ent = await c.get_entity(cid)
    except Exception:
        return bad("chat", "unknown chat", 404)
    members = getattr(ent, "participants_count", None)
    try:
        if isinstance(ent, types.Channel):
            full = await c(functions.channels.GetFullChannelRequest(ent)); members = getattr(full.full_chat, "participants_count", members)
        else:
            full = await c(functions.messages.GetFullChatRequest(ent.id)); members = len(getattr(getattr(full.full_chat, "participants", None), "participants", []) or []) or members
    except Exception:
        pass
    since = time.time() - days * 86400; per = {}; views = {}
    async for m in c.iter_messages(ent, limit=5000):
        t = m.date.timestamp()
        if t < since:
            break
        if getattr(m, "action", None):
            continue
        day = time.strftime("%Y-%m-%d", time.gmtime(t + 3 * 3600))
        d = per.setdefault(day, {"msgs": 0, "senders": set(), "views": 0})
        d["msgs"] += 1; d["views"] += (m.views or 0)
        sid = getattr(m.from_id, "user_id", None) if m.from_id else None
        if sid:
            d["senders"].add(sid)
    return ok(members=members, days=[{"day": k, "msgs": v["msgs"], "senders": len(v["senders"]), "views": v["views"]} for k, v in sorted(per.items())])


async def members(req):
    """v2.48 the people in a group / channel (their Telegram id, name, username): only reads. A channel needs the account to be its admin."""
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    cid = int(req.query.get("chat_id")); limit = max(1, min(int(req.query.get("limit") or 5000), 10000))
    try:
        ent = await c.get_entity(cid)
    except Exception:
        return bad("chat", "unknown chat", 404)
    out = []
    try:
        async for u in c.iter_participants(ent, limit=limit):
            if getattr(u, "bot", False) or getattr(u, "deleted", False):
                continue
            out.append({"id": u.id, "name": (" ".join(x for x in [u.first_name or "", u.last_name or ""] if x)).strip(), "username": u.username or None,
                        "contact": bool(getattr(u, "contact", False)), "phone": u.phone if getattr(u, "contact", False) and u.phone else None})
    except errors.ChatAdminRequiredError:
        return bad("admin", "the account isn't an admin of this channel", 403)
    except errors.FloodWaitError as e:
        return bad("flood", "flood wait", 429, wait=e.seconds)
    except Exception as e:
        return bad("error", str(e)[:200], 400)
    return ok(members=out, n=len(out))


async def contact_name(req):
    """v2.47 the name the academy account shows for a person (e.g. «KF226-014 محمد»): only this account sees it, the person doesn't.
    By user id (someone who wrote to us) or by phone (someone who shared his number with the registration bot)."""
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    first = str(b.get("first_name") or "").strip()[:64]; last = str(b.get("last_name") or "").strip()[:64]
    if not first:
        return bad("name", "empty name")
    uid = b.get("user_id"); phone = str(b.get("phone") or "").strip()
    try:
        if uid:
            ent = await c.get_input_entity(int(uid))
            await c(functions.contacts.AddContactRequest(id=ent, first_name=first, last_name=last, phone="", add_phone_privacy_exception=False))
            return ok(user_id=int(uid))
    except (ValueError, TypeError):
        if not phone:
            return bad("peer", "unknown person", 404)
    if phone:
        ph = "+" + phone.lstrip("+").replace(" ", "")
        r = await c(functions.contacts.ImportContactsRequest([types.InputPhoneContact(client_id=random.randint(1, 2**31), phone=ph, first_name=first, last_name=last)]))
        if not r.users:
            # v2.47.1 a number with no Telegram (or hidden): not left in the account's contacts
            try:
                await c(functions.contacts.DeleteByPhonesRequest(phones=[ph]))
            except Exception:
                pass
            return bad("not_found", "no Telegram account for this phone", 404)
        uid0 = r.users[0].id
        if b.get("keep") is False:
            # v2.47.3 only to know whose number it is (an Egyptian number): not left in the account's contacts
            try:
                await c(functions.contacts.DeleteContactsRequest(id=[types.InputUser(r.users[0].id, r.users[0].access_hash)]))
            except Exception:
                pass
        return ok(user_id=uid0)
    return bad("peer", "unknown person", 404)


async def contacts_list(req):
    """v2.47.3 the academy account's contacts: id, the name it saved, the number (when Telegram shows it), username. Read only."""
    acc = acc_of(req.query.get("acc")); c = await authorized(acc)
    r = await c(functions.contacts.GetContactsRequest(hash=0))
    out = []
    for u in getattr(r, "users", []) or []:
        if getattr(u, "bot", False) or getattr(u, "deleted", False):
            continue
        out.append({"user_id": u.id, "first_name": u.first_name or "", "last_name": u.last_name or "", "phone": u.phone or None, "username": u.username or None})
    return ok(contacts=out)


async def contacts_drop(req):
    """v2.47.3 people taken out of the account's contacts (their chats stay), and kept from seeing the account's stories
    («إخفاء قصصي عن»). Nothing is sent to them. A few at a time; Telegram's «wait» stops it."""
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    ids = [int(x) for x in (b.get("user_ids") or [])][:100]; done = []; failed = []
    for uid in ids:
        try:
            ent = await c.get_input_entity(uid)
            if b.get("stories", True):
                try:
                    await c(functions.contacts.BlockRequest(id=ent, my_stories_from=True))  # the stories list only, NOT a block
                except errors.FloodWaitError:
                    raise
                except Exception as e:
                    failed.append({"user_id": uid, "step": "stories", "error": str(e)[:120]})
            if b.get("delete", True):
                await c(functions.contacts.DeleteContactsRequest(id=[ent]))
            done.append(uid)
        except errors.FloodWaitError as e:
            # Telegram says wait: what's done so far is reported, the rest waits
            return ok(done=done, failed=failed, wait=int(getattr(e, "seconds", 0) or 3600))
        except Exception as e:
            failed.append({"user_id": uid, "step": "delete", "error": str(e)[:120]})
        await asyncio.sleep(float(b.get("gap") or 1.5))
    return ok(done=done, failed=failed)


async def inbox(req):
    acc = acc_of(req.query.get("acc")); after = int(req.query.get("after") or 0)
    rows = db.execute("SELECT id,msg_id,user_id,username,phone,name,text,media,at,out FROM inbox WHERE acc=? AND id>? ORDER BY id LIMIT 200", (acc, after)).fetchall()
    db.execute("DELETE FROM inbox WHERE at<?", (int(time.time() * 1000) - 30 * 86400000,)); db.commit()
    return ok(rows=[dict(zip(["id", "msg_id", "user_id", "username", "phone", "name", "text", "media", "at", "out"], r)) for r in rows])


async def seen(req):
    """v2.50 the students' campaigns: the last of our messages each person read, and whether his «last seen» is hidden from the account
    (that's how a block looks from our side). Only reads: nothing is marked as read."""
    b = await req.json(); acc = acc_of(b.get("acc")); c = await authorized(acc)
    out = {}; peers = []
    for x in (b.get("user_ids") or [])[:100]:
        try:
            uid = int(x); peers.append((uid, await c.get_input_entity(uid)))
        except Exception:
            pass
    for i in range(0, len(peers), 50):
        chunk = peers[i:i + 50]
        try:
            r = await c(functions.messages.GetPeerDialogsRequest(peers=[types.InputDialogPeer(p) for _, p in chunk]))
        except Exception:
            traceback.print_exc(); continue
        users = {u.id: u for u in r.users}
        tops = {}  # v2.50.2 each chat's newest message: who wrote it and when (did he answer after our message?)
        for m in (r.messages or []):
            mp = getattr(getattr(m, "peer_id", None), "user_id", None)
            if mp is not None:
                tops[(mp, m.id)] = m
        for d in r.dialogs:
            pid = getattr(d.peer, "user_id", None)
            if pid is None:
                continue
            u = users.get(pid); st = getattr(u, "status", None) if u else None
            tm = tops.get((pid, d.top_message))
            out[str(pid)] = {"read_out": d.read_outbox_max_id or 0, "hidden": st is None or isinstance(st, types.UserStatusEmpty),
                             "top": d.top_message or 0, "top_out": (1 if getattr(tm, "out", False) else 0) if tm is not None else None,
                             "top_at": int(tm.date.timestamp() * 1000) if tm is not None and getattr(tm, "date", None) else None,
                             "top_text": (getattr(tm, "message", None) or "")[:1000] if tm is not None else ""}
    return ok(seen=out)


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
                web.post("/sendfile", send_file), web.post("/typing", typing), web.get("/folder/chats", folder_chats), web.get("/channel/dms", channel_dms),
                web.get("/dialogs", dialogs), web.get("/history", history), web.get("/chat/stats", chat_stats), web.get("/members", members), web.post("/contact/name", contact_name), web.get("/contacts", contacts_list), web.post("/contacts/drop", contacts_drop), web.post("/seen", seen), web.get("/recent", recent), web.post("/channel/join", channel_join), web.get("/channel/info", channel_info), web.get("/channel/posts", channel_posts), web.post("/react", react)])
app.on_startup.append(startup)

if __name__ == "__main__":
    web.run_app(app, host="0.0.0.0", port=8790)
