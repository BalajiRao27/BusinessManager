const {test, before, after} = require("node:test");
const assert = require("node:assert/strict");
const {spawn,execFileSync} = require("node:child_process");
const {once} = require("node:events");
const {mkdtempSync, rmSync, readFileSync} = require("node:fs");
const {tmpdir} = require("node:os");
const {join} = require("node:path");
const playwright = require("playwright");

const folder = mkdtempSync(join(tmpdir(), "business-test-"));
const password = "local-test-only";
let server, browser, url;

before(async () => {
  server = spawn(process.env.PYTHON || "python", ["-c", `
import io, json, os, sys, server
os.environ["LOCAL_MODEL"] = "test-only"
def fake_model(req, timeout):
    assert req.full_url == "http://127.0.0.1:11434/api/generate"
    prompt = json.loads(req.data)["prompt"]
    assert "Priya" not in prompt and '"outstanding": 5000' in prompt
    return io.BytesIO(b'{"response":"Test reply: INR 50 outstanding"}')
server.urllib.request.urlopen = fake_model
server.DB = sys.argv[1]
server.TRIAL = True
server.init()
db = server.connect()
with db:
    server.api(db, "register", dict(email="owner@example.test", business="Owner", password="${password}"), "")
    server.api(db, "register", dict(email="merchant@example.test", business="Merchant", password="${password}"), "")
    server.api(db, "register", dict(email="store@example.test", business="Store", password="${password}"), "")
    db.execute("UPDATE users SET plan='Business',expires=?", (server.time.time()+3600,))
    server.add_entry(db, dict(kind="sale", name="Prior", amount="300", paid="250",
        due="2001-01-01", requestId="prior"), "owner@example.test", "owner@example.test", "2000-12-01")
db.close()
with server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler) as http:
    server.ORIGIN = "http://127.0.0.1:" + str(http.server_port)
    print(server.ORIGIN, flush=True)
    http.serve_forever()
`, join(folder, "ledger.sqlite")], {cwd:__dirname, stdio:["ignore","pipe","inherit"]});
  url = await new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.once("exit",code=>reject(Error(`Test server exited: ${code}`)));
    server.stdout.once("data",chunk=>resolve(chunk.toString().trim()));
  });
  browser = await playwright[process.env.TEST_BROWSER || "chromium"].launch();
});
after(async ()=>{
  await browser?.close();
  if (server?.pid && server.exitCode===null) {
    const stopped=once(server,"exit");
    server.kill();
    await stopped;
  }
  rmSync(folder,{recursive:true,force:true});
});

const click=(p,name)=>p.getByRole("button",{name,exact:true}).click();
const fill=(p,name,value)=>p.getByLabel(name).fill(value);
const visible=(p,text)=>p.getByText(text,{exact:true}).first().waitFor();
async function account(t,name,register=true) {
  const p=await browser.newPage({viewport:{width:375,height:812}});
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  t.after(async ()=>{await p.close();assert.deepEqual(errors,[]);});
  p.setDefaultTimeout(15000);
  await p.goto(url);
  if (register) {
    await click(p,"Create a free account");
    await fill(p,"Business name",name);
  }
  await fill(p,"Email",name.toLowerCase()+"@example.test");
  await fill(p,"Password",password);
  await click(p,register?"Create account":"Sign in");
  await visible(p,name);
  return p;
}
async function dashboard(p,sales,expenses,net,outstanding) {
  await p.locator("article .row").waitFor();
  assert.deepEqual(await p.locator("article .row div").allInnerTexts(),["Sales\n"+sales,"Expenses\n"+expenses]);
  assert.equal(await p.locator("article h1").innerText(),net);
  assert.equal(await p.locator("section h2").first().innerText(),outstanding);
}
async function sale(p,total,paid) {
  await click(p,"Add");
  await p.getByLabel("Customer",{exact:true}).fill("Buyer & Co");
  await fill(p,"Amount",total);
  await fill(p,"Received",paid);
  await click(p,"Save entry");
}

