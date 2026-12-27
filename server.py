import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
import messaging
import operations
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from http.cookies import SimpleCookie
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PREVIEW = __name__ == "__main__" and sys.argv[1:] == ["--preview"]
TRIAL = __name__ == "__main__" and sys.argv[1:] == ["--trial"]
RAZOR_TEST = __name__ == "__main__" and sys.argv[1:] == ["--razorpay-test"]
DB = ROOT / ("razor-test.sqlite" if RAZOR_TEST else "trial.sqlite" if TRIAL else "business.sqlite")
COOKIE = "razor_test_sid" if RAZOR_TEST else "trial_sid" if TRIAL else "sid"
PORT = 8754 if RAZOR_TEST else 8753 if TRIAL else 8752 if PREVIEW else 8751
LOCAL_URL = f"http://127.0.0.1:{PORT}"
ORIGIN = LOCAL_URL if PREVIEW or TRIAL or RAZOR_TEST else os.getenv("APP_ORIGIN", LOCAL_URL).rstrip("/")
SECURE = ORIGIN.startswith("https://")
if not SECURE and ORIGIN != LOCAL_URL:
    raise ValueError("Use HTTPS for deployment")
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


def connect():
    db = sqlite3.connect(DB, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def init():
    db = connect()
    db.executescript("""
    CREATE TABLE IF NOT EXISTS users(
      email TEXT PRIMARY KEY, salt BLOB, digest BLOB, business TEXT,
      billing TEXT UNIQUE, plan TEXT DEFAULT 'Free', expires REAL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sessions(
      token TEXT PRIMARY KEY, email TEXT REFERENCES users ON DELETE CASCADE, expires REAL);
    CREATE TABLE IF NOT EXISTS staff(
      email TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      owner TEXT REFERENCES users ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS invites(
      email TEXT PRIMARY KEY, owner TEXT REFERENCES users ON DELETE CASCADE, expires REAL);
    CREATE TABLE IF NOT EXISTS entries(
      id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT REFERENCES users ON DELETE CASCADE,
      author TEXT, kind TEXT, name TEXT, phone TEXT, detail TEXT, amount INTEGER,
      paid INTEGER, day TEXT, due TEXT, invoice INTEGER REFERENCES entries ON DELETE CASCADE,
      request_id TEXT, UNIQUE(owner, request_id));
    CREATE TABLE IF NOT EXISTS approvals(
      owner TEXT REFERENCES users ON DELETE CASCADE, reference TEXT, payment INTEGER REFERENCES entries ON DELETE CASCADE,
      PRIMARY KEY(owner,reference));
    CREATE TABLE IF NOT EXISTS optins(
      invoice INTEGER PRIMARY KEY REFERENCES entries ON DELETE CASCADE, consent_at REAL NOT NULL, live INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS notices(
      invoice INTEGER REFERENCES entries ON DELETE CASCADE, kind TEXT, scheduled TEXT, status TEXT,
      PRIMARY KEY(invoice,kind));
    CREATE TABLE IF NOT EXISTS branches(
      id INTEGER PRIMARY KEY, owner TEXT REFERENCES users ON DELETE CASCADE,
      name TEXT COLLATE NOCASE, UNIQUE(owner,name));
    CREATE TABLE IF NOT EXISTS products(
      id INTEGER PRIMARY KEY, owner TEXT REFERENCES users ON DELETE CASCADE, branch INTEGER,
      name TEXT COLLATE NOCASE, stock INTEGER, minimum INTEGER, UNIQUE(owner,branch,name));
    CREATE TABLE IF NOT EXISTS recurring(
      id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT REFERENCES users ON DELETE CASCADE,
      branch INTEGER, name TEXT, amount INTEGER, next_day TEXT, anchor INTEGER, UNIQUE(owner,branch,name));
    CREATE TABLE IF NOT EXISTS sale_info(
      invoice INTEGER PRIMARY KEY REFERENCES entries ON DELETE CASCADE,
      product TEXT, quantity INTEGER, rate INTEGER, tax INTEGER, tax_mode TEXT,
      gstin TEXT, hsn TEXT, supplier TEXT, buyer TEXT, place TEXT);
    """)
    if RAZOR_TEST:
        db.execute("""CREATE TABLE IF NOT EXISTS checkout(
            email TEXT PRIMARY KEY REFERENCES users ON DELETE CASCADE,
            level TEXT NOT NULL, subscription TEXT UNIQUE NOT NULL, plan_id TEXT NOT NULL)""")
    if "branch" not in {r["name"] for r in db.execute("PRAGMA table_info(entries)")}:
        db.execute("ALTER TABLE entries ADD COLUMN branch INTEGER NOT NULL DEFAULT 0")
    db.close()


class Problem(Exception):
    def __init__(self, message, status=400):
        self.status = status
        super().__init__(message)


def text(data, key, limit=100, optional=False):
    value = data.get(key, "")
    if not isinstance(value, str) or len(value) > limit or (not optional and not value.strip()):
        raise Problem("Check " + key)
    return value.strip()


def email_of(data):
    email = text(data, "email", 254).lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise Problem("Enter a valid email")
    return email


def money(data, key):
    value = text(data, key, 13)
    if not re.fullmatch(r"\d{1,10}(\.\d{1,2})?", value):
        raise Problem("Enter rupees with up to two decimal places")
    whole, _, fraction = value.partition(".")
    return int(whole) * 100 + int(fraction.ljust(2, "0"))


def plan(user):
    return user["plan"] if user["expires"] > time.time() else "Free"


def razor_request(path, payload=None):
    key = os.getenv("RZP_TEST_KEY_ID", "")
    secret = os.getenv("RZP_TEST_KEY_SECRET")
    if not RAZOR_TEST or not re.fullmatch(r"rzp_test_[A-Za-z0-9]+", key) or not secret:
        raise Problem("Configure Razorpay test keys on the test server only", 503)
    auth = base64.b64encode(f"{key}:{secret}".encode()).decode()
    req = urllib.request.Request("https://api.razorpay.com/v1/" + path,
                                 json.dumps(payload).encode() if payload else None,
                                 {"Authorization": "Basic " + auth, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            result = json.load(response)
    except (OSError, ValueError) as error:
        raise Problem("Razorpay test request failed. Check the test dashboard before retrying.", 503) from error
    if not isinstance(result, dict):
        raise Problem("Unexpected Razorpay response", 502)
    return result


def razor_checkout(db, actor, action, data):
    if not RAZOR_TEST:
        raise Problem("Razorpay sandbox is disabled", 403)
    db.execute("BEGIN IMMEDIATE")
    row = db.execute("SELECT * FROM checkout WHERE email=?", (actor,)).fetchone()
    if action == "razorStart":
        level = text(data, "level")
        price = {"Pro": 29900, "Business": 79900}.get(level)
        if not price:
            raise Problem("Choose Pro or Business")
        if row and row["level"] != level:
            raise Problem("Check your existing test subscription first")
    elif not row:
        raise Problem("Start a test subscription first")
    if row:
        level, plan_id = row["level"], row["plan_id"]
        sub = razor_request("subscriptions/" + row["subscription"])
    else:
        plan_id = os.getenv("RZP_TEST_" + level.upper() + "_PLAN", "")
        if not re.fullmatch(r"plan_[A-Za-z0-9]+", plan_id):
            raise Problem("Configure the Razorpay test plan for " + level, 503)
        config = razor_request("plans/" + plan_id)
        item = config.get("item")
        if (config.get("id") != plan_id or config.get("period") != "monthly" or config.get("interval") != 1
                or not isinstance(item, dict) or item.get("currency") != "INR" or item.get("amount") != price):
            raise Problem("Razorpay test plan price or monthly interval does not match")
        sub = razor_request("subscriptions", {"plan_id": plan_id, "quantity": 1,
                                             "total_count": 12, "customer_notify": False})
    identifier = sub.get("id")
    if (not isinstance(identifier, str) or not re.fullmatch(r"sub_[A-Za-z0-9]+", identifier)
            or sub.get("plan_id") != plan_id or (row and identifier != row["subscription"])):
        raise Problem("Razorpay subscription could not be verified", 502)
    if not row:
        db.execute("INSERT INTO checkout VALUES(?,?,?,?)", (actor, level, identifier, plan_id))
    status = sub.get("status")
    expiry = sub.get("current_end")
    if (status == "active" and type(sub.get("paid_count")) is int and sub["paid_count"] > 0
            and type(expiry) is int and expiry > time.time()):
        db.execute("UPDATE users SET plan=?,expires=? WHERE email=?", (level, expiry, actor))
        return {"active": level}
    if status in ("expired", "cancelled", "completed"):
        db.execute("DELETE FROM checkout WHERE email=?", (actor,))
        db.execute("UPDATE users SET plan='Free',expires=0 WHERE email=?", (actor,))
        return {"message": "Test subscription ended. Choose a plan to start again."}
    link = sub.get("short_url")
    if status == "created" and isinstance(link, str) and re.fullmatch(r"https://rzp\.io/[A-Za-z0-9/_-]+", link):
        return {"url": link}
    return {"message": "No active paid cycle confirmed. Check your Razorpay test dashboard."}


def refresh(billing):
    key = os.getenv("RC_SECRET")
    if not key:
        raise Problem("Play subscriptions are not configured", 503)
    req = urllib.request.Request("https://api.revenuecat.com/v1/subscribers/" + billing,
                                 headers={"Authorization": "Bearer " + key})
    try:
        with urllib.request.urlopen(req, timeout=10) as response:
            subscriber = json.load(response)["subscriber"]
        for level in ("Business", "Pro"):
            item = subscriber["entitlements"].get(level.lower())
            if not item:
                continue
            sub = subscriber["subscriptions"][item["product_identifier"]]
            if sub["store"] != "play_store" or (SECURE and sub["is_sandbox"] and
                                                os.getenv("ALLOW_TEST_PURCHASES") != "1"):
                continue
            expiry = dt.datetime.fromisoformat(item["expires_date"]).timestamp()
            if expiry > time.time():
                return level, expiry
        return "Free", 0
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise Problem("Subscription verification unavailable", 503) from error


def add_entry(db, data, owner, actor, today, branch=0):
    kind = text(data, "kind")
    rid = text(data, "requestId")
    existing = db.execute("SELECT id FROM entries WHERE owner=? AND request_id=?", (owner, rid)).fetchone()
    if existing:
        return None
    amount = money(data, "amount")
    if not amount:
        raise Problem("Amount must be positive")
    paid, invoice, due, phone = 0, None, "", ""
    detail = text(data, "detail", 200, True)
    if kind == "payment":
        if owner != actor:
            raise Problem("Only the business owner can record payments", 403)
        invoice = data.get("invoice")
        if type(invoice) != int or not 0 < invoice < 2**63:
            raise Problem("Invalid invoice")
        sale = db.execute("SELECT * FROM entries WHERE id=? AND owner=? AND kind='sale' AND branch=?",
                          (invoice, owner, branch)).fetchone()
        if not sale:
            raise Problem("Invalid invoice")
        if amount > sale["amount"] - sale["paid"]:
            raise Problem("The amount should not be high than the outstanding amount, Please enter it correctly", 409)
        name = sale["name"]
        db.execute("UPDATE entries SET paid=paid+? WHERE id=?", (amount, invoice))
    elif kind in ("sale", "expense"):
        name = text(data, "name")
        if kind == "sale":
            paid = money(data, "paid")
            if paid and owner != actor:
                raise Problem("Only the owner can confirm money received", 403)
            if paid > amount:
                raise Problem("Received more than sale amount")
            phone = text(data, "phone", 15, True)
            if phone and not re.fullmatch(r"[1-9][0-9]{7,14}", phone):
                raise Problem("Include country code, digits only")
            if paid < amount:
                try:
                    due = dt.date.fromisoformat(text(data, "due")).isoformat()
                except ValueError as error:
                    raise Problem("Invalid due date") from error
    else:
        raise Problem("Unknown entry type")
    saved = db.execute("""INSERT INTO entries(owner,author,kind,name,phone,detail,amount,paid,day,due,invoice,request_id,branch)
                  VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)""",
               (owner, actor, kind, name, phone, detail, amount, paid, today, due, invoice, rid, branch))
    if kind == "sale" and (data.get("product") or data.get("rate")):
        sale_info(db, data, owner, branch, saved.lastrowid, amount)
    if kind == "payment":
        messaging.schedule(db, invoice, today)
    return saved.lastrowid


def units(data, key, minimum=1):
    value = text(data, key, 8)
    if not re.fullmatch(r"[0-9]+", value) or int(value) < minimum:
        raise Problem(f"Check {key}: enter a whole number of at least {minimum}")
    return int(value)


def sale_info(db, data, owner, branch, invoice, amount):
    product, quantity = "", 0
    if data.get("product"):
        sku = units(data, "product")
        quantity = units(data, "quantity")
        updated = db.execute("""UPDATE products SET stock=stock-?
                WHERE id=? AND owner=? AND branch=? AND stock>=?""", (quantity, sku, owner, branch, quantity))
        if not updated.rowcount:
            raise Problem("Insufficient stock in this shop. Refresh inventory before selling.")
        product = db.execute("SELECT name FROM products WHERE id=?", (sku,)).fetchone()[0]
    rate, tax, mode, gstin, hsn, supplier, buyer, place = 0, 0, "", "", "", "", "", ""
    if data.get("rate"):
        rate = units(data, "rate")
        mode = text(data, "taxMode")
        gstin = text(data, "gstin", 15).upper()
        hsn = text(data, "hsn", 8)
        supplier = text(data, "supplier", 200)
        buyer = text(data, "buyer", 200)
        place = text(data, "place")
        if rate not in (3, 5, 12, 18, 28, 40) or mode not in ("IGST", "CGST + SGST"):
            raise Problem("Choose a supported GST rate and supply type")
        if not re.fullmatch(r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]", gstin) or not re.fullmatch(r"\d{4}|\d{6}|\d{8}", hsn):
            raise Problem("Check GSTIN and HSN/SAC format")
        tax = (amount*rate + (100+rate)//2)//(100+rate)
    db.execute("INSERT INTO sale_info VALUES(?,?,?,?,?,?,?,?,?,?,?)",
               (invoice, product, quantity, rate, tax, mode, gstin, hsn, supplier, buyer, place))


def manage(db, action, data, owner, branch, today):
    if action == "restock":
        changed = db.execute("UPDATE products SET stock=stock+? WHERE owner=? AND branch=? AND id=?",
                             (units(data, "quantity"), owner, branch, units(data, "product")))
        if not changed.rowcount:
            raise Problem("Select an item in this shop")
        return
    if action == "stopRecurring":
        changed = db.execute("DELETE FROM recurring WHERE id=? AND owner=? AND branch=?",
                             (units(data, "id"), owner, branch))
        if not changed.rowcount:
            raise Problem("Schedule not found")
        return
    name = text(data, "name", 70)
    try:
        if action == "branch":
            if name.casefold() == "main shop":
                raise Problem("Main shop already exists")
            db.execute("INSERT INTO branches(owner,name) VALUES(?,?)", (owner,name))
        elif action == "product":
            db.execute("INSERT INTO products(owner,branch,name,stock,minimum) VALUES(?,?,?,?,?)",
                       (owner,branch,name,units(data,"stock",0),units(data,"minimum",0)))
        elif action == "recurring":
            cost = money(data, "amount")
            try:
                start = dt.date.fromisoformat(text(data, "start"))
            except ValueError as error:
                raise Problem("Choose a valid start date") from error
            if not cost or start.isoformat() < today or start.year > 9998:
                raise Problem("Choose a positive amount and start today or later")
            db.execute("INSERT INTO recurring(owner,branch,name,amount,next_day,anchor) VALUES(?,?,?,?,?,?)",
                       (owner,branch,name,cost,start.isoformat(),start.day))
    except sqlite3.IntegrityError as error:
        raise Problem("This name is already in use") from error


def api(db, action, data, token):
    now = time.time()
    today = dt.datetime.now(IST).date().isoformat()
    if action in ("register", "login"):
        email = email_of(data)
        password = data.get("password")
        if not isinstance(password, str) or not 10 <= len(password) <= 256:
            raise Problem("Use a password of 10–256 characters")
        row = db.execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        salt = row["salt"] if row else secrets.token_bytes(16)
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 600000)
        if action == "register":
            if row:
                raise Problem("Email already registered")
            db.execute("INSERT INTO users(email,salt,digest,business,billing) VALUES(?,?,?,?,?)",
                       (email, salt, digest, text(data, "business"), secrets.token_hex(24)))
        elif not row or not hmac.compare_digest(row["digest"], digest):
            raise Problem("Invalid email or password")
        new_token = secrets.token_hex(32)
        db.execute("DELETE FROM sessions WHERE expires<=? OR token=?", (now, token))
        db.execute("INSERT INTO sessions VALUES(?,?,?)", (new_token, email, now + 604800))
        return {}, new_token
    user = db.execute("""SELECT users.* FROM sessions JOIN users USING(email)
                         WHERE token=? AND sessions.expires>?""", (token, now)).fetchone()
    if not user:
        raise Problem("Sign in to continue", 401)
    actor = user["email"]
    if action in ("razorStart", "razorCheck"):
        return razor_checkout(db, actor, action, data), None
    if action == "trial":
        if not TRIAL:
            raise Problem("Trials are available only in the local demo", 403)
        level = text(data, "level")
        if level not in ("Pro", "Business"):
            raise Problem("Choose Pro or Business")
        updated = db.execute("""UPDATE users SET plan=?, expires=CASE WHEN expires=0 THEN ? ELSE expires END
                                WHERE email=? AND (expires=0 OR expires>?)""",
                             (level, now + 14*86400, actor, now))
        if not updated.rowcount:
            raise Problem("Local trial has ended", 403)
        return {}, None
    if action == "assistant":
        if plan(user) == "Free":
            raise Problem("Pro or Business subscription required", 403)
        model = os.getenv("LOCAL_MODEL")
        if not model:
            raise Problem("Local AI model not configured", 503)
        question = text(data, "question", 500)
        totals = []
        for row in db.execute("""SELECT substr(day,1,7) AS month,
                    sum(CASE WHEN kind='sale' THEN amount ELSE 0 END) AS sales,
                    sum(coalesce(tax,0)) AS gst,
                    sum(CASE WHEN kind='expense' THEN amount ELSE 0 END) AS expenses,
                    sum(CASE WHEN kind='sale' THEN amount-paid ELSE 0 END) AS outstanding
                    FROM entries LEFT JOIN sale_info ON sale_info.invoice=entries.id
                    WHERE owner=? AND kind IN ('sale','expense')
                    GROUP BY month ORDER BY month DESC LIMIT 12""", (actor,)):
            totals.append(dict(row, net=row["sales"]-row["expenses"]-row["gst"]))
        prompt = (f"Today is {today} IST. Answer briefly in INR. Monthly amounts are integer paise "
                  "(100 paise = 1 INR). Net is sales minus GST and expenses, not cash flow. Outstanding "
                  "is grouped by invoice month. Use only the given facts or draft promotional "
                  "copy as requested. Ledger: " + json.dumps(totals) + "\nRequest: " + question)
        req = urllib.request.Request("http://127.0.0.1:11434/api/generate",
                                     json.dumps(dict(model=model, prompt=prompt, stream=False,
                                                     options={"num_predict": 350})).encode(),
                                     {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=90) as response:
                result = json.load(response)
                answer = result["response"]
                if not isinstance(answer, str) or not answer.strip():
                    raise Problem("Local AI returned no answer", 503)
                return {"answer": answer.strip()}, None
        except (OSError, KeyError, ValueError) as error:
            raise Problem("Local AI unavailable", 503) from error
    if action == "sync":
        if TRIAL or RAZOR_TEST:
            raise Problem("Purchases are disabled in the demo", 403)
        level, expires = refresh(user["billing"])
        db.execute("UPDATE users SET plan=?,expires=? WHERE email=?", (level, expires, actor))
        return {"plan": level}, None
    db.execute("BEGIN IMMEDIATE")
    if action == "logout":
        db.execute("DELETE FROM sessions WHERE token=?", (token,))
        return {}, ""
    if action == "delete":
        db.execute("DELETE FROM invites WHERE email=?", (actor,))
        db.execute("DELETE FROM users WHERE email=?", (actor,))
        return {}, ""
    team = db.execute("SELECT users.* FROM staff JOIN users ON staff.owner=users.email WHERE staff.email=?",
                      (actor,)).fetchone()
    if action == "leave":
        db.execute("DELETE FROM staff WHERE email=?", (actor,))
        return {}, None
    if action == "join":
        invite = db.execute("""SELECT invites.owner FROM invites JOIN users ON users.email=invites.owner
                               WHERE invites.email=? AND invites.expires>? AND users.expires>?
                               AND plan='Business'""", (actor, now, now)).fetchone()
        if team or not invite or text(data, "owner") != invite["owner"]:
            raise Problem("Invitation unavailable")
        db.execute("INSERT INTO staff VALUES(?,?)", (actor, invite["owner"]))
        db.execute("DELETE FROM invites WHERE email=?", (actor,))
        return {}, None
    if action in ("invite", "remove"):
        target = email_of(data)
        if target == actor:
            raise Problem("Choose another account")
        if action == "invite":
            if plan(user) != "Business":
                raise Problem("Business subscription required", 403)
            # Bind invitations to an existing account, not an unclaimed address.
            if not db.execute("SELECT 1 FROM users WHERE email=?", (target,)).fetchone():
                raise Problem("Ask the teammate to register first")
            if db.execute("SELECT 1 FROM staff WHERE email=?", (target,)).fetchone():
                raise Problem("Account already belongs to a team")
            db.execute("DELETE FROM invites WHERE expires<=? OR (owner=? AND email=?)", (now, actor, target))
            if db.execute("SELECT 1 FROM invites WHERE email=?", (target,)).fetchone():
                raise Problem("Account already has a pending invite")
            db.execute("INSERT INTO invites VALUES(?,?,?)", (target, actor, now + 86400))
        else:
            db.execute("DELETE FROM invites WHERE email=? AND owner=?", (target, actor))
            db.execute("DELETE FROM staff WHERE email=? AND owner=?", (target, actor))
        return {}, None
    workspace = user
    if data.get("team"):
        if not team or plan(team) != "Business" or data["team"] != team["email"]:
            raise Problem("Team access unavailable. Switch to personal workspace.", 403)
        workspace = team
    owner = workspace["email"]
    branch = data.get("branch", 0)
    shops = [dict(r) for r in db.execute("SELECT id,name FROM branches WHERE owner=? ORDER BY id", (owner,))]
    if type(branch) != int or (branch and not any(s["id"] == branch for s in shops)):
        raise Problem("Shop not found")
    access = plan(workspace)
    if action in ("product","branch","restock","recurring","stopRecurring"):
        if owner != actor or (action != "stopRecurring" and
               (access == "Free" or (action != "recurring" and access != "Business"))):
            raise Problem("This action requires an eligible business owner", 403)
        manage(db, action, data, owner, branch, today)
        return {}, None
    if branch and action in ("entry","approve") and access != "Business":
        raise Problem("Renew Business to post entries in additional shops", 403)
    if action == "approve":
        if actor != owner or plan(user) == "Free":
            raise Problem("Only a Pro or Business owner can approve matches", 403)
        if data.get("verified") is not True:
            raise Problem("Verify the credit in your payment app first")
        reference = text(data, "reference", 64).upper()
        if not re.fullmatch(r"[A-Z0-9_-]{6,64}", reference):
            raise Problem("Enter a transaction reference of 6–64 letters or digits")
        if db.execute("SELECT 1 FROM approvals WHERE owner=? AND reference=?", (owner, reference)).fetchone():
            raise Problem("That transaction reference was already recorded")
        payment = add_entry(db, dict(kind="payment", requestId=secrets.token_hex(24),
                                     invoice=data.get("invoice"), amount=data.get("amount"),
                                     detail="Payment ref: "+reference), owner, actor, today, branch)
        db.execute("INSERT INTO approvals VALUES(?,?,?)", (owner, reference, payment))
        return {}, None
    if action == "optout":
        if actor != owner or type(data.get("invoice")) != int:
            raise Problem("Owner required", 403)
        sale = db.execute("SELECT phone FROM entries WHERE owner=? AND id=? AND kind='sale'",
                          (owner, data["invoice"])).fetchone()
        if not sale:
            raise Problem("Invoice not found")
        db.execute("DELETE FROM optins WHERE invoice IN (SELECT id FROM entries WHERE owner=? AND phone=?)",
                   (owner, sale["phone"]))
        db.execute("""UPDATE notices SET status='cancelled' WHERE status='pending' AND invoice IN
                   (SELECT id FROM entries WHERE owner=? AND phone=?)""", (owner, sale["phone"]))
        return {}, None
    if action == "entry":
        if (data.get("product") or data.get("rate")) and access != "Business":
            raise Problem("Business subscription required for inventory and GST", 403)
        entry = add_entry(db, data, owner, actor, today, branch)
        if entry is not None and data.get("consent"):
            if actor != owner or plan(user) != "Business" or data["consent"] != "yes":
                raise Problem("Only a Business owner can enable messaging", 403)
            sale = db.execute("SELECT phone FROM entries WHERE id=? AND owner=? AND kind='sale'",
                              (entry, owner)).fetchone()
            if not sale or not sale["phone"]:
                raise Problem("Enter the consenting customer’s WhatsApp number with country code")
            db.execute("INSERT INTO optins VALUES(?,?,?)", (entry, now, SECURE and messaging.enabled(owner)))
            messaging.schedule(db, entry, today)
        return {}, None
    if action not in ("state", "export"):
        raise Problem("Unknown operation", 404)
    if access != "Free":
        operations.post_due(db, owner, today)
    portfolio = [dict(r) for r in db.execute("""SELECT branch,
        sum(CASE WHEN kind='sale' THEN amount ELSE 0 END) AS sales,
        sum(CASE WHEN kind='sale' THEN amount-paid ELSE 0 END) AS outstanding,
        sum(CASE WHEN kind='expense' THEN amount ELSE 0 END) AS expenses,
        sum(coalesce(tax,0)) AS gst FROM entries LEFT JOIN sale_info ON sale_info.invoice=entries.id
        WHERE owner=? GROUP BY branch""", (owner,))] if shops else []
    entries = [dict(r) for r in db.execute("""SELECT id,author,kind,name,phone,detail,amount,paid,day,due,entries.invoice,
                  product,quantity,rate,coalesce(tax,0) tax,tax_mode,gstin,hsn,supplier,buyer,place,
                  EXISTS(SELECT 1 FROM optins WHERE optins.invoice=entries.id) AS consent
                  FROM entries LEFT JOIN sale_info ON sale_info.invoice=entries.id
                  WHERE owner=? AND branch=? ORDER BY day DESC,id DESC""", (owner,branch))]
    if action == "export":
        month = text(data, "month", 7)
        if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month) or access == "Free":
            raise Problem("Choose a valid month with Pro or Business")
        return operations.workbook(entries, month), None
    products = [dict(r) for r in db.execute("SELECT id,name,stock,minimum FROM products WHERE owner=? AND branch=? ORDER BY name",
                                            (owner,branch))]
    schedules = [dict(r) for r in db.execute("SELECT id,name,amount,next_day,anchor FROM recurring WHERE owner=? AND branch=? ORDER BY next_day",
                                             (owner,branch))]
    invite = db.execute("SELECT owner FROM invites WHERE email=? AND expires>?", (actor, now)).fetchone()
    staff = [dict(r) for r in db.execute("""SELECT email,'Member' AS role FROM staff WHERE owner=?
                       UNION SELECT email,'Pending' FROM invites WHERE owner=? AND expires>?""", (actor, actor, now))]
    return dict(email=actor, business=workspace["business"], today=today, entries=entries,
                shops=shops, portfolio=portfolio, branch=branch, products=products, schedules=schedules,
                notices=messaging.previews(db, owner, branch) if owner == actor else [],
                liveMessaging=SECURE and messaging.enabled(owner) and plan(workspace)=="Business",
                trial=TRIAL, preview=PREVIEW, razorTest=RAZOR_TEST, modelConfigured=bool(os.getenv("LOCAL_MODEL")),
                trialEnd=dt.datetime.fromtimestamp(user["expires"], IST).isoformat() if TRIAL and user["expires"] else "",
                billing=user["billing"], plan=plan(user), access=plan(workspace), staff=staff,
                team=team["email"] if team else "", invite=invite["owner"] if invite else ""), None


class Handler(BaseHTTPRequestHandler):
    def send(self, code, body, mime="application/json", cookie=None):
        self.send_response(code)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        if cookie is not None:
            self.send_header("Set-Cookie", f"{COOKIE}={cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age={604800 if cookie else 0}"
                             + ("; Secure" if SECURE else ""))
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send(204, b"")
            return
        files = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"),
                 "/style.css": ("style.css", "text/css"), "/workspace.js": ("workspace.js", "text/javascript")}
        if self.path not in files:
            self.send_error(404)
            return
        name, mime = files[self.path]
        body = (ROOT / name).read_bytes()
        if TRIAL and name == "index.html":
            body = body.replace(b"</header>", b'</header><p class="warning">Local demo only. Use a separate test account and fictional data. No charges.</p>')
        if RAZOR_TEST and name == "index.html":
            body = body.replace(b"</header>", b'</header><p class="warning">Razorpay TEST MODE. Fictional data only. No real funds.</p>')
        self.send(200, body, mime)

    def do_POST(self):
        db = connect()
        try:
            if self.headers.get("Origin") != ORIGIN or self.headers.get_content_type() != "application/json":
                raise Problem("Invalid request origin", 403)
            size = self.headers.get("Content-Length", "")
            if not size.isdecimal() or len(size) > 5 or int(size) > 8192:
                raise Problem("Invalid request length")
            try:
                data = json.loads(self.rfile.read(int(size)))
            except (ValueError, RecursionError) as error:
                raise Problem("Invalid JSON") from error
            if not isinstance(data, dict):
                raise Problem("Invalid request")
            cookies = SimpleCookie(self.headers.get("Cookie", ""))
            token = cookies[COOKIE].value if COOKIE in cookies else ""
            with db:
                result, cookie = api(db, self.path.removeprefix("/api/"), data, token)
            if isinstance(result, bytes):
                self.send(200, result, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            else:
                self.send(200, json.dumps(result).encode(), cookie=cookie)
        except Problem as error:
            self.send(error.status, json.dumps({"error": str(error)}).encode())
        except sqlite3.Error as error:
            self.log_error("Database error: %s", error)
            self.send(500, b'{"error":"Database unavailable"}')
        finally:
            db.close()


if __name__ == "__main__":
    init()
    with ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        if SECURE and messaging.enabled(os.getenv("WA_OWNER", "")):
            threading.Thread(target=messaging.worker, args=(connect, IST), daemon=True).start()
        print(f"Open {ORIGIN}/ - keep this window open. Press Ctrl+C to stop.", flush=True)
        server.serve_forever()
