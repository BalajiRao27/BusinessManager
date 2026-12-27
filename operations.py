import calendar
import datetime as dt
import io
import re
import zipfile
from decimal import Decimal
from xml.sax.saxutils import escape


def post_due(db, owner, today):
    """Called inside the ledger write transaction; catch up even after downtime."""
    due = db.execute("SELECT * FROM recurring WHERE owner=? AND next_day<=?", (owner, today)).fetchall()
    for rule in due:
        date = dt.date.fromisoformat(rule["next_day"])
        while date.isoformat() <= today:
            day = date.isoformat()
            db.execute("""INSERT INTO entries(owner,author,kind,name,detail,phone,amount,paid,day,due,request_id,branch)
               VALUES(?,?,'expense',?,'Monthly recurring expense','',?,0,?,'',?,?)
               ON CONFLICT(owner,request_id) DO NOTHING""",
                       (owner, owner, rule["name"], rule["amount"], day,
                        f"monthly:{rule['id']}:{day}", rule["branch"]))
            year = date.year + date.month//12
            month = date.month%12 + 1
            date = dt.date(year, month, min(rule["anchor"], calendar.monthrange(year, month)[1]))
        db.execute("UPDATE recurring SET next_day=? WHERE id=?", (date.isoformat(), rule["id"]))


def workbook(entries, month):
    """One-sheet Open XML workbook. User text is never a formula."""
    collected = {}
    for e in entries:
        if e["kind"] == "payment":
            collected[e["invoice"]] = collected.get(e["invoice"], 0) + e["amount"]
    rows = [["Date","ID","Type","Name","Description","Sales INR","Expenses INR","Collections INR",
             "GST INR","Net before recorded expenses INR","Invoice","Product","Units","Due date"]]
    totals = [0]*5
    for e in reversed(entries):
        if e["day"][:7] != month:
            continue
        sale = e["kind"] == "sale"
        sales = e["amount"] if sale else 0
        expense = e["amount"] if e["kind"] == "expense" else 0
        cash = e["paid"]-collected.get(e["id"],0) if sale else e["amount"] if e["kind"]=="payment" else 0
        values = [sales, expense, cash, e["tax"], sales-e["tax"]]
        totals = [a+b for a,b in zip(totals, values)]
        rows.append([e["day"], str(e["id"]), e["kind"], e["name"], e["detail"],
                     *(Decimal(v)/100 for v in values), str(e["invoice"] or ""), e["product"] or "",
                     e["quantity"] or "", e["due"]])
    rows.append([month, "", "Totals", "", "", *(Decimal(v)/100 for v in totals)])
    rows.append(["", "", "Sales less GST and expenses", Decimal(totals[4]-totals[1])/100])

    def cell(value):
        if isinstance(value, (int,Decimal)):
            return f"<c><v>{value}</v></c>"
        clean = escape(re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", value))
        return f'<c t="inlineStr"><is><t>{clean}</t></is></c>'

    ns = "http://schemas.openxmlformats.org"
    sheet = ns+"/spreadsheetml/2006/main"
    rel = ns+"/officeDocument/2006/relationships"
    mime = "application/vnd.openxmlformats-officedocument.spreadsheetml."
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as out:
        out.writestr("[Content_Types].xml", f'''<Types xmlns="{ns}/package/2006/content-types">
            <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
            <Override PartName="/xl/workbook.xml" ContentType="{mime}sheet.main+xml"/>
            <Override PartName="/xl/worksheets/sheet1.xml" ContentType="{mime}worksheet+xml"/></Types>''')
        for path, kind, target in [("_rels/.rels","officeDocument","xl/workbook.xml"),
                                   ("xl/_rels/workbook.xml.rels","worksheet","worksheets/sheet1.xml")]:
            out.writestr(path, f'''<Relationships xmlns="{ns}/package/2006/relationships">
                <Relationship Id="rId1" Type="{rel}/{kind}" Target="{target}"/></Relationships>''')
        out.writestr("xl/workbook.xml", f'''<workbook xmlns="{sheet}" xmlns:r="{rel}">
            <sheets><sheet name="{month}" sheetId="1" r:id="rId1"/></sheets></workbook>''')
        body = "".join("<row>"+"".join(map(cell,row))+"</row>" for row in rows)
        out.writestr("xl/worksheets/sheet1.xml", f'''<worksheet xmlns="{sheet}">
            <cols><col min="1" max="14" width="23" customWidth="1"/></cols><sheetData>{body}</sheetData></worksheet>''')
    return data.getvalue()