for (const plan of ["Free","Pro","Business"]) {
  test(`${plan}: billing, daily cash, ledger, tool access and payment history`,async t=>{
    const p=await account(t,"Matrix"+plan);
    const premium=plan!=="Free", business=plan==="Business";
    if (premium) {
      await click(p,"Compare plans");
      await click(p,"Try "+plan);
      await visible(p,plan+" · Trial");
    }
    await click(p,"Account");
    await p.locator(".profile").waitFor();
    assert.equal(await p.locator("#invite").count(),Number(business));
    await click(p,"Add");
    await p.locator("#entry").waitFor();
    for (const key of ["rate","consent"]) assert.equal(await p.locator(`[name=${key}]`).count(),Number(business));
    assert.equal(await p.locator("[name=language] option").count(),4);
    await p.evaluate(()=>window.voiceResult("Priya amount 100 paid 20"));
    await fill(p,"Balance due",await p.evaluate(()=>isoDay(5)));
    await click(p,"Save entry");
    await dashboard(p,"₹100.00","₹0.00","₹100.00","₹80.00");
    assert.equal(await p.locator("[data-action=match]").count(),Number(premium));
    assert.equal(await p.locator("[data-action=gst]").count(),Number(business));
    if (premium) {
      await click(p,"Match a payment");
      await fill(p,"Incoming payment alert","Received ₹30 from Priya");
      await click(p,"Find invoice");
      await visible(p,"Balance after payment: ₹50.00");
      await fill(p,"Bank transaction","TEST123456");
      await p.getByRole("checkbox").check();
      await click(p,"Approve and record ₹30.00");
    } else {
      await click(p,"Record payment");
      await fill(p,"Amount received","30");
      await click(p,"Save payment");
    }
    await dashboard(p,"₹100.00","₹0.00","₹100.00","₹50.00");
    assert.deepEqual(await p.locator(".today .stats strong").allTextContents(),["₹100.00","₹50.00","₹0.00","₹100.00"]);
    await click(p,"Ledger");
    await p.locator("#rows").waitFor();
    assert.equal(await p.locator("#rows .line").count(),2);
    await click(p,"Add");
    await p.locator("#entry select[name=kind]").selectOption("expense");
    await p.getByLabel("Expense category").waitFor();
    assert.equal(await p.locator("#billText").count(),Number(premium));
    await click(p,"Home");
    await click(p,"Business tools");
    await p.locator("[data-action=Grow]").waitFor();
    for (const action of ["history","forecast","reports","bills","inventory","shops","gst"]) {
      const allowed=["inventory","shops","gst"].includes(action)?business:premium;
      assert.equal(await p.locator(`.toolgrid [data-action=${action}]`).count(),Number(allowed),action);
    }
    if (!premium) return;
    await p.locator(".toolgrid [data-action=history]").click();
    await p.locator("details summary").click();
    assert.match(await p.locator("details").innerText(),/Priya · ₹50.00 due.*Received ₹30.00/s);
    await click(p,"Home");
    await p.locator(".quickcards [data-action=forecast]").click();
    await visible(p,"30-day cash forecast");
    assert.deepEqual(await p.locator(".stats strong").allTextContents(),["₹50.00","₹0.00","₹50.00","₹0.00"]);
    await click(p,"Business tools");
    await click(p,"Grow");
    await click(p,"Compare months");
    await click(p,"Ask assistant");
    await visible(p,"Test reply: INR 50 outstanding");
  });
}

