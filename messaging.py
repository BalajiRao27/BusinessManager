"""Opt-in invoice communications. Only the configured HTTPS deployment starts delivery."""
import datetime as dt
import json
import logging
import os
import re
import sqlite3
import time
import urllib.request


def enabled(owner):
    return bool(owner and owner == os.getenv("WA_OWNER") and os.getenv("WA_TOKEN")
                and os.getenv("WA_PHONE_ID", "").isdigit()
                and re.fullmatch(r"v\d+\.\d+", os.getenv("WA_GRAPH_VERSION", ""))
                and os.getenv("WA_LIVE") == "yes")


def schedule(db, invoice, today):
    sale = db.execute("""SELECT e.* FROM entries e JOIN optins o ON o.invoice=e.id
                         WHERE e.id=?""", (invoice,)).fetchone()
    if not sale:
        return
    kind, day = "receipt", today
    if sale["paid"] == sale["amount"]:
        db.execute("UPDATE notices SET status='cancelled' WHERE invoice=? AND kind='reminder' AND status='pending'",
                   (invoice,))
    else:
        kind = "reminder"
        due = dt.date.fromisoformat(sale["due"])
        day = max(today, dt.date.fromordinal(max(1, due.toordinal()-3)).isoformat())
    db.execute("INSERT OR IGNORE INTO notices VALUES(?,?,?,'pending')", (invoice, kind, day))


def rupees(paise):
    return f"₹{paise//100:,}.{paise%100:02d}"


def content(row):
    values = [row["name"], row["business"], str(row["id"])]
    if row["notice"] == "receipt":
        values.extend([row["day"], row["detail"] or "Sale", rupees(row["amount"]), rupees(row["paid"])])
        body = ("Hello {0}, {1} · Invoice #{2} dated {3}. {4}. Total {5}. Paid {6}. "
                "Balance ₹0.00. Thank you!")
    else:
        values.extend([rupees(row["amount"]-row["paid"]), row["due"]])
        body = "Hello {0}, {1} · Invoice #{2} has a balance of {3} due on {4}. Thank you!"
    values = [" ".join(value.split()) for value in values]
    return body.format(*values), values


QUERY = """SELECT e.*, u.business, o.live, n.kind AS notice, n.scheduled, n.status
           FROM notices n JOIN entries e ON n.invoice=e.id JOIN users u ON u.email=e.owner
           JOIN optins o ON o.invoice=e.id WHERE e.owner=?"""


def previews(db, owner, branch=0):
    rows = db.execute(QUERY + """ AND e.branch=? AND n.status!='cancelled'
                       ORDER BY n.status='pending' DESC, n.scheduled, e.id DESC""", (owner,branch))
    return [dict(invoice=r["id"], day=r["scheduled"], status=r["status"] if r["live"] else "preview", kind=r["notice"],
                 message=content(r)[0]) for r in rows]


def send(row):
    _, values = content(row)
    payload = dict(messaging_product="whatsapp", to=row["phone"], type="template",
                   template=dict(name="ledger_"+row["notice"], language={"code": "en_US"},
                                 components=[dict(type="body", parameters=[
                                     dict(type="text", text=v) for v in values])]))
    url = f"https://graph.facebook.com/{os.environ['WA_GRAPH_VERSION']}/{os.environ['WA_PHONE_ID']}/messages"
    request = urllib.request.Request(url, json.dumps(payload).encode(), {
        "Content-Type": "application/json", "Authorization": "Bearer "+os.environ["WA_TOKEN"]})
    with urllib.request.urlopen(request, timeout=10) as response:
        if not json.load(response)["messages"][0]["id"]:
            raise ValueError("Missing message ID")


def deliver_one(db, today):
    owner = os.getenv("WA_OWNER")
    if not enabled(owner):
        return False
    with db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(QUERY + """ AND o.live=1 AND u.plan='Business' AND u.expires>? AND n.status='pending'
            AND n.scheduled<=? AND ((n.kind='reminder' AND e.paid<e.amount)
            OR (n.kind='receipt' AND e.paid=e.amount)) ORDER BY n.scheduled,e.id LIMIT 1""",
                         (owner, time.time(), today)).fetchone()
        if not row:
            return False
        key = row["id"], row["notice"]
        # Do not automatically retry after an uncertain network result or process exit.
        db.execute("UPDATE notices SET status='sending' WHERE invoice=? AND kind=?", key)
    status = "accepted"
    try:
        send(row)
    except (OSError, ValueError, KeyError, IndexError, TypeError) as error:
        logging.error("Check WhatsApp submission for invoice %s: %s", row["id"], type(error).__name__)
        status = "check delivery"
    with db:
        db.execute("UPDATE notices SET status=? WHERE invoice=? AND kind=?", (status, *key))
    return True


def worker(connect, zone):
    while True:
        delay = 30
        try:
            db = connect()
            try:
                if deliver_one(db, dt.datetime.now(zone).date().isoformat()):
                    delay = 1
            finally:
                db.close()
        except sqlite3.Error:
            logging.exception("WhatsApp queue unavailable")
        time.sleep(delay)
