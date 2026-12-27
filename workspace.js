"use strict";
let branch=0;
const shopName=()=>state.shops.find(s=>s.id===branch)?.name||"Main shop";
const isoDay=n=>new Date(Date.parse(state.today)+86400000*n).toISOString().slice(0,10);
const totalOf=(rows,fn)=>rows.reduce((sum,r)=>sum+fn(r),0);

function period(prefix) {
  const rows=state.entries.filter(e=>e.day.startsWith(prefix));
  const sales=totalOf(rows,e=>e.kind==="sale"?e.amount:0);
  const expenses=totalOf(rows,e=>e.kind==="expense"?e.amount:0);
  const gst=totalOf(rows,e=>e.tax);
  const later=new Map();
  for (const e of state.entries) if (e.kind==="payment") later.set(e.invoice,(later.get(e.invoice)||0)+e.amount);
  const collected=totalOf(rows,e=>e.kind==="payment"?e.amount:e.kind==="sale"?e.paid-(later.get(e.id)||0):0);
  return {rows,sales,expenses,gst,net:sales-gst-expenses,collected};
}
function metrics(items) {
  return `<div class="stats">${items.map(([key,value])=>`<div><small>${key}</small><strong>${cash(value)}</strong></div>`).join("")}</div>`;
}
function shopPicker() {
  return state.shops.length?`<label class="shopPicker">Viewing shop<select name="shop"><option value="0">Main shop</option>
    ${state.shops.map(s=>`<option value="${s.id}" ${s.id===branch?"selected":""}>${esc(s.name)}</option>`).join("")}</select></label>`:"";
}
async function showPersonalDashboard() {
  team="";
  branch=0;
  await load("Home");
}
function trialExpiry() {
  return state.trialEnd&&state.plan!=="Free"?`<small>Trial ends ${new Date(state.trialEnd).toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})}</small>`:"";
}
function planOverview() {
  const plan=state.access;
  const label=team?"Team workspace":state.trial&&plan!=="Free"?"Trial":"Plan";
  let cards=[];
  if (plan==="Pro") {
    const {change,costs}=forecastTotals();
    cards=[
      ["forecast","30-day cash forecast",cash(change),"Expected change"],
      ["bills","Scheduled expenses",cash(costs),"Next 30 days"],
      ["reports","Monthly report","Excel & PDF","View and export"]
    ];
  } else if (plan==="Business") {
    const low=state.products.filter(p=>p.stock<=p.minimum).length;
    cards=[
      ["inventory","Stock room",`${state.products.length} ${state.products.length===1?"item":"items"}`,low?`${low} low stock`:"Manage inventory"],
      ["shops","Shops",String(state.shops.length+1),"Compare locations"],
      ["forecast","30-day cash forecast",cash(forecastTotals().change),"Expected change"]
    ];
  }
  return `<div class="overview ${plan.toLowerCase()}">
    <div class="row"><strong>${plan} · ${label}</strong>${team?"":button("upgrade",plan==="Free"?"Compare plans":"Change plan","planLink")}</div>
    ${team?"":trialExpiry()}
    ${cards.length?`<div class="quickcards">${cards.map(([action,name,value,hint])=>
      `<button data-action="${action}"><span>${name}</span><strong>${value}</strong><small>${hint} →</small></button>`).join("")}</div>`:""}
  </div>`;
}
function todayCard() {
  const t=period(state.today);
  const due=state.entries.filter(e=>e.kind==="sale"&&e.amount>e.paid&&e.due<=state.today);
  const morning=Number(new Intl.DateTimeFormat("en-GB",{hour:"2-digit",hourCycle:"h23",timeZone:"Asia/Kolkata"}).format(new Date()))<12;
  return `<section class="today"><div class="row"><h2>${morning?"Morning collections":"Today at a glance"}</h2><small>${dateLabel(state.today)} · IST</small></div>
    ${metrics([["Sales",t.sales],["Cash received",t.collected],["Expenses",t.expenses],["Net sales less expenses",t.net]])}
    <div class="actions">${due.length?button("dues",`Collect ${cash(totalOf(due,e=>e.amount-e.paid))} · ${due.length} due`):"<small>Nothing due today.</small>"}
      <small>Refreshes every 30 seconds</small></div></section>`;
}
function hub() {
  const tools=[
    ["history","Account","Customers","Payment history and overdue invoices"],
    ["forecast","Grow","30-day forecast","Collections versus upcoming bills"],
    ["reports","Ledger","Monthly reports","Print, save PDF or download Excel"],
    ["bills","clock","Recurring expenses","Post monthly rent and fixed bills"],
    ["inventory","Add","Stock room","Track units, restock and spot shortages"],
    ["shops","Home","Shops","Switch between separate ledgers"],
    ["gst","Ledger","Monthly GST","Review sales tax by rate and download a PDF"]
  ];
  const available=state.access==="Free"?[]:tools.filter(([action])=>state.access==="Business"||!["inventory","shops","gst"].includes(action));
  app.innerHTML=`${button("Home","Back to dashboard","back")}${title(esc(shopName()),"Business tools")}
    <div class="toolgrid">${available.map(([action,symbol,label,detail])=>{
      return `<button class="tool" data-action="${action}"><span class="tile">${icon(symbol)}</span>
        <strong>${label}</strong><small>${detail}</small></button>`;
    }).join("")}</div>
    <div class="actions">${button("Grow","Grow")}${button("guide","How it works")}${state.access==="Business"?"":button("upgrade",state.access==="Free"?"Compare plans":"Explore Business")}</div>`;
  scrollTo(0,0);
}
function toolScreen(label,body) {
  app.innerHTML=button("hub","Business tools","back")+title(esc(shopName()),label)+body;
  scrollTo(0,0);
}
function inventory() {
  const rows=state.products;
  toolScreen("Stock room",`<section><h2>Available units</h2>${rows.map(p=>`<div class="row line"><div><strong>${esc(p.name)}</strong><br><small>Alert at ${p.minimum}</small></div>
    <span class="${p.stock<=p.minimum?"warning":"badge"}">${p.stock} left</span></div>`).join("")||"<p>Add an item, then select it when recording a sale.</p>"}</section>
    ${team||state.access!=="Business"?"":`<div class="columns"><form id="product"><h2>Add item</h2>
      ${field("name","Item name","required maxlength=70")}${field("stock","Opening units",'required type=number min=0')}
      ${field("minimum","Low stock threshold",'required type=number min=0',"5")}${submit("Add item")}</form>
      ${rows.length?`<form id="restock"><h2>Receive stock</h2>${productSelect(true)}${unitsField()}<p>Restocking does not record a purchase expense.</p>${submit("Restock")}</form>`:""}</div>`}`);
}
function productSelect(required=false) {
  return `<label>Stock item<select name="product" ${required?"required":""}><option value="">${required?"Select an item":"No stock tracking"}</option>
    ${state.products.map(p=>`<option value="${p.id}">${esc(p.name)} · ${p.stock} left</option>`).join("")}</select></label>`;
}
const unitsField=()=>field("quantity","Units",'type=number min=1 required',"1");
function saleOptions() {
  if (state.access!=="Business") return "";
  return `${state.products.length?`<div class="amounts">${productSelect()}${unitsField()}</div>`:""}
    <details><summary>GST · included in sale total</summary>
    <p>Use a supported rate only after verifying tax rules. Review with your accountant.</p>
    <label>GST rate<select name="rate"><option value="">No GST breakdown</option>${[3,5,12,18,28,40].map(r=>`<option value="${r}">${r}%</option>`).join("")}</select></label>
    <div id="taxFields" hidden><label>Supply<select name="taxMode"><option>CGST + SGST</option><option>IGST</option></select></label>
    ${field("gstin","Seller GSTIN","maxlength=15")}${field("supplier","Seller legal name and address","maxlength=200")}
    ${field("buyer","Buyer address and GSTIN if registered","maxlength=200")}${field("place","Place of supply and state code","maxlength=100")}
    ${field("hsn","HSN / SAC","maxlength=8 inputmode=numeric")}<output id="estimate"></output></div></details>`;
}
function splitGst(e) {
  const igst=e.tax_mode==="IGST"?e.tax:0;
  const cgst=Math.floor((e.tax-igst)/2);
  return {cgst,sgst:e.tax-igst-cgst,igst};
}
function taxDetails(e) {
  const {cgst,sgst}=splitGst(e);
  return `${e.product?`<p>${esc(e.product)} × ${e.quantity}</p>`:""}${e.rate?`<p>${esc(e.supplier)} · GSTIN ${esc(e.gstin)}</p>
    <p>Buyer: ${esc(e.buyer)} · Supply: ${esc(e.place)}</p><p>HSN/SAC ${esc(e.hsn)} · Taxable ${cash(e.amount-e.tax)}</p>
    <p>${e.tax_mode==="IGST"?`IGST ${e.rate}%: ${cash(e.tax)}`:`CGST ${e.rate/2}%: ${cash(cgst)} · SGST ${e.rate/2}%: ${cash(sgst)}`}</p>`:""}`;
}
function bills() {
  toolScreen("Recurring expenses",`<section><h2>Monthly schedule</h2><p>Amounts post automatically on the scheduled date when the ledger is opened. This does not transfer money.</p>
    ${state.schedules.map(s=>`<div class="row line"><div><strong>${esc(s.name)} · ${cash(s.amount)}</strong><br><small>Next: ${s.next_day}</small></div>${team?"":button("stopRule:"+s.id,"Stop")}</div>`).join("")||"<small>No recurring expenses.</small>"}</section>
    ${team?"":`<form id="recurring">${field("name","Expense name",'required maxlength=70 placeholder="Shop rent"')}
    ${field("amount","Monthly cost (₹)",amount)}${field("start","First posting date",`type=date required min="${state.today}"`,state.today)}
    <p>Short months use the last available day. Stop future postings from this screen.</p>${submit("Schedule monthly expense")}</form>`}`);
}
function shops() {
  const summary=rows=>metrics([["Sales",totalOf(rows,r=>r.sales)],["Expenses",totalOf(rows,r=>r.expenses)],["Recorded profit",totalOf(rows,r=>r.sales-r.gst-r.expenses)],["Outstanding",totalOf(rows,r=>r.outstanding)]]);
  toolScreen("Shops",`<section>${shopPicker()||"Main shop"}<p>Each shop has its own entries, inventory and schedules. Team access covers all shops. AI insights use personal totals across shops.</p>
    ${state.shops.length?`<h2>All shops · all time</h2>${summary(state.portfolio)}
      ${[{id:0,name:"Main shop"},...state.shops].map(s=>`<details><summary>${esc(s.name)}</summary>${summary(state.portfolio.filter(r=>r.branch===s.id))}</details>`).join("")}`:""}</section>
    ${team?"":`<form id="branch">${field("name","New shop name","required maxlength=70")}${submit("Create shop")}</form>`}`);
}
function historyView() {
  const groups=new Map();
  for (const e of state.entries) {
    if (e.kind!=="sale") continue;
    const key=e.phone||e.name.toLowerCase();
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(e);
  }
  toolScreen("Customer history",`<section><p>Grouped by phone, or by name when a phone is missing. Check invoice numbers for shared names.</p>
    ${Array.from(groups.values(),sales=>{
      const e=sales[0],ids=new Set(sales.map(s=>s.id));
      const payments=state.entries.filter(r=>r.kind==="payment"&&ids.has(r.invoice));
      const due=totalOf(sales,r=>r.amount-r.paid);
      const late=sales.filter(s=>s.amount>s.paid&&s.due<state.today).length;
      return `<details><summary>${esc(e.name)} · ${cash(due)} due · ${late} overdue</summary>
        <p>${esc(e.phone)} · ${sales.length} sales · ${cash(totalOf(sales,s=>s.paid))} received</p>
        ${sales.map(s=>`<p>#${s.id} · ${s.day} · ${cash(s.amount)} · ${cash(s.paid)} paid ${button("invoice:"+s.id,"Invoice")}</p>`).join("")}
        ${payments.map(p=>`<p>${p.day} · Invoice #${p.invoice} · Received ${cash(p.amount)}</p>`).join("")}</details>`;
    }).join("")||"Record a customer sale to start."}</section>`);
}
function forecastTotals() {
  const end=isoDay(30);
  const open=state.entries.filter(e=>e.kind==="sale"&&e.amount>e.paid&&e.due<=end);
  const incoming=totalOf(open.filter(e=>e.due>state.today),e=>e.amount-e.paid);
  const overdue=totalOf(open.filter(e=>e.due<=state.today),e=>e.amount-e.paid);
  let costs=0;
  for (const rule of state.schedules) {
    let day=rule.next_day;
    while(day<=end) {
      costs+=rule.amount;
      const d=new Date(day);
      const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+2,0));
      last.setUTCDate(Math.min(last.getUTCDate(),rule.anchor));
      day=last.toISOString().slice(0,10);
    }
  }
  return {end,incoming,overdue,costs,change:incoming-costs};
}
function forecast() {
  const {end,incoming,overdue,costs}=forecastTotals();
  toolScreen("30-day cash forecast",`<section><h2>${isoDay(1)} to ${end}</h2>
    ${metrics([["Invoices coming due",incoming],["Scheduled expenses",costs],["Expected change",incoming-costs],["Due now · excluded",overdue]])}
    <aside>${incoming<costs?`Prepare for a possible ${cash(costs-incoming)} shortfall.`:"Scheduled receipts cover scheduled bills if collected on time."}</aside>
    <p>Projection, not a bank balance. Assumes all upcoming invoices are paid on time, with no new sales or unplanned costs.</p></section>`);
}
function reports(month=state.today.slice(0,7)) {
  const p=period(month);
  toolScreen("Monthly report",`<section class="report">${field("month","Report month",'type=month required',month)}<h2>${esc(state.business)} · ${esc(shopName())} · ${month}</h2>
    ${metrics([["Gross sales",p.sales],["GST included",p.gst],["Expenses",p.expenses],["Sales less GST & expenses",p.net],["Cash received",p.collected]])}
    <div class="actions">${button("print","Print / Save PDF")}${button("excel:"+month,"Download Excel")}${state.access==="Business"?button("gst:"+month,"Monthly GST"):""}</div>
    ${p.rows.map(e=>`<div class="row line"><div>${esc(e.name)}<br><small>${e.day} · ${e.kind} #${e.id}</small></div>${cash(e.amount)}</div>`).join("")||"No activity this month."}</section>`);
}
function monthlyGst(month) {
  if (state.access!=="Business") throw Error("Monthly GST requires Business access.");
  const sales=period(month).rows.filter(e=>e.kind==="sale");
  const invoices=sales.filter(e=>e.rate);
  const missing=sales.filter(e=>!e.rate);
  const sums=rows=>({
    count:rows.length, taxable:totalOf(rows,e=>e.amount-e.tax), tax:totalOf(rows,e=>e.tax),
    cgst:totalOf(rows,e=>splitGst(e).cgst), sgst:totalOf(rows,e=>splitGst(e).sgst),
    igst:totalOf(rows,e=>splitGst(e).igst)
  });
  const rates=[...new Set(invoices.map(e=>e.rate))].sort((a,b)=>a-b)
    .map(rate=>({rate,...sums(invoices.filter(e=>e.rate===rate))}));
  const ids=[...new Set(invoices.map(e=>e.gstin))];
  return {sales,invoices,missing,rates,...sums(invoices),
    seller:ids.length===1?`GSTIN ${ids[0]}`:ids.length?`Combined across ${ids.length} seller GSTINs`:"No GST invoices",
    review:`${missing.length} sales without GST details (${cash(totalOf(missing,e=>e.amount))}) excluded from tax totals.`};
}
const gstNote="Output GST by invoice date, including unpaid sales. No input tax credits deducted. Not a GST return.";
function gstReport(month) {
  const g=monthlyGst(month);
  toolScreen("Monthly GST",`<section class="report gst">
    ${field("gstMonth","GST month","type=month required",month)}
    <h2>${esc(state.business)} · ${esc(shopName())} · ${month}</h2>
    <small>${esc(g.seller)} · ${g.count} GST invoices</small>
    ${metrics([["Output GST",g.tax],["Taxable sales",g.taxable],["CGST",g.cgst],["SGST",g.sgst],["IGST",g.igst]])}
    <p>${gstNote}</p>
    ${g.sales.length?`<div class="actions">${button("gstPdf:"+month,"Download GST PDF","primary")}${button("print","Print with invoices")}</div>`:"<p>No sales in this month. Choose another month.</p>"}
    ${g.missing.length?`<aside>${g.review}</aside>`:""}
    ${g.rates.length?"<h2>GST by rate</h2>":""}
    ${g.rates.map(r=>`<div class="line row"><div><strong>${r.rate}% · ${r.count} invoices</strong><br><small>Taxable ${cash(r.taxable)}</small></div><strong>${cash(r.tax)} GST</strong></div>`).join("")}
    ${g.sales.length?"<h2>Sales register</h2>":""}
    ${g.sales.map(e=>`<div class="line row"><div><strong>#${e.id} · ${esc(e.name)}</strong><br><small>${e.day} · ${cash(e.amount)} gross</small><br>
      <small>${e.rate?`${esc(e.gstin)} · HSN/SAC ${esc(e.hsn)} · ${e.rate}% ${esc(e.tax_mode)} · ${cash(e.tax)}`:"No GST details"}</small></div>
      ${button("invoice:"+e.id,"Invoice")}</div>`).join("")}</section>`);
}

function downloadGst(month) {
  const g=monthlyGst(month);
  const canvas=document.createElement("canvas");
  canvas.width=1240;
  canvas.height=1754;
  const ctx=canvas.getContext("2d");
  const text=(value,x,y,size=30,bold=false,right=false)=>{
    ctx.font=`${bold?"bold ":""}${size}px sans-serif`;
    ctx.textAlign=right?"right":"left";
    ctx.fillText(value,x,y,right?x-80:1160-x);
  };
  ctx.fillStyle="white";
  ctx.fillRect(0,0,1240,1754);
  ctx.fillStyle="#075643";
  text("MONTHLY GST   /   "+month,80,110,38,true);
  text(state.business,80,200,54,true);
  text(shopName()+" · "+g.seller,80,265);
  ctx.fillStyle="#d7f4e9";
  ctx.fillRect(64,320,1112,160);
  ctx.fillStyle="#075643";
  text("Output GST",90,415,38,true);
  text(cash(g.tax),1140,415,50,true,true);
  ctx.fillStyle="#20273b";
  [["GST invoices",g.count],["Taxable sales",cash(g.taxable)],["CGST",cash(g.cgst)],
   ["SGST",cash(g.sgst)],["IGST",cash(g.igst)],["Gross incl. GST on these invoices",cash(g.taxable+g.tax)]]
    .forEach(([label,value],i)=>{text(label,80,555+i*64);text(value,1160,555+i*64,31,true,true);});
  const row=(cells,y,bold)=>cells.forEach((v,i)=>text(v,[80,335,760,1160][i],y,28,bold,i!==0));
  row(["Rate","Invoices","Taxable sales","Output GST"],1000,true);
  g.rates.forEach((r,i)=>row([r.rate+"%",r.count,cash(r.taxable),cash(r.tax)],1070+i*62,false));
  text(g.review,80,1540,27,true);
  text(gstNote,80,1610,26);
  text("BusinessManager   /   INR",80,1690,24);
  const file=pagePdf(canvas);
  if (window.Android?.saveGstPdf) {
    const reader=new FileReader();
    reader.onload=()=>Android.saveGstPdf(reader.result.split(",")[1],month);
    reader.onerror=()=>report("Could not read GST PDF");
    reader.readAsDataURL(file);
  } else if (window.Android) Android.printInvoice();
  else downloadFile(file,`GST-${month}-shop-${branch}.pdf`);
}

// Embed one A4 image so the PDF keeps the device's Indic fonts without a remote service.
function pagePdf(canvas) {
  const jpeg=Uint8Array.from(atob(canvas.toDataURL("image/jpeg",0.95).split(",")[1]),c=>c.charCodeAt(0));
  const chunks=["%PDF-1.4\n"], offsets=[];
  const size=()=>chunks.reduce((sum,c)=>sum+c.length,0);
  function object(...parts) {
    offsets.push(size());
    chunks.push(`${offsets.length} 0 obj\n`,...parts,"\nendobj\n");
  }
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img 4 0 R >> >> /Contents 5 0 R >>");
  object(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,jpeg,"\nendstream");
  const draw="q 595 0 0 842 0 0 cm /Img Do Q";
  object(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
  const xref=size();
  chunks.push("xref\n0 6\n0000000000 65535 f \n",...offsets.map(n=>`${String(n).padStart(10,"0")} 00000 n \n`),
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks,{type:"application/pdf"});
}

async function downloadExcel(month) {
  const response=await fetch("/api/export",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({month,team,branch})});
  if (!response.ok) throw Error((await response.json()).error);
  const file=await response.blob();
  if (window.Android?.saveWorkbook) {
    const reader=new FileReader();
    reader.onload=()=>Android.saveWorkbook(reader.result.split(",")[1]);
    reader.onerror=()=>report("Could not read workbook");
    reader.readAsDataURL(file);
    return;
  }
  downloadFile(file,`ledger-${month}.xlsx`);
}
function downloadFile(file,name) {
  const link=document.createElement("a");
  link.href=URL.createObjectURL(file);
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}

function showTax() {
  const form=app.querySelector("#entry");
  const rate=Number(form.elements.rate.value);
  const fields=app.querySelector("#taxFields");
  fields.hidden=!rate;
  for (const input of fields.querySelectorAll("input")) input.required=!!rate;
  const gross=Math.round(Number(form.elements.amount.value)*100);
  const tax=Math.round(gross*rate/(100+rate));
  fields.querySelector("output").textContent=Number.isSafeInteger(gross)&&gross>0?
    `Taxable ${cash(gross-tax)} + GST ${cash(tax)} = ${cash(gross)}`:"Enter the total including tax.";
}
  const speechExamples={
    "en-IN":"Ramesh amount 5000 paid 3000",
    "hi-IN":"रमेश राशि 5000 भुगतान 3000",
    "te-IN":"రమేష్ మొత్తం 5000 చెల్లింపు 3000",
    "ta-IN":"ரமேஷ் தொகை 5000 செலுத்தியது 3000"
  };
  function dictation(kind) {
    return `<details class="speech"><summary>Voice entry · English, हिन्दी, తెలుగు, தமிழ்</summary>
      <label>Speech language<select name="language"><option value="en-IN">English</option><option value="hi-IN">हिन्दी</option>
      <option value="te-IN">తెలుగు</option><option value="ta-IN">தமிழ்</option></select></label>
      <aside>${button("voice","Dictate entry")}<small>Example: <span id="example">${kind==="sale"?speechExamples["en-IN"]:"Fuel amount 500"}</span>. Review the figures. For expenses omit the paid part.</small></aside></details>`;
  }
  function parseSpeech(phrase) {
    const text=phrase.replaceAll(",","").replace(/[०-९౦-౯௦-௯]/g,c=>
      String(c.charCodeAt(0)-(c<"௦"?0x966:c<"౦"?0xbe6:0xc66)));
    return text.match(/^(.+?)\s+(?:amount|राशि|మొత్తం|தொகை)\s+₹?(\d+(?:\.\d{1,2})?)(?:\s+(?:paid|भुगतान|చెల్లింపు|செலுத்தியது)\s+₹?(\d+(?:\.\d{1,2})?))?[.।]?$/i);
  }
  function billScanner() {
    return `<details><summary>Scan expense bill</summary>
      ${window.Android?.scanBill?button("scan","Choose bill photo"):window.TextDetector?
        '<label>Bill photo<input type="file" id="billImage" accept="image/*" capture="environment"></label>':
        "<p>Photo recognition requires the Android app or a supported browser. Paste receipt text below.</p>"}
      <textarea id="billText" aria-label="Receipt text" placeholder="Cafe North&#10;Grand total ₹1,250.50"></textarea>
      ${button("parseBill","Extract total")}<small id="scanStatus" role="status"></small></details>`;
  }
  async function readBill(file) {
    const image=await createImageBitmap(file);
    try {
      const lines=await new TextDetector().detect(image);
      window.billResult(lines.map(line=>line.rawValue).join("\n"));
    } finally { image.close(); }
  }
  window.billResult=text=>{
    const form=app.querySelector("#entry");
    if (!form?.querySelector("#billText")) return;
    form.querySelector("#billText").value=text;
    const values=Array.from(text.matchAll(/^\s*(?:grand total|total(?: amount)?|amount payable|net payable)\s*[:=-]?\s*(?:₹|INR|Rs\.?)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*$/gim),m=>m[1].replaceAll(",",""));
    if (!values.length||new Set(values).size>1) {
      form.elements.amount.value="";
      return report("No single clear total found. Check the receipt and enter the amount manually.");
    }
    report("");
    form.elements.amount.value=values[0];
    const merchant=text.trim().split("\n")[0].trim();
    if (!form.elements.detail.value) form.elements.detail.value=merchant.slice(0,200);
    form.querySelector("#scanStatus").textContent="Total extracted. Verify the category and amount before saving.";
  };

  let refreshing=false;
  setInterval(async()=>{
    const screen=app.querySelector(".dashboard");
    if (!screen||document.hidden||refreshing||app.inert||app.contains(document.activeElement)) return;
    const previous=state;
    refreshing=true;
    try {
      const updated=await api("state",{team,branch});
      if (screen.isConnected&&previous===state&&JSON.stringify(previous)!==JSON.stringify(updated)) {
        const y=scrollY;
        state=updated;
        render("Home");
        scrollTo(0,y);
      }
    } catch(error) {
      if (screen.isConnected) report("Could not refresh: "+error.message);
    } finally {refreshing=false;}
  },30000);