test("monthly GST separates rates, rounds per invoice and exports a one-page summary",async t=>{
  const p=await account(t,"TaxStore");
  await click(p,"Compare plans");
  await click(p,"Try Business");
  await visible(p,"Business · Trial");
  for (const [amount,rate,mode] of [["1180","18","CGST + SGST"],["105","5","IGST"],["0.09","18","CGST + SGST"]]) {
    await click(p,"Add");
    await p.getByLabel("Customer",{exact:true}).fill("Buyer");
    await fill(p,"Amount (₹)",amount);
    await p.getByText("GST · included in sale total").click();
    await p.getByLabel("GST rate").selectOption(rate);
    await p.locator("[name=taxMode]").selectOption(mode);
    for (const [key,v] of Object.entries({gstin:"27ABCDE1234F1Z5",supplier:"Seller",buyer:"Buyer",place:"MH",hsn:"0902"}))
      await p.locator(`[name="${key}"]`).fill(v);
    await click(p,"Save entry");
    await p.locator(".dashboard").waitFor();
  }
  await sale(p,"75","75");
  await click(p,"Monthly GST · ₹185.01");
  await visible(p,"Sales register");
  assert.deepEqual(await p.locator(".gst .stats strong").allTextContents(),["₹185.01","₹1,100.08","₹90.00","₹90.01","₹5.00"]);
  assert.match(await p.locator(".gst aside").innerText(),/₹75.00/);
  assert.equal(await p.locator(".gst [data-action^='invoice:']").count(),4);
  const month=await p.getByLabel("GST month").inputValue();
  const download=p.waitForEvent("download");
  await click(p,"Download GST PDF");
  const file=await download;
  assert.equal(file.suggestedFilename(),`GST-${month}-shop-0.pdf`);
  const pdf=readFileSync(await file.path()).toString("latin1");
  assert.match(pdf,/^%PDF-1\.4/);
  const xref=Number(pdf.match(/startxref\n(\d+)\n%%EOF/)[1]);
  assert.equal(pdf.slice(xref,xref+4),"xref");
  const start=pdf.indexOf("stream\n")+7;
  const image=Buffer.from(pdf.slice(start,pdf.indexOf("\nendstream",start)),"latin1");
  assert.deepEqual(await p.evaluate(async data=>{
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    const img=await createImageBitmap(new Blob([bytes],{type:"image/jpeg"}));
    return [img.width,img.height];
  },image.toString("base64")),[1240,1754]);
  await p.getByLabel("GST month").fill("2001-02");
  await p.getByLabel("GST month").press("Tab");
  await visible(p,"No sales in this month. Choose another month.");
  assert.equal(await p.locator(".gst .actions").count(),0);
});

test("trial plan changes show the right dashboard immediately and after reload",async t=>{
  const p=await account(t,"PlanSwitch");
  await visible(p,"Free · Plan");
  assert.equal(await p.locator(".quickcards").count(),0);
  await click(p,"Compare plans");
  await click(p,"Try Pro");
  await visible(p,"Pro · Trial");
  await visible(p,"Scheduled expenses");
  const expiry=await p.locator(".overview small").first().innerText();
  assert.match(expiry,/Trial ends/);
  assert.equal(await p.locator(".quickcards [data-action=inventory]").count(),0);
  await p.locator(".quickcards [data-action=reports]").click();
  await p.locator(".report").waitFor();
  await click(p,"Home");
  await click(p,"Change plan");
  await click(p,"Try Business");
  await visible(p,"Business · Trial");
  await visible(p,"Stock room");
  await p.locator(".quickcards [data-action=shops]").click();
  await fill(p,"New shop name","North");
  await click(p,"Create shop");
  await p.getByLabel("Viewing shop").selectOption({label:"North"});
  await p.locator(".dashboard").waitFor();
  assert.notEqual(await p.getByLabel("Viewing shop").inputValue(),"0");
  await click(p,"Change plan");
  await click(p,"Try Pro");
  await visible(p,"Pro · Trial");
  assert.equal(await p.getByLabel("Viewing shop").inputValue(),"0");
  assert.equal(await p.locator(".overview small").first().innerText(),expiry);
  await p.reload();
  await visible(p,"Pro · Trial");
  await visible(p,"Monthly report");
  assert.equal(await p.locator(".quickcards [data-action=shops]").count(),0);
});

