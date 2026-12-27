"use strict";
const app = document.querySelector("#app"), nav = document.querySelector("nav");
const errorBox = document.querySelector("#error");
const esc = v => String(v).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const cash = n => (n / 100).toLocaleString("en-IN",{style:"currency",currency:"INR"});
const paths={
  Home:"M3 10 12 3l9 7v10H15v-7H9v7H3Z",
  Ledger:"M5 3h14v18l-3-2-4 2-4-2-3 2ZM9 8h6m-6 5h4",
  Add:"M12 5v14M5 12h14",
  Grow:"M10 4q0 8 8 8-8 0-8 9 0-9-8-9 8 0 8-8Zm9-2v6m-3-3h6",
  Account:"M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a8 6 0 0 1 16 0v2Z",
  voice:"M9 6a3 3 0 1 1 6 0v5a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0m-7 7v3",
  sale:"M5 18 18 5M6 5h12v12",
  expense:"M18 5 5 18M5 6v12h12",
  payment:"M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Zm5 0 3 3 5-6",
  clock:"M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0Zm9-5v5l3 2",
  back:"M20 12H4m7-7-7 7 7 7",
  share:"M4 11 21 3l-6 18-4-7-7-3Zm7 3L21 3"
};
const icon=name=>paths[name]?`<svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`:"";
const button = (action,label,cls="") => `<button type="button" class="${cls}" data-action="${action}">${icon(action.split(":")[0])}${esc(label)}</button>`;
const title=(caption,name)=>`<div class="title"><small>${caption}</small><h1>${esc(name)}</h1></div>`;
const dateLabel=(iso,options={day:"numeric",month:"short"})=>new Date(iso+"T00:00:00Z").toLocaleDateString("en-IN",{...options,timeZone:"UTC"});
const field = (name,label,attrs="",value="") => `<label>${label}<input name="${name}" ${attrs} value="${esc(value)}"></label>`;
const submit = label => `<button class="primary">${label}</button>`;
const amount = 'required inputmode="decimal" pattern="[0-9]+([.][0-9]{1,2})?"';
const wa = (phone,message) => `<a class="share" href="https://wa.me/${phone}?text=${encodeURIComponent(message)}">${icon("share")}Share via WhatsApp</a>`;
let state, team="", tab="Home";
function report(message) {
  errorBox.textContent=message;
  errorBox.hidden=!message;
}
async function api(action, data={}) {
  const response=await fetch("/api/"+action,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const result=await response.json();
  if (response.status===401) auth(false);
  if (response.status===409 && (action==="approve" || action==="entry" && data.kind==="payment")) {
    await load("Home");
  }
  if (!response.ok) throw Error(result.error || "Request failed");
  return result;
}
function auth(register) {
  state=null;
  team="";
  branch=0;
  nav.hidden=true;
  app.innerHTML=`<div class="welcome"><article><small>YOUR BUSINESS · IN ONE PLACE</small><h1>Make every <br>sale count.</h1><p>Track sales, follow up on payments and see what you earn.</p>
    <svg class="shop" viewBox="0 0 340 165" aria-hidden="true">
      <ellipse cx="169" cy="151" rx="151" ry="10" fill="#241da0"/>
      <circle cx="256" cy="56" r="40" fill="#ffd77b"/>
      <path fill="#d8daff" d="M80 45h176v105H80z"/><path fill="#fff" d="M74 45h169v105H74z"/>
      <path fill="#312b89" d="M89 78h77v55H89zm92 0h47v72h-47z"/>
      <path fill="#a5f4ce" d="M94 83h67v45H94zm92 0h37v43h-37z"/>
      <path stroke="#fff" stroke-width="5" d="M127 83v45m-33-23h67"/>
      <path fill="#272175" d="M72 26h175l19 37H53z"/>
      <path fill="#adaaff" d="M72 26h25L83 63H53zm50 0h25l-3 37h-31zm50 0h25l9 37h-31zm50 0h25l19 37h-30z"/>
      <path fill="#a8f6cf" d="M53 62h213q-15 24-30 0-15 24-30 0-15 24-31 0-15 24-31 0-15 24-31 0-15 24-30 0-15 24-30 0"/>
      <path fill="#55cca4" d="M48 132q-50-34-24-42 12-2 24 28 14-44 26-25 6 14-26 39"/>
      <path fill="#ffba85" d="M32 127h32l-5 23H37z"/><rect x="235" y="119" width="52" height="31" rx="4" fill="#ffd77b"/>
      <path stroke="#fff" stroke-width="4" d="M261 119v13M36 36h18m-9-9v18m245 36h17m-9-8v17"/>
    </svg></article>
    <form id="${register?"register":"login"}"><h2>${register?"Create your workspace":"Welcome back"}</h2>
    <p>${register?"Start with a free ledger for your business.":"Sign in to manage your business."}</p>
    ${register?field("business","Business name","required maxlength=100"):""}
    ${field("email","Email","type=email required autocomplete=username")}
    ${field("password","Password (10+ characters)",`type=password required minlength=10 autocomplete=${register?"new":"current"}-password`)}
    ${submit(register?"Create account":"Sign in")}
    ${button(register?"login":"register",register?"Already registered? Sign in":"Create a free account","quiet")}</form></div>`;
}
function list(rows,schedule=false) {
  return rows.map(e=>{
    const pending=e.kind==="sale"&&e.amount>e.paid;
    return `<div class="line"><div class="row"><span class="tile ${e.kind}">${icon(e.kind)}</span><div><strong>${esc(e.name)}</strong><br>
    <small>${dateLabel(e.day,{day:"numeric",month:"short",year:"numeric"})} · ${e.kind} #${e.id}</small></div><strong>${cash(e.amount)}</strong></div>
    ${e.kind==="payment"?`<small>Invoice #${e.invoice}${e.detail?" · "+esc(e.detail):""}</small>`:""}
    ${pending?`<p class="due ${e.due<state.today?"late":""}">${icon("clock")}${cash(e.amount-e.paid)} due ${dateLabel(e.due,{day:"numeric",month:"short",year:"numeric"})}</p>`:""}
    ${e.kind==="sale"?`<div class="actions">${pending&&!team?button("payment:"+e.id,"Record payment"):""}${button("invoice:"+e.id,"Invoice")}
    ${pending?wa(e.phone,`Hello ${e.name}, ${cash(e.amount-e.paid)} is due on ${e.due} for invoice #${e.id} from ${state.business}. Thank you!`):""}
    ${e.consent&&!team?button("optout:"+e.id,"Stop WhatsApp for this number"):""}</div>`:""}</div>`;
  }).join("") || `<div class="empty">${icon(schedule?"payment":"Ledger")}<strong>No entries yet.</strong><small>${schedule?"No outstanding invoices to collect.":"Try a different filter or add a new entry."}</small></div>`;
}
function week() {
  const days=Array.from({length:7},(_,i)=>new Date(Date.parse(state.today)-(6-i)*86400000).toISOString().slice(0,10));
  const values=days.map(day=>state.entries.reduce((sum,e)=>sum+(e.day===day&&e.kind==="sale"?e.amount:0),0));
  const max=Math.max(1,...values);
  return `<section class="week"><div class="row"><h2>Sales activity</h2><small>Last 7 days</small></div>
    <strong>${cash(values.reduce((a,b)=>a+b,0))}</strong>
    <div class="bars">${days.map((day,i)=>`<div><svg viewBox="0 0 24 80" role="img" aria-label="${dateLabel(day)}: ${cash(values[i])}">
      <title>${dateLabel(day)}: ${cash(values[i])}</title><rect width="24" height="80" rx="7" fill="#f0effc"/>
      <rect width="24" y="${80-80*values[i]/max}" height="${80*values[i]/max}" rx="7" fill="${i===6?"#493be2":"#a69efa"}"/></svg>
      <small>${dateLabel(day,{weekday:"short"})}</small></div>`).join("")}</div></section>`;
}
function home() {
  const month=state.today.slice(0,7);
  const {sales,expenses,net,gst}=period(month);
  const open=state.entries.filter(e=>e.kind==="sale"&&e.amount>e.paid).sort((a,b)=>a.due.localeCompare(b.due));
  const due=open.filter(e=>e.due<=state.today);
  const all=kind=>state.entries.filter(e=>e.kind===kind).reduce((sum,e)=>sum+e.amount,0);
  const total=all("sale"),costs=all("expense"),balance=open.reduce((s,e)=>s+e.amount-e.paid,0);
  const overdue=due.filter(e=>e.due<state.today).reduce((s,e)=>s+e.amount-e.paid,0);
  return `<div class="row pagehead">${title(dateLabel(state.today,{weekday:"long",day:"numeric",month:"long"}),state.business)}${button("Add","New entry","primary")}</div>${shopPicker()}
    ${planOverview()}
    ${!state.entries.length?`<aside><div><strong>Start with your first sale</strong><p>Enter the full sale and what you received. We’ll track the unpaid amount and due date here.</p>${button("Add","Record first sale")}</div></aside>`:""}
    <div class="actions shortcuts">${button("hub","Business tools","hubLink")}${!team&&open.length&&state.plan!=="Free"?button("match","Match a payment"):""}
    ${state.access==="Business"?button("gst",`Monthly GST · ${cash(gst)}`):""}
    ${!team&&state.notices.length?button("messages","WhatsApp schedule"):""}</div>
    <div class="dashboard"><article><small>${dateLabel(state.today,{month:"long",year:"numeric"})} · Sales less ${gst?"GST & ":""}expenses</small><h1>${cash(net)}</h1>
    <div class="row"><div><small>${icon("sale")}Sales</small><br>${cash(sales)}</div><div><small>${icon("expense")}Expenses</small><br>${cash(expenses)}</div></div></article>
    <section class="outstanding"><div class="row"><small>Outstanding · all invoices</small>${icon("clock")}</div><h2>${cash(balance)}</h2>
    <span>${due.length} reminders due today or overdue</span></section>
    ${todayCard()}
    <section class="totals"><h2>All time</h2>${metrics([["Sales",total],["Expenses",costs],["Recorded profit",total-costs-totalOf(state.entries,e=>e.tax)],["Collected",total-balance],["Overdue",overdue]])}
    <small>Profit includes unpaid sales, less recorded GST and expenses. Inventory costs are not deducted unless entered as expenses.</small></section>
    <section class="collections"><div class="row"><h2>Collection schedule</h2><span class="badge">${open.length} open</span></div>${list(open,true)}</section>${week()}</div>`;
}
function entry(kind="sale") {
  const saved=new Map();
  if (kind==="sale"&&state.access!=="Free") {
    for (const e of state.entries) {
      if (e.kind==="sale"&&e.phone&&!saved.has(e.phone)) saved.set(e.phone,e);
    }
  }
  return `<form id="entry"><input type="hidden" name="requestId" value="${crypto.randomUUID()}">
    <label>Type<select name="kind"><option value="sale">Sale</option><option value="expense" ${kind==="expense"?"selected":""}>Expense</option></select></label>
    ${dictation(kind)}
    ${kind==="expense"&&state.access!=="Free"?billScanner():""}
    ${saved.size?`<label>Reuse previous contact<select name="contact"><option value="">Enter manually</option>${Array.from(saved.values(),e=>`<option value="${e.id}">${esc(e.name)} · ${esc(e.phone)}</option>`).join("")}</select></label>`:""}
    ${field("name",kind==="sale"?"Customer":"Expense category","required maxlength=100")}
    ${field("detail","Description","maxlength=200")}<div class="amounts">${field("amount","Amount (₹)",amount+' placeholder="0.00"')}
    ${kind==="sale"?(team?'<input type="hidden" name="paid" value="0">':field("paid","Received (₹)",amount,"0")):""}</div>
    ${kind==="sale"&&team?"<p>The owner must record payments. This sale will be unpaid.</p>":""}
    ${kind==="sale"?saleOptions():""}
    ${kind==="sale"?field("phone","WhatsApp number including country code","inputmode=tel placeholder=919876543210")+field("due","Balance due on","type=date",state.today):""}
    ${kind==="sale"&&!team&&state.plan==="Business"?`<label class="check"><input type="checkbox" name="consent" value="yes">This customer agreed to WhatsApp reminders and a paid invoice at this number. ${state.liveMessaging?"Automatic sending enabled.":"Preview only. No messages sent."}</label>`:""}
    ${submit("Save entry")}</form>`;
}
function guide() {
  app.innerHTML=`${button("hub","Business tools","back")}${title("Your first week","From sale to payment")}
    <section><h2>1. Create the sale</h2><p>For a ₹10,000 order from Ravi Kumar, enter ₹10,000 as the sale and ₹0 received if unpaid. Add a due date and his phone with country code.</p>
    <h2>2. Follow up</h2><p>Home lists unpaid invoices by due date. Business owners can enable reminders for customers who agreed. A reminder is scheduled three days before the due date, or today if closer.</p>
    <h2>3. Verify the credit</h2><p>Pro and Business owners can match an incoming alert. Review the suggested customer, verify the actual credit and bank reference, then approve. No notification alone changes your balance.</p>
    <h2>4. See the result</h2><p>A ₹10,000 payment clears that invoice without increasing sales twice. With ₹3,000 expenses, recorded profit is ₹7,000. Business queues the paid invoice for consenting customers.</p>
    ${button("Add","New entry","primary")}</section>`;
  scrollTo(0,0);
}
function messages() {
  app.innerHTML=`${button("back","Back to Home","back")}${title("Business","WhatsApp schedule")}
    <aside><small>${state.liveMessaging?"Automatic sending is on. Accepted means WhatsApp received the request, not that the phone received it.":"Preview only. No messages are being sent. Live delivery requires a configured Business account."}</small></aside>
    <section>${state.notices.map(n=>`<div class="line"><strong>${n.kind==="receipt"?"Paid invoice":"Balance reminder"} #${n.invoice}</strong>
      <p>${n.day} · ${esc(n.status)}</p><p>${esc(n.message)}</p>${button("optout:"+n.invoice,"Stop WhatsApp for this number")}</div>`).join("")||
      "<p>No messages scheduled. Add a sale with the customer's phone and permission to start.</p>"}</section>`;
  scrollTo(0,0);
}
function matchPayment(alertText="") {
  app.innerHTML=`${button("back","Back to Home","back")}${title("Owner review","Match a payment")}
    <form id="match"><p>Paste a payment alert to find an unpaid invoice. Nothing is recorded until you verify the credit and approve the match.</p>
    <label>Incoming payment alert<textarea name="notification" required maxlength="300" placeholder="Example: Received ₹10,000 from Ravi Kumar" aria-describedby="alertHelp">${esc(alertText)}</textarea></label>
    <p id="alertHelp">Include the amount and payer’s name. Never paste a PIN or one-time code.</p>
    ${submit("Find invoice")}</form><div id="review"></div>`;
  scrollTo(0,0);
  if (alertText) document.querySelector("#match").requestSubmit();
}
function reviewPayment(raw) {
  const review=document.querySelector("#review");
  review.innerHTML="";
  const parts=raw.trim().match(/^(?:payment\s+)?received\s+(?:₹|INR|Rs\.?)\s*(\d{1,10}|\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)(\.\d{1,2})?\s+from\s+([\p{L}\p{M} .'’-]+?)(?:\s+\(?(\+?\d{10,15})\)?)?(?:\s+(?:UTR|ref)[: ]+([a-z0-9_-]{6,64}))?\.?$/iu);
  if (!parts) throw Error("Use: Received ₹10,000 from Ravi Kumar. You can add a phone number and UTR after the name.");
  const amountText=parts[1].replaceAll(",","")+(parts[2]||"");
  const paise=Math.round(Number(amountText)*100);
  if (!paise || paise>999999999999) throw Error("Check the received amount.");
  const normalize=name=>name.trim().replace(/\s+/g," ").toLowerCase();
  const phone=(parts[4]||"").replace(/^\+/,"");
  const number=phone.length===10?"91"+phone:phone;
  const invoices=state.entries.filter(e=>e.kind==="sale"&&e.amount-e.paid>=paise);
  const candidates=invoices.filter(e=>normalize(e.name)===normalize(parts[3])&&(!number||number===e.phone));
  const selected=candidates.length===1?candidates[0].id:0;
  if (!invoices.length) throw Error("No open invoice can accept this amount. Check the sale or record split payments manually.");
  review.innerHTML=`<form id="approve"><h2>${cash(paise)} · ${esc(parts[3])}</h2><p>${number?esc(number):"No phone in alert"} · ${selected?"Suggested match — verify before posting.":"No unique match. Check the customer and choose an invoice."}</p>
    <input type="hidden" name="amount" value="${amountText}">
    <label>Customer and invoice<select required name="invoice"><option value="">Choose an invoice</option>
      ${invoices.map(e=>`<option value="${e.id}" ${e.id===selected?"selected":""}>${esc(e.name)} · #${e.id} · ${esc(e.phone||"no phone")} · ${cash(e.amount-e.paid)} due</option>`).join("")}</select></label>
    <p id="remaining"></p>
    ${field("reference","Bank transaction reference / UTR","required minlength=6 maxlength=64",parts[5]||"")}
    <label class="check"><input required type="checkbox" name="verified">I checked the actual credit, reference and invoice in my records.</label>
    ${submit("Approve and record "+cash(paise))}</form>`;
  const form=review.querySelector("form");
  function update() {
    const sale=invoices.find(e=>e.id===Number(form.elements.invoice.value));
    form.elements.verified.checked=false;
    form.querySelector("#remaining").textContent=sale?`Balance after payment: ${cash(sale.amount-sale.paid-paise)}`:"";
  }
  form.elements.invoice.onchange=update;
  update();
  review.scrollIntoView({block:"start"});
}
function account() {
  return `${title("Your workspace","Account")}<div class="columns"><section class="profile">${icon("Account")}<strong>${esc(state.email)} · ${state.plan}</strong><p>Personal subscription</p>
    ${trialExpiry()}${button("upgrade",state.plan==="Free"?"Upgrade subscription":"View subscription plans","primary")}</section>
    ${window.Android?.configureAlerts&&state.plan!=="Free"?`<section><h2>Payment notifications</h2><p>Optional. Android notification access is broad. Only supported incoming payment alerts are used for local review. Nothing is recorded until you verify and approve.</p>${button("alerts","Manage payment alerts")}</section>`:""}
    <section><h2>Team</h2>${!state.team&&!state.invite&&!state.staff.length?"<p>No teammates yet. Business members can invite others to share a ledger.</p>":""}${state.team?`${esc(state.team)} ${button("switch",team?"My workspace":"Open team")} ${button("leave","Leave team")}`:""}
    ${state.invite&&!state.team?`Invitation from ${esc(state.invite)} ${button("join","Join")}`:""}
    ${state.staff.map(s=>`<div>${esc(s.email)} · ${s.role} ${button("remove:"+esc(s.email),"Remove")}</div>`).join("")}</section>
    ${state.plan==="Business"?`<form id="invite"><p>Members can read and add entries in your personal ledger. Verify the registered account before inviting.</p>${field("email","Teammate email","type=email required")}${submit("Invite for 24 hours")}</form>`:""}
    </div><div class="row session">${button("logout","Sign out")} ${button("delete","Delete account","warning")}</div>`;
}
function plans(selected="") {
  if (tab!=="Account") render("Account");
  const razor=state.razorTest&&!window.Android;
  const expired=state.trialEnd && state.plan==="Free";
  const choices=[
    ["Free","₹0","Record sales, track dues and print invoices."],
    ["Pro","₹299","Match payments, review customer history, scan bills on supported devices, schedule expenses, forecast cash and export monthly reports."],
    ["Business","₹799","Pro plus multiple shops, stock tracking, GST breakdowns, a shared ledger and WhatsApp automation with separate setup."]
  ];
  app.innerHTML=`${button("back","Account settings","back")}${title("Choose what fits","Subscription plans")}
    <p>${state.trial?(expired?"Your local trial has ended.":state.trialEnd?
      `Trial ends ${new Date(state.trialEnd).toLocaleString("en-IN")}. Switching plans keeps this date.`:
      "Try either paid plan for 14 days. No billing or automatic renewal."):
      "Personal subscription · "+state.plan}</p>
    ${selected&&state.trial&&!expired&&selected!==state.plan?`<p>Current plan: ${state.plan}. Select <strong>Try ${selected}</strong> to activate ${selected}.</p>`:""}
    ${razor?"<small>Razorpay sandbox · 12 monthly test cycles. No real payments or payouts.</small>":!window.Android?"<small>Illustrative monthly prices. Actual prices are shown by Google Play.</small>":""}
    <div class="plans">${choices.map(([level,price,description],i)=>`<section class="plan${level===selected?" selected":""}">
      <span class="tile">${icon(["Ledger","Grow","Account"][i])}</span>
      <div class="row"><h2>${level}</h2><strong>${window.Android?"":price+" / month"}</strong></div>
      <p>${description}</p>${level===state.plan?"<strong>Current plan</strong>":
      level==="Free"||expired?"":
      razor?(state.plan==="Free"?button("razorStart:"+level,`Test ${level} with Razorpay`,"primary"):""):
      state.trial?button("trial:"+level,`Try ${level}`,"primary"):
      state.preview?`<a href="http://127.0.0.1:8753/#${level}">Open ${level} trial →</a>`:
      window.Android?button("plans","View Play prices"):""}</section>`).join("")}</div>
    ${razor?`<section><p>Open the test checkout, then return here to verify the payment. Use a separate test account for each plan.</p>${button("razorCheck","Check test payment")}<output id="razorStatus" aria-live="polite"></output></section>`:state.trial?"":window.Android?
      button("plans","View Play prices","primary")+button("restore","Restore purchases")+button("sync","Refresh access")+'<div id="offers"></div>':
      (state.preview?`<p>Trials use a separate login and ledger. If the demo is offline, start Trial.cmd.</p>`:"<p>Subscribe in the Android app through Google Play.</p>")}`;
  const card=app.querySelector(".selected");
  if (card) card.scrollIntoView({block:"center"});
  else scrollTo(0,0);
}
function tools() {
  return `${button("hub","Business tools","back")}${title("Marketing & insights","Grow")}<div class="columns"><form id="promo"><span class="tile payment">${icon("share")}</span><h2>Share an offer</h2><p>Write a short offer and preview it before sharing.</p>${field("offer","Your promotion",'required maxlength=160 placeholder="10% off this weekend"')}${submit("Draft WhatsApp post")}<output></output></form>
    <form id="assistant"><span class="tile">${icon("Grow")}</span><h2>AI assistant · Pro</h2><p>Uses personal monthly totals, not team records. Check generated advice before using it.</p>
    ${state.plan!=="Free"&&!state.modelConfigured?
      `<aside><small>AI is offline. You can still draft a WhatsApp offer or check your weekly sales on Home.</small></aside>${button("Home","View sales activity")}`:
      `${state.plan==="Free"?button("upgrade","Upgrade subscription"):""}
    <div class="actions">${button("insights","Compare months")}${button("marketing","Draft promotion")}</div>
    <textarea required maxlength="500" name="question" placeholder="Compare sales this month or draft a festive offer"></textarea>
    ${submit("Ask assistant")}<output aria-live="polite"></output>`}</form></div>`;
}
function ledger() {
  return `${title("Sales, expenses & payments","Ledger")}<section><div class="filters">${field("filter","Filter by customer or category",'type="search" placeholder="Search entries"')}
    <label>Entry type<select name="typeFilter"><option value="">All entries</option><option value="sale">Sales</option><option value="expense">Expenses</option><option value="payment">Payments</option></select></label></div>
    <div id="rows">${list(state.entries)}</div></section>`;
}
function render(next) {
  tab=next;
  nav.hidden=false;
  nav.innerHTML=["Home","Ledger","Add","Account"].map(t=>button(t,t,t===tab?"active":"")).join("");
  nav.querySelector(".active").setAttribute("aria-current","page");
  app.innerHTML=(team?`<p>Team: ${esc(team)} ${button("personal","Switch back")}</p>`:"")+
    (branch&&tab!=="Home"?`<p class="badge">Shop: ${esc(shopName())}</p>`:"")+
    ({Home:home,Ledger:ledger,Add:()=>`${title("Record a sale or expense","New entry")}${entry()}`,Account:account})[tab]();
  scrollTo(0,0);
}
async function load(next) {
  state=await api("state",{team,branch});
  render(next);
  if (window.Android?.takePayment && !team && state.plan!=="Free") window.openPaymentReview();
  if (state.trial && ["#Pro","#Business"].includes(location.hash)) {
    const selected=location.hash.slice(1);
    history.replaceState(null,"",location.pathname);
    plans(selected);
  }
}
window.openPaymentReview=()=>{
    if (!state||team||state.plan==="Free"||app.inert) return;
    const alertText=window.Android?.takePayment?.(state.billing);
    if (alertText) matchPayment(alertText);
};
function invoice(e) {
  app.innerHTML=`${button("back","Back to "+tab,"back")}<section class="invoice"><small>INVOICE</small><h1>${esc(state.business)}</h1><h2>Invoice #${e.id}</h2><p>${e.day}</p>
    <p>${esc(shopName())}</p><p>Bill to: ${esc(e.name)}</p><p>${esc(e.detail)}</p>${taxDetails(e)}
    <div class="line">Sale: ${cash(e.amount)}<br>Paid: ${cash(e.paid)}</div>
    <h2>Balance: ${cash(e.amount-e.paid)}</h2>${e.amount>e.paid?"Due "+e.due:"Paid in full"}</section>
    ${button("print","Print / Save PDF","primary")}`;
  scrollTo(0,0);
}
window.voiceResult = phrase=>{
  const f=document.querySelector("#entry");
  if (!f?.elements.name) return;
  const match=parseSpeech(phrase);
  if (!match) return report("Could not parse dictation. Please use the example format.");
  if (f.elements.name.value!==match[1]&&f.elements.phone) {
    f.elements.phone.value="";
    if (f.elements.contact) f.elements.contact.value="";
    if (f.elements.consent) f.elements.consent.checked=false;
  }
  f.elements.name.value=match[1];
  f.elements.amount.value=match[2];
  if (f.elements.paid&&!team) f.elements.paid.value=match[3]||"0";
};
function voice() {
  const language=app.querySelector('[name="language"]').value;
  if (window.Android) return Android.dictate(language);
  const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
  if (!Speech) throw Error("Speech recognition unavailable. Enter manually.");
  const mic=new Speech();
  mic.lang=language;
  mic.onresult=e=>voiceResult(e.results[0][0].transcript);
  mic.onerror=e=>report("Speech: "+e.error);
  mic.start();
}
window.billingResult=(status,offers)=>{
  if (status==="offers") {
    const box=document.querySelector("#offers");
    if (box) box.innerHTML=offers.map((o,i)=>button("buy:"+i,o)).join("");
  } else if (status==="sync") {
    api("sync").then(showPersonalDashboard).catch(e=>report(e.message));
  } else report(status);
};
document.addEventListener("change",e=>{
  if (e.target.name==="shop") {
    const selected=Number(e.target.value);
    app.inert=nav.inert=true;
    api("state",{team,branch:selected}).then(updated=>{
      branch=selected;
      state=updated;
      render("Home");
    }).catch(error=>{
      e.target.value=String(branch);
      report(error.message);
    }).finally(()=>{app.inert=nav.inert=false;});
  }
  if (e.target.name==="month"&&/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) reports(e.target.value);
  if (e.target.name==="gstMonth") {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)) gstReport(e.target.value);
    else {
      e.target.value=e.target.defaultValue;
      report("Choose a valid GST month.");
    }
  }
  if (e.target.name==="language") app.querySelector("#example").textContent=speechExamples[e.target.value];
  if (e.target.id==="billImage"&&e.target.files.length) readBill(e.target.files[0]).catch(error=>report(error.message));
  if (e.target.name==="contact") {
    const contact=state.entries.find(r=>r.id===Number(e.target.value));
    const fields=e.target.form.elements;
    fields.name.value=contact?.name||"";
    fields.phone.value=contact?.phone||"";
    if (fields.consent) fields.consent.checked=false;
  }
  if (e.target.name==="kind") {
    report("");
    e.target.form.outerHTML=entry(e.target.value);
  }
});
document.addEventListener("input",e=>{
  if (["amount","rate"].includes(e.target.name)&&app.querySelector("#taxFields")) showTax();
  if (["name","phone"].includes(e.target.name)&&e.target.form?.id==="entry") {
    const fields=e.target.form.elements;
    if (fields.contact) fields.contact.value="";
    if (fields.consent) fields.consent.checked=false;
  }
  if (e.target.name==="notification") document.querySelector("#review").innerHTML="";
  if (["filter","typeFilter"].includes(e.target.name)) {
    const query=app.querySelector('[name="filter"]').value.trim().toLowerCase();
    const kind=app.querySelector('[name="typeFilter"]').value;
    document.querySelector("#rows").innerHTML=list(state.entries.filter(r=>(!kind||r.kind===kind)&&r.name.toLowerCase().includes(query)));
  }
});
document.addEventListener("submit",async event=>{
  event.preventDefault();
  report("");
  const f=event.target, data=Object.fromEntries(new FormData(f));
  const control=f.querySelector("button.primary");
  if (control.disabled) return;
  control.disabled=true;
  if (f.id==="entry"||f.id==="approve") {
    nav.inert=true;
    app.inert=true;
  }
  try {
    if (f.id==="match") {
      reviewPayment(data.notification);
    } else if (f.id==="approve") {
      await api("approve",{...data,invoice:Number(data.invoice),verified:data.verified==="on",team,branch});
      await load("Home");
    } else if (f.id==="promo") {
      const post=`${state.business} | ${data.offer}\nMessage us to order today!`;
      f.querySelector("output").innerHTML=esc(post)+"\n"+wa("",post);
    } else if (f.id==="assistant") {
      const output=f.querySelector("output");
      output.textContent="Generating…";
      try {
        output.textContent=(await api("assistant",data)).answer;
      } finally {
        if (output.textContent==="Generating…") output.textContent="";
      }
    } else {
      if (data.kind==="payment") {
        data.invoice=Number(data.invoice);
        const sale=state.entries.find(e=>e.id===data.invoice);
        const [rupees,paise=""]=data.amount.split(".");
        if (Number(rupees)*100+Number(paise.padEnd(2,"0"))>sale.amount-sale.paid) {
          report("The amount should not be high than the outstanding amount, Please enter it correctly");
          return;
        }
      }
      await api(f.id,{...data,team,branch});
      if (["product","restock","branch","recurring"].includes(f.id)) {
        state=await api("state",{team,branch});
        return ({product:inventory,restock:inventory,branch:shops,recurring:bills})[f.id]();
      }
      await load(f.id==="invite"?"Account":"Home");
    }
  } catch(e) { report(e.message); }
  finally {
    control.disabled=false;
    if (f.id==="entry"||f.id==="approve") {
      nav.inert=false;
      app.inert=false;
      if (f.isConnected && data.kind==="payment" && !errorBox.hidden) f.elements.amount.focus();
    }
  }
});
document.addEventListener("click",async event=>{
  const action=event.target.closest("[data-action]")?.dataset.action;
  if (!action) return;
  report("");
  try {
    if (nav.contains(event.target)||action==="Add"||action==="Home") return await load(action);
    const [op,...parts]=action.split(":"), id=parts.join(":");
    const row=state?.entries.find(e=>e.id===Number(id));
    switch(op) {
      case "hub": return hub();
      case "inventory": return inventory();
      case "forecast": return forecast();
      case "reports": return reports();
      case "gst": return gstReport(id||state.today.slice(0,7));
      case "gstPdf": return downloadGst(id);
      case "history": return historyView();
      case "bills": return bills();
      case "shops": return shops();
      case "excel": return await downloadExcel(id);
      case "scan": return Android.scanBill();
      case "parseBill": return window.billResult(app.querySelector("#billText").value);
      case "dues":
        app.innerHTML=button("Home","Back to Home","back")+title(esc(shopName()),"Due now")+`<section>${list(state.entries.filter(e=>e.kind==="sale"&&e.paid<e.amount&&e.due<=state.today),true)}</section>`;
        scrollTo(0,0);
        return;
      case "stopRule":
        if (!confirm("Stop future postings? Previously posted expenses will remain.")) return;
        await api("stopRecurring",{team,branch,id});
        state=await api("state",{team,branch});
        return bills();
      case "back": return await load(tab);
      case "guide": return guide();
      case "messages": return messages();
      case "match": return matchPayment();
      case "Grow": app.innerHTML=tools(); scrollTo(0,0); return;
      case "alerts": return Android.configureAlerts(state.billing);
      case "optout":
        if (!confirm("Stop all pending WhatsApp messages for this customer number?")) return;
        await api("optout",{invoice:Number(id),team});
        return await load(tab);
      case "login": case "register": return auth(op==="register");
      case "invoice": return invoice(row);
      case "print": return window.Android?Android.printInvoice():window.print();
      case "voice": return voice();
      case "payment":
        app.innerHTML=`${button("back","Back to "+tab,"back")}${title("Invoice #"+row.id,"Record payment")}<form id="entry"><h2>${esc(row.name)}</h2><input type="hidden" name="requestId" value="${crypto.randomUUID()}">
          <input type="hidden" name="kind" value="payment"><input type="hidden" name="invoice" value="${row.id}">
          <p class="due">Outstanding: ${cash(row.amount-row.paid)}</p>
          ${field("amount","Amount received (₹)",amount,((row.amount-row.paid)/100).toFixed(2))}${submit("Save payment")}</form>`;
        scrollTo(0,0);
        return;
      case "upgrade": return plans();
      case "razorStart": case "razorCheck": {
        const output=app.querySelector("#razorStatus");
        if (!output||window.Android||!state.razorTest) throw Error("Web test checkout only");
        app.inert=nav.inert=true;
        output.textContent="Checking Razorpay test subscription…";
        try {
          const result=await api(op,{level:id});
          if (result.active) return await showPersonalDashboard();
          if (result.url) {
            const link=document.createElement("a");
            link.href=result.url;
            link.target="_blank";
            link.rel="noopener noreferrer";
            link.textContent="Open Razorpay test checkout";
            output.replaceChildren(link);
          } else {
            await load("Account");
            plans();
            app.querySelector("#razorStatus").textContent=result.message;
          }
        } catch (error) {
          output.textContent="";
          throw error;
        } finally {
          app.inert=nav.inert=false;
        }
        return;
      }
      case "trial":
        app.inert=nav.inert=true;
        try {
          await api("trial",{level:id});
          await showPersonalDashboard();
        } finally {
          app.inert=nav.inert=false;
        }
        return;
      case "insights": case "marketing": {
        const question=document.querySelector("#assistant textarea");
        question.value=op==="insights"?"Compare sales, expenses and net for this month and last month. Highlight unpaid invoices.":"Draft a short WhatsApp promotion for my business. Use placeholders for the offer and date.";
        question.focus();
        return;
      }
      case "plans": return Android.plans(state.billing);
      case "restore": return Android.restore(state.billing);
      case "buy": return Android.buy(state.billing,Number(id));
      case "switch": case "personal": branch=0; team=op==="personal"||team?"":state.team; break;
      case "delete": case "logout":
        if (op==="delete"&&!confirm("Permanently delete your account and personal ledger? Cancel Google Play subscriptions separately.")) return;
        await api(op);
        window.Android?.disableAlerts?.();
        return auth(false);
      default:
        await api(op,{email:id,owner:state.invite});
        if (op==="leave") {team="";branch=0;}
    }
    await load("Account");
  } catch(e) {
    report(e.message);
    if (team) { team=""; branch=0; app.innerHTML=button("personal","Return to my workspace"); }
  }
});
load("Home").catch(e=>{if (e.message!=="Sign in to continue") report(e.message);});