test("shop, inventory, GST, reports, receipt extraction, regional transcripts and recurring bills",async t=>{
  const p=await account(t,"Store",false);
  const open=async action=>{
    await click(p,"Home");
    await click(p,"Business tools");
    await p.locator(`[data-action="${action}"]`).click();
  };
  await open("shops");
  await fill(p,"New shop name","Central");
  await click(p,"Create shop");
  await p.getByLabel("Viewing shop").selectOption({label:"Central"});
  await p.locator(".dashboard").waitFor();
  await open("inventory");
  await fill(p,"Item name","Tea");
  await fill(p,"Opening units","4");
  await fill(p,"Low stock threshold","2");
  await click(p,"Add item");
  await visible(p,"4 left");
  await click(p,"Home");
  await visible(p,"Manage inventory →");
  await click(p,"Add");
  await visible(p,"New entry");
  await p.getByLabel("Stock item").selectOption({index:1});
  await fill(p,"Units","2");
  await p.getByLabel("Customer",{exact:true}).fill("Ravi");
  await fill(p,"Amount (₹)","1180");
  await p.getByText("GST · included in sale total").click();
  await p.getByLabel("GST rate").selectOption("18");
  for(const [key,v] of Object.entries({gstin:"27ABCDE1234F1Z5",supplier:"Seller",buyer:"Pune",place:"MH",hsn:"0902"}))
    await p.locator(`[name="${key}"]`).fill(v);
  await click(p,"Save entry");
  await dashboard(p,"₹1,180.00","₹0.00","₹1,000.00","₹1,180.00");
  await visible(p,"1 low stock →");
  await click(p,"Invoice");
  await visible(p,"CGST 9%: ₹90.00 · SGST 9%: ₹90.00");
  await open("inventory");
  await visible(p,"2 left");
  await open("history");
  await p.getByText(/Ravi · ₹1,180.00 due/).waitFor();
  await click(p,"Add");
  await p.getByLabel("Type").selectOption("expense");
  for (const phrase of ["दूध राशि ५०","పాలు మొత్తం ౫౦","பால் தொகை ௫௦"]) {
    await p.evaluate(s=>window.voiceResult(s),phrase);
    assert.equal(await p.getByLabel("Amount (₹)").inputValue(),"50");
  }
  await p.getByText("Scan expense bill").click();
  await fill(p,"Receipt text","Test Store\nGrand Total ₹125.50");
  await click(p,"Extract total");
  assert.equal(await p.getByLabel("Amount (₹)").inputValue(),"125.50");
  await click(p,"Save entry");
  await dashboard(p,"₹1,180.00","₹125.50","₹874.50","₹1,180.00");
  await open("bills");
  await fill(p,"Expense name","Rent");
  await fill(p,"Monthly cost","125");
  await click(p,"Schedule monthly expense");
  await visible(p,"Stop");
  await fill(p,"Expense name","Power");
  await fill(p,"Monthly cost","100");
  await fill(p,"First posting date",await p.evaluate(()=>isoDay(1)));
  await click(p,"Schedule monthly expense");
  await p.getByText(/Power · ₹100.00/).waitFor();
  await open("forecast");
  await visible(p,"30-day cash forecast");
  await visible(p,"₹1,180.00");
  assert.match(await p.locator("aside").innerText(),/possible ₹(100|225)\.00 shortfall/);
  await open("reports");
  const download=p.waitForEvent("download");
  await click(p,"Download Excel");
  const file=await download;
  assert.match(file.suggestedFilename(),/\.xlsx$/);
  const totals=execFileSync(process.env.PYTHON||"python",["-c",`
import json,sys,zipfile,xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as book:
    rows=ET.fromstring(book.read("xl/worksheets/sheet1.xml")).findall(".//{*}row")
    print(json.dumps([[float(v.text) for v in row.findall(".//{*}v")] for row in rows[-2:]]))
`,await file.path()],{encoding:"utf8"});
  assert.deepEqual(JSON.parse(totals),[[1180,250.50,0,180,1000],[749.50]]);
  await p.evaluate(()=>{window.print=()=>{window.printRequested=true;};});
  await click(p,"Print / Save PDF");
  assert.equal(await p.evaluate(()=>window.printRequested),true);
  await p.emulateMedia({media:"print"});
  assert.match(await p.locator(".report").innerText(),/₹749.50/);
  assert.equal(await p.locator(".report .actions").isVisible(),false);
  if (browser.browserType().name()==="chromium") {
    assert.equal((await p.pdf()).subarray(0,5).toString(),"%PDF-");
  }
  await p.emulateMedia({media:"screen"});
  await click(p,"Home");
  await dashboard(p,"₹1,180.00","₹250.50","₹749.50","₹1,180.00");
  await open("shops");
  await visible(p,"All shops · all time");
  await visible(p,"₹749.50");
  await p.getByLabel("Viewing shop").selectOption("0");
  await p.getByText("Start with your first sale").waitFor();
  await dashboard(p,"₹0.00","₹0.00","₹0.00","₹0.00");
});

test("owner matches an alert and verifies the credit before a paid invoice replaces the reminder",async t=>{
  const p=await account(t,"Merchant",false);
  await click(p,"Add");
  await p.getByLabel("Customer",{exact:true}).fill("Ravi Kumar");
  await fill(p,"Amount","10000");
  await fill(p,"WhatsApp number","919876543210");
  await p.getByRole("checkbox").check();
  await click(p,"Save entry");
  await dashboard(p,"₹10,000.00","₹0.00","₹10,000.00","₹10,000.00");
  await click(p,"WhatsApp schedule");
  await p.getByText(/Balance reminder #/).waitFor();
  await click(p,"Home");
  await click(p,"Match a payment");
  await fill(p,"Incoming payment alert","Received ₹10,000 from Ravi Kumar 919876543211");
  await click(p,"Find invoice");
  assert.equal(await p.getByLabel("Customer and invoice").inputValue(),"");
  await fill(p,"Incoming payment alert","Received ₹10,000 from Ravi Kumar");
  await click(p,"Find invoice");
  await visible(p,"Balance after payment: ₹0.00");
  await fill(p,"Bank transaction","UTR123456");
  await click(p,"Approve and record ₹10,000.00");
  assert.equal(await p.locator("#approve").isVisible(),true);
  await p.getByRole("checkbox").check();
  await click(p,"Approve and record ₹10,000.00");
  await dashboard(p,"₹10,000.00","₹0.00","₹10,000.00","₹0.00");
  await click(p,"WhatsApp schedule");
  await p.getByText(/Paid invoice #/).waitFor();
  assert.equal(await p.getByText(/Balance reminder #/).count(),0);
  await click(p,"Add");
  await p.getByLabel("Reuse previous contact").selectOption({index:1});
  assert.equal(await p.getByLabel("Customer",{exact:true}).inputValue(),"Ravi Kumar");
  assert.equal(await p.getByLabel("WhatsApp number").inputValue(),"919876543210");
  assert.equal(await p.getByRole("checkbox").isChecked(),false);
});

test("decimal sales, expenses, partial collection, rejection, settlement and invoice",async t=>{
  const p=await account(t,"Cash");
  await sale(p,"100.10","0.09");
  await dashboard(p,"₹100.10","₹0.00","₹100.10","₹100.01");
  await sale(p,"0.20","0.20");
  await dashboard(p,"₹100.30","₹0.00","₹100.30","₹100.01");
  await click(p,"Add");
  await p.getByLabel("Type").selectOption("expense");
  await fill(p,"Expense category","Fuel");
  await fill(p,"Amount","101.31");
  await click(p,"Save entry");
  await dashboard(p,"₹100.30","₹101.31","-₹1.01","₹100.01");
  await click(p,"Record payment");
  await fill(p,"Amount received","99.99");
  await click(p,"Save payment");
  await dashboard(p,"₹100.30","₹101.31","-₹1.01","₹0.02");
  assert.match(decodeURIComponent(await p.locator("a").getAttribute("href")),/Buyer & Co, ₹0.02 is due/);
  await click(p,"Record payment");
  for (const invalid of ["0.03","200"]) {
    await fill(p,"Amount received",invalid);
    await click(p,"Save payment");
    await visible(p,"The amount should not be high than the outstanding amount, Please enter it correctly");
  }
  await fill(p,"Amount received","0.02");
  await click(p,"Save payment");
  await visible(p,"No entries yet.");
  await p.reload();
  await dashboard(p,"₹100.30","₹101.31","-₹1.01","₹0.00");
  await click(p,"Ledger");
  await fill(p,"Filter","bUyEr");
  assert.equal(await p.locator("#rows .line").count(),4);
  await p.getByRole("button",{name:"Invoice"}).last().click();
  await visible(p,"Balance: ₹0.00");
  assert.match(await p.locator("main").innerText(),/Paid: ₹100.10/);
  await p.emulateMedia({media:"print"});
  assert.equal(await p.locator("nav").isVisible(),false);
});

test("invalid entries never change totals; voice transcript, Indian grouping and future due date",async t=>{
  const p=await account(t,"Inputs");
  await sale(p,"0","0");
  await visible(p,"Amount must be positive");
  for (const amount of ["-1","0.001","1e2",""]) {
    await fill(p,"Amount",amount);
    assert.equal(await p.getByLabel("Amount").evaluate(el=>el.checkValidity()),false);
  }
  await fill(p,"Amount","10");
  await fill(p,"Received","10.01");
  await click(p,"Save entry");
  await visible(p,"Received more than sale amount");
  await p.evaluate(()=>window.voiceResult("Ramesh amount 1,25,000.50 paid 25000.25"));
  await fill(p,"WhatsApp","123");
  await click(p,"Save entry");
  await visible(p,"Include country code, digits only");
  await fill(p,"WhatsApp","919876543210");
  await fill(p,"Balance due","2099-01-01");
  await click(p,"Save entry");
  await dashboard(p,"₹1,25,000.50","₹0.00","₹1,25,000.50","₹1,00,000.25");
  assert.match(await p.locator("main").innerText(),/0 reminders due/);
  assert.match(await p.locator("a").getAttribute("href"),/^https:\/\/wa.me\/919876543210/);
});

test("free plan, draft sharing, sign out, login, deletion",async t=>{
  const p=await account(t,"FreeShop");
  await click(p,"Business tools");
  await click(p,"Grow");
  await fill(p,"Your promotion","Tea & coffee 10% off");
  await click(p,"Draft WhatsApp post");
  assert.match(decodeURIComponent(await p.locator("output a").getAttribute("href")),/Tea & coffee 10% off/);
  await p.locator("textarea").fill("How are sales?");
  await click(p,"Ask assistant");
  await visible(p,"Pro or Business subscription required");
  await click(p,"Account");
  await click(p,"Sign out");
  await visible(p,"Welcome back");
  await p.reload();
  await fill(p,"Email","freeshop@example.test");
  await fill(p,"Password",password);
  await click(p,"Sign in");
  await click(p,"Account");
  p.once("dialog",d=>d.accept());
  await click(p,"Delete account");
  await visible(p,"Welcome back");
  await p.reload();
  await visible(p,"Welcome back");
});

test("team membership, prior-month receivable, expense workspace and removal",async t=>{
  const member=await account(t,"Member");
  const owner=await account(t,"Owner",false);
  await dashboard(owner,"₹0.00","₹0.00","₹0.00","₹50.00");
  await click(owner,"Account");
  await fill(owner,"Teammate","member@example.test");
  await click(owner,"Invite for 24 hours");
  await owner.getByText("member@example.test · Pending").waitFor();
  await click(member,"Account");
  await click(member,"Join");
  await click(member,"Open team");
  await visible(member,"My workspace");
  await click(member,"Add");
  await member.getByLabel("Type").selectOption("expense");
  await visible(member,"Switch back");
  await fill(member,"Expense category","Fuel");
  await fill(member,"Amount","75.50");
  await click(member,"Save entry");
  await dashboard(member,"₹0.00","₹75.50","-₹75.50","₹50.00");
  await click(owner,"Account");
  await owner.getByText("member@example.test · Member").waitFor();
  await click(owner,"Remove");
  await owner.getByText("member@example.test · Member").waitFor({state:"hidden"});
  await click(member,"Home");
  await click(member,"Return to my workspace");
  await click(member,"Home");
  await dashboard(member,"₹0.00","₹0.00","₹0.00","₹0.00");
});

test("two open payment forms cannot collect more than one invoice",async t=>{
  const first=await account(t,"Parallel");
  await sale(first,"100","0");
  await click(first,"Record payment");
  const second=await account(t,"Parallel",false);
  await click(second,"Record payment");
  for (const p of [first,second]) await fill(p,"Amount received","60");
  await Promise.all([first,second].map(p=>click(p,"Save payment")));
  await Promise.all([first,second].map(p=>dashboard(p,"₹100.00","₹0.00","₹100.00","₹40.00")));
  const errors=await Promise.all([first,second].map(p=>p.locator("#error").innerText()));
  assert.deepEqual(errors.sort(),["","The amount should not be high than the outstanding amount, Please enter it correctly"]);
  await first.reload();
  await dashboard(first,"₹100.00","₹0.00","₹100.00","₹40.00");
});

test("saving blocks repeated edits and navigation until the ledger refreshes",async t=>{
  const p=await account(t,"Busy");
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  await p.route("**/api/entry",async route=>{await hold;await route.continue();});
  await sale(p,"35.79","5.01");
  try {
    assert.equal(await p.locator("nav").evaluate(el=>el.inert),true);
    assert.equal(await p.locator("main").evaluate(el=>el.inert),true);
  } finally {release();}
  await dashboard(p,"₹35.79","₹0.00","₹35.79","₹30.78");
  await click(p,"Add");
  await p.getByRole("heading",{name:"New entry"}).waitFor();
});

test("responsive screens, weekly sales and combined ledger filters",async t=>{
  const p=await account(t,"Studio");
  await sale(p,"123456.78","100");
  await visible(p,"Sales activity");
  assert.equal(await p.locator(".week > strong").innerText(),"₹1,23,456.78");
  assert.equal(await p.locator(".bars svg").count(),7);
  await click(p,"Record payment");
  await fill(p,"Amount received","100");
  await click(p,"Save payment");
  await visible(p,"Sales activity");
  assert.equal(await p.locator(".week > strong").innerText(),"₹1,23,456.78");
  for (const width of [320,768,1366]) {
    await p.setViewportSize({width,height:800});
    for (const [screen,selector] of [["Home",".dashboard"],["Business tools",'[data-action="Grow"]'],["Grow","#promo"],["Add","#entry"],["Account",".profile"],["Upgrade subscription",".plans"],["Ledger","#rows"]]) {
      if (screen!=="Home" || !await p.locator(selector).isVisible()) await click(p,screen);
      await p.locator(selector).waitFor();
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width,`${screen} at ${width}px`);
    }
  }
  await fill(p,"Filter","buyer");
  await p.getByLabel("Entry type").selectOption("payment");
  assert.equal(await p.locator("#rows .line").count(),1);
  assert.match(await p.locator("#rows").innerText(),/payment #/);
  await p.getByLabel("Entry type").selectOption("expense");
  await visible(p,"No entries yet.");
});
