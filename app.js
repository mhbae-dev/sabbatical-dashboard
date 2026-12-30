(function(){
const CATS = [
  {k:"Flights", c:"--c1"},{k:"Accommodation", c:"--c2"},{k:"Food", c:"--c3"},
  {k:"Local transport", c:"--c4"},{k:"Trains & intercity", c:"--c8"},{k:"Activities", c:"--c5"},{k:"Shopping & misc", c:"--c7"},{k:"Insurance & admin", c:"--c6"}
];
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const gbp = (n,dp) => { const d = dp ?? (Math.abs(n%1)>0.001 ? 2 : 0); return (n<0?"−":"")+"£"+Math.abs(n).toLocaleString("en-GB",{minimumFractionDigits:d,maximumFractionDigits:d}); };
const sum = (a,f) => a.reduce((t,x)=>t+(f(x)||0),0);
const D = iso => new Date(iso+"T00:00:00");
const fmtD = (iso,o={day:"numeric",month:"short"}) => D(iso).toLocaleDateString("en-GB",o);
const addD = (iso,n) => { const d=new Date(iso+"T00:00:00Z"); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); };
const short = w => String(w||"").split(" – ")[0].split(" · ")[0].split(" (")[0];
const code = s => (String(s||"").match(/\b[A-Z]{3}\b/)||[""])[0];
const now = new Date(); const today = new Date(now.getFullYear(),now.getMonth(),now.getDate());
const $ = id => document.getElementById(id);

// ---------- tabs
const TABS = ["daily","spending","overview","stays","flights","budget","wishlist"];
function showTab(t, focus){
  if (t==="food") t = "daily";
  if(!TABS.includes(t)) t = "daily";
  document.querySelectorAll(".tab").forEach(b=>{ const on=b.dataset.tab===t; b.setAttribute("aria-selected",on); b.tabIndex = on?0:-1; if(on&&focus) b.focus(); });
  TABS.forEach(x=>$("p-"+x).hidden = x!==t);
  currentTab = t; try{ localStorage.setItem("sabbatical-tab",t); }catch(e){} try{ history.replaceState(null,"","#"+t); }catch(e){}
  if (t==="daily" && MODEL) renderDaily(MODEL);
  if (t==="spending" && MODEL) renderSpending(MODEL);
  if (t==="wishlist") renderWishlist();
}
document.querySelector(".tabs").addEventListener("click",e=>{ const b=e.target.closest(".tab"); if(b) showTab(b.dataset.tab); });
document.querySelector(".tabs").addEventListener("keydown",e=>{
  if(!["ArrowRight","ArrowLeft"].includes(e.key)) return;
  const cur = TABS.indexOf(document.querySelector('.tab[aria-selected="true"]').dataset.tab);
  showTab(TABS[(cur + (e.key==="ArrowRight"?1:TABS.length-1)) % TABS.length], true); e.preventDefault();
});

// ---------- duplicates
const DAILY_LINES = new Set(["Food","Local transport","Activities","Shopping & misc"]);
const amtClose = (x,y) => Math.abs(x-y) <= Math.max(0.05, 0.01*Math.abs(y));
// a Tracker row (s) and a log entry (e) for the same spend: same Budget line, same amount, same day
// (or within a week for bookings like hotels, flights, trains and admin, which are often typed with a different date)
function isTwin(s, e){
  const line = DCAT[e.cat]?.budgetCat; if (!line || s.cat!==line || !s.date || !/^\d{4}-/.test(s.date)) return false;
  if (!amtClose(s.amt, e.gbp)) return false;
  const dd = Math.abs((D(s.date)-D(e.date))/864e5);
  return DAILY_LINES.has(line) ? dd<1 : dd<=7;
}
// two log entries that look like the same spend logged twice
const sameSpend = (a,b) => a.id!==b.id && a.date===b.date && DCAT[a.cat]?.budgetCat===DCAT[b.cat]?.budgetCat &&
  (amtClose(a.gbp,b.gbp) || (a.currency && a.currency===b.currency && +a.amount===+b.amount));
function logTwinOf(e, list){ return list.find(x=>sameSpend(x,e) && ((x.ts||"")<(e.ts||"") || ((x.ts||"")===(e.ts||"") && x.id<e.id))); }

// ---------- model
function build(doc){
  const d = doc.data;
  const stops = d.stops.map(s=>{
    const st = s.hotel?.status || "To book";
    const cls = st==="Booked" ? "booked" : /friend|host/i.test(st) ? "host" : "todo";
    const acc=s.nights*s.accN, food=s.nights*s.foodD;
    const notes = [s.hotel?.notes, s.note].filter(Boolean).join(" ");
    let meal = cls==="host" ? "With friends" : /incl\.? (meals|dinner)|meals incl/i.test(s.hotel?.notes||"") ? "Meals incl." : "";
    if (s.nights===1 && s.start===d.stops[0].start) meal = meal || "Land late";
    const cur = s.country==="Malaysia & Singapore" && /singapore/i.test(s.where) ? ["MYR","SGD"] : (COUNTRY_CUR[s.country]||[]);
    return {...s, st, cls, acc, food, total:acc+food+s.trans+s.act+s.misc+s.rail, meal, cur};
  });
  // a leg whose Status mentions "cancel" (e.g. "Cancelling — £200 refund") is off the route but its cost (a refund) still counts
  const allFlights = d.flights.map(f=>({...f, booked:/^booked$/i.test(f.status||""), cancelled:/cancel/i.test(f.status||"")}));
  const flights = allFlights.filter(f=>!f.cancelled);
  const groups=[]; stops.forEach(s=>{ const g=groups[groups.length-1]; if(g&&g.country===s.country){g.nights+=s.nights;g.total+=s.total;g.food+=s.food;g.stops.push(s);} else groups.push({country:s.country,start:s.start,nights:s.nights,total:s.total,food:s.food,stops:[s]}); });
  const planned = {
    "Flights": sum(allFlights,f=>f.cost), "Accommodation": sum(stops,s=>s.acc), "Food": sum(stops,s=>s.food),
    "Local transport": sum(stops,s=>s.trans), "Trains & intercity": sum(stops,s=>s.rail), "Activities": sum(stops,s=>s.act), "Shopping & misc": sum(stops,s=>s.misc), "Insurance & admin": sum(d.admin,a=>a.amt)
  };
  const LOG = logEntries();
  // Tracker rows copied from the log (Log ID in column J) are counted once, from the log, which is always the newer copy
  const logIds = new Set(LOG.map(e=>e.id));
  const spend0 = d.spend.filter(s=>!(s.logId && logIds.has(s.logId)));
  // A row typed into the Tracker that matches a logged spend is the same spend: count it once (from the log).
  // The next Tracker sync merges them in the spreadsheet too (scripts/sync_tracker.py, same rule).
  const manual = spend0.filter(s=>!s.logId);
  const bookingTwin = s => { if (DAILY_LINES.has(s.cat)) return false;
    const es = LOG.filter(e=>DCAT[e.cat]?.budgetCat===s.cat && amtClose(s.amt,e.gbp)), ss = manual.filter(x=>x.cat===s.cat && amtClose(x.amt,s.amt));
    return es.length===1 && ss.length===1; };
  const dupRows = manual.filter(s=>LOG.some(e=>isTwin(s,e)) || bookingTwin(s));
  const spend = spend0.filter(s=>!dupRows.includes(s));
  const committed={}; CATS.forEach(c=>committed[c.k]=sum(spend.filter(s=>s.cat===c.k),s=>s.amt) + sum(LOG.filter(e=>DCAT[e.cat]?.budgetCat===c.k),e=>e.gbp));
  const other = sum(spend.filter(s=>!CATS.some(c=>c.k===s.cat)),s=>s.amt);
  const totalPlan = sum(CATS,c=>planned[c.k]);
  const logTotal = sum(LOG,e=>e.gbp);
  const totalCommitted = sum(spend,s=>s.amt) + logTotal;
  const nights = sum(stops,s=>s.nights);
  return {doc, d:{...d, spend}, dupRows, budget:d.budget, stops, flights, allFlights, groups, planned, committed, other, totalPlan, totalCommitted,
    buffer:d.budget-totalPlan, nights, logTotal, logCount:LOG.length, ground:sum(stops,s=>s.total)};
}

// ---------- render
let MODEL = null;
function render(M){
  MODEL = M;
  renderHeader(M); renderOverview(M); renderStays(M); renderFlights(M); renderBudget(M);
  if (!$("p-daily").hidden) renderDaily(M);
  if (!$("p-spending").hidden) renderSpending(M);
}

function renderHeader(M){
  $("subtitle").textContent = M.d.tripSubtitle || "";
  const f0 = M.flights[0], fl = M.flights[M.flights.length-1];
  const depart = f0 ? D(f0.date) : today, home = fl ? D(fl.date) : today;
  const dd = Math.round((depart - today)/864e5);
  if (dd > 0) { $("cd-num").textContent = dd; $("cd-lbl").textContent = (dd===1?"day":"days")+` until ${code(f0.from)} → ${code(M.flights[1]?.to||f0.to)}`; }
  else if (today <= home) { const day = Math.round((today-depart)/864e5)+1; $("cd-num").textContent = "Day "+day; $("cd-lbl").textContent = `of ${Math.round((home-depart)/864e5)+1} on the road`; }
  else { $("cd-num").textContent = "Home"; $("cd-lbl").textContent = "Welcome back"; }
  // route: destination codes, skipping same-day transit hubs
  const codes=[code(f0?.from)];
  M.flights.forEach((f,i)=>{ const n=M.flights[i+1]; const to=code(f.to); if(n && code(n.from)===to && n.date===f.date) return; if(n && code(n.from)===to && (D(n.date)-D(f.date))/864e5<=1 && f.booking===n.booking) return; codes.push(to); });
  $("route").innerHTML = codes.filter(Boolean).map((c,i,a)=>`<span class="code${c==="LHR"?" home":""}">${c}</span>`+(i<a.length-1?'<span class="arr">→</span>':"")).join("");
  $("tab-overview").innerHTML = "Overview" + (M.buffer<0 ? '<span class="badge">Over</span>' : "");
}

function renderOverview(M){
  const B=M.budget, v=$("verdict");
  if (M.buffer < 0) {
    v.className="verdict";
    v.innerHTML = `<div class="icon" aria-hidden="true">!</div><div><strong>The plan is ${gbp(-M.buffer)} over budget</strong><p>Estimates add up to ${gbp(M.totalPlan)} against your ${gbp(B)} budget, with no contingency left. Trimming about ${gbp(Math.ceil((-M.buffer+200)/10)*10,0)} gets you back to a £200 cushion.</p></div>`;
  } else {
    v.className = "verdict ok";
    v.innerHTML = `<div class="icon" aria-hidden="true">✓</div><div><strong>The plan fits with a ${gbp(M.buffer)} buffer</strong><p>Estimates add up to ${gbp(M.totalPlan)} against your ${gbp(B)} budget.${M.buffer<200?" That's under the £200 cushion your spreadsheet asks for.":""}</p></div>`;
  }
  // money set aside for a "Final week" stop that hasn't started: its ground costs + its flights still to book
  const fw = M.stops.find(s=>/^final week/i.test(s.where) && D(s.start)>today);
  const fwCost = fw ? fw.total + sum(M.flights.filter(f=>!f.booked && /^final week/i.test(f.booking||"")),f=>f.cost) : 0;
  const k = [
    {l:"Total budget",v:gbp(B),n:`${M.nights} nights · ${M.groups.length} legs`},
    {l:"Planned spend",v:gbp(Math.round(M.totalPlan),0),n:M.buffer<0?`${gbp(-M.buffer)} over budget`:`${gbp(M.buffer)} under budget`,cls:M.buffer<0?"crit":""},
    {l:"Committed so far",v:gbp(M.totalCommitted),n:`${Math.round(M.totalCommitted/B*100)}% of budget · ${M.d.spend.length} payments`},
    {l:"Left in the pot",v:gbp(B-M.totalCommitted),n:fw?`${gbp(B-M.totalCommitted-fwCost)} after about ${gbp(fwCost)} for the final week`:`Plan still needs ${gbp(M.totalPlan-M.totalCommitted)}`}
  ];
  $("kpis").innerHTML = k.map(x=>`<div class="kpi ${x.cls||""}"><div class="eyebrow">${x.l}</div><div class="v">${x.v}</div><div class="n">${x.n}</div></div>`).join("");

  // next up: urgent flights to book, then open checklist items
  const items = [];
  M.flights.filter(f=>!f.booked && /this week|now|asap/i.test(f.by||"")).forEach(f=>items.push([`Book ${code(f.from)} → ${code(f.to)} flight (${fmtD(f.date)})`, f.by, true]));
  const ticked = new Set(metaEntries("taskDone").map(x=>x.key));
  M.d.todo.filter(t=>!t.done && !ticked.has("todo:"+t.task)).forEach(t=>items.push([t.task, t.due||"", /this week|asap|today/i.test(t.due||"")]));
  const shown = items.slice(0,8);
  $("todo").innerHTML = shown.length ? shown.map(([t,w,u])=>`<li><span>${esc(t)}</span><span class="when chip ${u?"urgent":"todo"}">${esc(w)}</span></li>`).join("") + (items.length>8?`<li class="note">+ ${items.length-8} more on the checklist tab of your spreadsheet</li>`:"") : `<li class="note">Nothing open. Everything on your checklist is ticked.</li>`;

  // booking progress
  const bookable = M.stops.filter(s=>s.cls!=="host"), sb = bookable.filter(s=>s.cls==="booked");
  const fb = M.flights.filter(f=>f.booked);
  const accLeft = sum(bookable.filter(s=>s.cls!=="booked"),s=>s.acc), fLeft = sum(M.flights.filter(f=>!f.booked),f=>f.cost);
  const row = (label, done, total, n, color) => `<div class="prog-row"><div class="top"><b>${label}</b><span>${done} of ${total}</span></div><div class="meter" role="img" aria-label="${done} of ${total}"><div style="width:${total?done/total*100:0}%;background:var(${color})"></div></div><div class="n">${n}</div></div>`;
  const nextStay = bookable.find(s=>s.cls!=="booked");
  $("prog").innerHTML =
    row("Stays booked", sb.length, bookable.length, `${gbp(accLeft)} of accommodation still to book${nextStay?` · next: ${esc(short(nextStay.where))} from ${fmtD(nextStay.start)}`:""}`, "--c2") +
    row("Flights booked", fb.length, M.flights.length, `${gbp(fLeft)} of flights still to book`, "--c1") +
    row("Budget committed", Math.round(M.totalCommitted), Math.round(M.totalPlan), `${gbp(M.totalCommitted)} paid or booked of the ${gbp(Math.round(M.totalPlan),0)} plan`, "--accent").replace(/(\d+) of (\d+)<\/span>/, `${Math.round(M.totalCommitted/M.totalPlan*100)}%</span>`);
}

// ---------- daily budget
const DEFAULT_RATES = {KRW:1790, JPY:208, VND:34430, THB:44.4, MYR:5.4, SGD:1.69, TWD:42.1};
const CUR = {GBP:{sym:"£",step:0.01},KRW:{sym:"₩",step:500},JPY:{sym:"¥",step:100},VND:{sym:"₫",step:5000},THB:{sym:"฿",step:10},MYR:{sym:"RM",step:1},SGD:{sym:"S$",step:1},TWD:{sym:"NT$",step:10}};
const COUNTRY_CUR = {"Korea":["KRW"],"Japan":["JPY"],"Vietnam":["VND"],"Thailand":["THB"],"Malaysia & Singapore":["MYR"],"Taiwan":["TWD"]};
let RATES = {...DEFAULT_RATES};
try { const saved = JSON.parse(localStorage.getItem("sabbatical-rates")||"null"); if (saved) RATES = {...RATES, ...saved}; } catch(e){}
const rate = c => c==="GBP" ? 1 : RATES[c];
const local = (g, c) => { const x=CUR[c]; if(!x || c==="GBP") return ""; const v=Math.round(g*RATES[c]/x.step)*x.step; return x.sym+v.toLocaleString("en-GB"); };
const localOf = (g, s) => (s?.cur||[]).map(c=>local(g,c)).filter(Boolean).join(" · ");
const fmtLocal = (amt, c) => (CUR[c]?.sym||c+" ") + Number(amt).toLocaleString("en-GB",{maximumFractionDigits: c==="GBP"?2:0});

// Log categories: one per Budget-tab line. The first four have a daily allowance (from the Itinerary);
// the rest are logged against their Budget line but sit outside the day's "left to spend".
const DCATS = [
  {k:"food", label:"Food", c:"--c3", budgetCat:"Food", daily:true},
  {k:"transport", label:"Local transport", c:"--c4", budgetCat:"Local transport", daily:true},
  {k:"other", label:"Activities", c:"--c5", budgetCat:"Activities", daily:true},
  {k:"shop", label:"Shopping & misc", c:"--c7", budgetCat:"Shopping & misc", daily:true},
  {k:"accom", label:"Accommodation", c:"--c2", budgetCat:"Accommodation", daily:false},
  {k:"flights", label:"Flights", c:"--c1", budgetCat:"Flights", daily:false},
  {k:"rail", label:"Trains & intercity", c:"--c8", budgetCat:"Trains & intercity", daily:false},
  {k:"admin", label:"Insurance & admin", c:"--c6", budgetCat:"Insurance & admin", daily:false}
];
const DAILY_CATS = DCATS.filter(c=>c.daily);
const isDaily = e => !!DCAT[e.cat]?.daily;
const DCAT = Object.fromEntries(DCATS.map(c=>[c.k,c]));

// Spending kinds: finer than the budget lines; each one rolls up into exactly one log category above
const KINDS = [
  {k:"meals",      e:"🍜", chip:"Meals",      label:"Meals",               cat:"food",      c:"--k1"},
  {k:"coffee",     e:"☕", chip:"Coffee",     label:"Coffee & cafés",      cat:"food",      c:"--k2"},
  {k:"drinks",     e:"🍺", chip:"Drinks",     label:"Drinks & nights out", cat:"food",      c:"--k3"},
  {k:"groceries",  e:"🛒", chip:"Groceries",  label:"Groceries & snacks",  cat:"food",      c:"--k4"},
  {k:"transport",  e:"🚇", chip:"Transport",  label:"Transport",           cat:"transport", c:"--k5"},
  {k:"activities", e:"🎟️", chip:"Activities", label:"Activities",          cat:"other",     c:"--k6"},
  {k:"shopping",   e:"🛍️", chip:"Shopping",   label:"Shopping",            cat:"shop",      c:"--k7"},
  {k:"essentials", e:"🧴", chip:"Essentials", label:"Essentials",          cat:"shop",      c:"--k8"},
  {k:"misc",       e:"✨", chip:"Other",      label:"Other",               cat:"shop",      c:"--k9"},
  {k:"hotel",      e:"🏨", chip:"Hotel",      label:"Accommodation",       cat:"accom",     c:"--c2"},
  {k:"flight",     e:"✈️", chip:"Flight",     label:"Flights",             cat:"flights",   c:"--c1"},
  {k:"train",      e:"🚄", chip:"Train / coach", label:"Trains & intercity", cat:"rail",     c:"--c8"},
  {k:"admin",      e:"📄", chip:"Visa & admin", label:"Insurance, visas & admin", cat:"admin", c:"--c6"}
];
const KIND = Object.fromEntries(KINDS.map(x=>[x.k,x]));
// Older entries have no kind yet: guess one from the note, within the budget line they were logged under
const KIND_WORDS = [
  ["coffee", /coffee|caf[eé]|latte|americano|espresso|cappuccino|flat white|mocha|starbucks|커피|카페/i],
  ["drinks", /beer|soju|makgeolli|sake|wine|cocktail|highball|\bbar\b|\bpub\b|izakaya|whisk|맥주|소주/i],
  ["groceries", /grocer|\bmart\b|supermarket|7-?eleven|gs25|\bcu\b|lawson|family ?mart|konbini|convenience|snack|water|\beggs?\b|fruit|bread|milk|juice/i],
  ["essentials", /\be?sim\b|laundry|pharmac|toiletr|olive young|haircut|medicine|atm|\bfee\b|sunscreen|shampoo/i],
  ["shopping", /shop|clothes|souvenir|gift|uniqlo|daiso|book|muji/i],
  ["activities", /ticket|museum|tour|entry|admission|temple|palace|onsen|spa|class|show|cinema|gym|massage|gallery|park/i],
  ["transport", /taxi|uber|grab|\bbus\b|metro|subway|train|ktx|shinkansen|t-?money|suica|ferry|kakao ?t/i]
];
function kindOf(e){
  if (e.kind && KIND[e.kind]) return e.kind;
  if (e.cat==="transport") return "transport";
  if (e.cat==="accom") return "hotel";
  if (e.cat==="flights") return "flight";
  if (e.cat==="rail") return "train";
  if (e.cat==="admin") return "admin";
  // "other" used to cover activities, shopping, essentials and everything else
  const group = e.cat==="other" ? ["other","shop"] : [e.cat];
  const n = e.note || "";
  for (const [k,re] of KIND_WORDS) if (group.includes(KIND[k].cat) && re.test(n)) return k;
  return e.cat==="food" ? "meals" : e.cat==="other" ? "activities" : "misc";
}
// The kind decides the category, so a spend always lands on the matching Budget line
const normEntry = e => { const kind = kindOf(e); return {...e, kind, cat:KIND[kind].cat}; };
const chip = (x,i) => `<input type="radio" name="log-kind" id="kind-${x.k}" value="${x.k}"${i?"":" checked"}><label for="kind-${x.k}"><span class="em" aria-hidden="true">${x.e}</span>${x.chip}</label>`;
$("kind-ctl").insertAdjacentHTML("beforeend",
  KINDS.filter(x=>DCAT[x.cat].daily).map(chip).join("") +
  `<span class="kind-sep">Not from the daily budget – counts on its own Budget line</span>` +
  KINDS.filter(x=>!DCAT[x.cat].daily).map((x)=>chip(x,1)).join(""));
$("kind-ctl").insertAdjacentHTML("afterend", `<div class="kind-hint" id="kind-hint" aria-live="polite"></div>`);
function updateKindHint(){
  const k = (document.querySelector('input[name="log-kind"]:checked')||{}).value; const c = k && DCAT[KIND[k].cat];
  const f = (document.querySelector('input[name="log-fund"]:checked')||{}).value || "day";
  const fc = $("fund-ctl"); if (fc) { fc.disabled = !(c && c.daily); fc.classList.toggle("off", !(c && c.daily)); }
  const how = !c ? "" : !c.daily ? " · not from today's budget" : f==="spread" ? " · shared equally over the rest of this stay" : f==="treat" ? " · paid from the treat fund, not today's budget" : " · comes out of this day's budget";
  $("kind-hint").innerHTML = c ? `Counts under <b>${esc(c.budgetCat)}</b> on the Budget tab${how}` : "";
}
$("kind-ctl").addEventListener("change", updateKindHint); $("fund-ctl").addEventListener("change", updateKindHint); updateKindHint();

function tripDays(M){
  const days=[]; M.stops.forEach(s=>{ for(let i=0;i<s.nights;i++){
    const allow = {food:s.foodD, transport:s.trans/s.nights, other:s.act/s.nights, shop:s.misc/s.nights};
    days.push({date:addD(s.start,i), stop:s, i, allow, total:allow.food+allow.transport+allow.other+allow.shop});
  }}); return days;
}
const isoToday = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
let SEL = null;

function dayActuals(date){
  // total = spends that come out of the daily budget; outside = hotel, flight and admin spends logged that day
  const out={food:0,transport:0,other:0,shop:0,total:0,outside:0,entries:[]};
  logEntries().filter(e=>e.date===date).forEach(e=>{ out[e.cat]=(out[e.cat]||0)+e.gbp; if (isDaily(e)) out.total+=e.gbp; else out.outside+=e.gbp; out.entries.push(e); });
  return out;
}

// ---------- rolling daily budget + treat fund
// Each stay is one pot. A day's budget = what's left in the stay's pot ÷ nights left there,
// but never below FLOOR × the planned day. Spends marked "spread" are shared equally over the
// rest of that stay; spends marked "treat" come out of the treat fund instead of the day.
// When a stay has ended, whatever it finished under (or over) goes into the treat fund.
const FLOOR = 0.6;
const fundOf = e => e.fund==="spread"||e.fund==="treat" ? e.fund : "day";
function budgetState(M, T){
  T = T || isoToday();
  const days = tripDays(M), idx = Object.fromEntries(days.map((d,i)=>[d.date,i]));
  const D = Object.fromEntries(days.map(d=>[d.date,{spent:0, cats:{}, spreadIn:[], allow:d.total, base:d.total, floored:false, carry:0}]));
  const treatSpends = [];
  // a past day with nothing logged and not confirmed as "nothing spent" counts at plan until you sort it out,
  // so a forgotten day never makes a stay look under budget
  const logged = new Set(allEntries().filter(e=>!META.has(e.cat) || e.cat==="noSpend").map(e=>e.date));
  const unconfirmed = days.filter(d=>d.date<T && !logged.has(d.date)).map(d=>d.date);
  logEntries().filter(isDaily).forEach(e=>{
    const f = fundOf(e), d = days[idx[e.date]];
    if (f==="treat") { treatSpends.push(e); return; }
    if (!d) return;
    const add = (x, v) => { x.spent += v; x.cats[e.cat] = (x.cats[e.cat]||0) + v; };
    if (f==="spread") {
      const rest = days.filter(x=>x.stop===d.stop && x.date>=e.date), part = e.gbp/rest.length;
      rest.forEach(x=>{ add(D[x.date], part); D[x.date].spreadIn.push({e, part, n:rest.length}); });
    } else add(D[e.date], e.gbp);
  });
  const stops = M.stops.map(st=>{
    const sd = days.filter(d=>d.stop===st); if (!sd.length) return null;
    const pot = sum(sd,d=>d.total); let used = 0;
    sd.forEach((d,i)=>{
      const x = D[d.date], roll = (pot-used)/(sd.length-i), floor = FLOOR*d.total;
      x.allow = Math.max(floor, roll); x.floored = roll < floor - 0.005; x.carry = x.allow - d.total;
      x.unconfirmed = unconfirmed.includes(d.date); x.eff = x.unconfirmed ? Math.max(x.spent, d.total) : x.spent;
      // days still to come are assumed to use their budget (or what's already logged for them, if more)
      used += d.date < T ? x.eff : Math.max(x.spent, x.allow);
    });
    const spent = sum(sd,d=>D[d.date].eff), end = addD(st.start, st.nights);
    return {stop:st, days:sd, pot, spent, diff:pot-spent, done:end<=T, end, unconfirmed:sd.filter(d=>D[d.date].unconfirmed).length};
  }).filter(Boolean);
  const doneStops = stops.filter(s=>s.done);
  const fundIn = sum(doneStops,s=>s.diff), fundOut = sum(treatSpends,e=>e.gbp);
  return {days:D, stops, doneStops, treatSpends, fundIn, fundOut, fund:fundIn-fundOut, unconfirmed};
}

function fundTag(e, B){
  const f = fundOf(e); if (!isDaily(e) || f==="day") return "";
  if (f==="treat") return " · 🎁 treat fund";
  const p = B.days[e.date]?.spreadIn.find(x=>x.e.id===e.id);
  return p ? ` · ↔️ spread over ${p.n} days (${gbp(p.part,2)} a day)` : " · ↔️ spread";
}
function renderDaily(M){
  const days = tripDays(M);
  if (!days.length) return;
  const T = isoToday();
  const first=days[0].date, last=days[days.length-1].date;
  if (!SEL) SEL = T<first ? first : T>last ? last : T;
  SEL = SEL<first?first:SEL>last?last:SEL;
  const dayIdx = days.findIndex(d=>d.date===SEL), day = days[dayIdx], s = day.stop;
  const act = dayActuals(SEL);
  const B = budgetState(M, T), bd = B.days[SEL];
  const left = bd.allow - bd.spent;
  const relative = SEL===T ? "Today" : SEL===addD(T,-1) ? "Yesterday" : SEL===addD(T,1) ? "Tomorrow" : fmtD(SEL,{weekday:"long"});

  $("day-nav").innerHTML = `
    <button type="button" class="navbtn" id="day-prev" aria-label="Previous day" ${dayIdx===0?"disabled":""}>‹</button>
    <div class="day-title"><b>${relative}</b><span>${fmtD(SEL,{weekday:"short",day:"numeric",month:"short"})} · ${esc(short(s.where))}, ${esc(s.country)} · night ${day.i+1} of ${s.nights}</span></div>
    <button type="button" class="navbtn" id="day-next" aria-label="Next day" ${dayIdx===days.length-1?"disabled":""}>›</button>
    ${SEL!==T && T>=first && T<=last ? `<button type="button" class="linkbtn" id="day-today">Today</button>` : ""}`;
  $("day-prev")?.addEventListener("click",()=>{ SEL=days[Math.max(0,dayIdx-1)].date; renderDaily(M); });
  $("day-next")?.addEventListener("click",()=>{ SEL=days[Math.min(days.length-1,dayIdx+1)].date; renderDaily(M); });
  $("day-today")?.addEventListener("click",()=>{ SEL=T; renderDaily(M); });
  renderTonight(M, days, day, T);
  renderPayback();
  renderUnlogged(M, B, T);
  renderWrapup(M, B, day, T);
  renderTodo(M, T);
  renderWallet(M, s, T);

  const over = left < 0;
  $("day-hero").innerHTML = `
    <div class="eyebrow">${over?"Over today's budget by":"Left to spend"}</div>
    <div class="big ${over?"neg":""}">${gbp(Math.abs(left),2)}</div>
    <div class="loc">${localOf(Math.abs(left), s) ? "≈ "+localOf(Math.abs(left), s) : ""}</div>
    <div class="n">${gbp(bd.allow,2)} budget ${SEL===T?"today":"this day"} · ${gbp(bd.spent,2)} spent${s.meal?` · <span class="meal">${s.meal}</span>`:""}</div>
    ${Math.abs(bd.carry)>=0.5 ? `<div class="n roll ${bd.carry<0?"neg":""}">Plan ${gbp(day.total,2)} ${bd.carry>0?"+":"−"} ${gbp(Math.abs(bd.carry),2)} ${bd.carry>0?"left over from earlier in this stay":"to make up for earlier in this stay"}${bd.floored?` · kept at the ${Math.round(FLOOR*100)}% minimum, the rest comes out of the treat fund at the end of the stay`:""}</div>` : ""}`;
  const outs = DCATS.filter(c=>!c.daily && act[c.k]);
  const ratio = day.total>0 ? bd.allow/day.total : 1;
  $("day-cats").innerHTML = DAILY_CATS.map(c=>{
    const a=day.allow[c.k]*ratio, sp=bd.cats[c.k]||0, pct=a>0?Math.min(100,sp/a*100):(sp>0?100:0), o=sp>a+0.005;
    return `<div class="dcat"><div class="top"><span><i style="background:var(${c.c})"></i>${c.label}</span><span class="num"><b class="${o?"neg":""}">${gbp(sp,2)}</b> of ${gbp(a,2)}</span></div>
      <div class="meter"><div style="width:${pct}%;background:var(${o?"--crit":c.c})"></div></div>
      <div class="n">${o?`${gbp(sp-a,2)} over`:`${gbp(a-sp,2)} left`}${localOf(Math.max(0,a-sp),s)&&!o?` ≈ ${localOf(a-sp,s)}`:""}</div></div>`;
  }).join("");
  if (outs.length) $("day-cats").insertAdjacentHTML("beforeend", `<p class="note dcat-out">Also logged today, outside the daily budget: ${outs.map(c=>`<i style="background:var(${c.c})"></i>${c.label} ${gbp(act[c.k],2)}`).join(" · ")}</p>`);
  const treatToday = act.entries.filter(e=>isDaily(e) && fundOf(e)==="treat");
  if (treatToday.length) $("day-cats").insertAdjacentHTML("beforeend", `<p class="note dcat-out">🎁 From the treat fund: ${gbp(sum(treatToday,e=>e.gbp),2)} (not counted in this day's budget)</p>`);

  // entries for the day
  $("day-entries").innerHTML = act.entries.length ? act.entries.sort((a,b)=>(a.ts||"").localeCompare(b.ts||"")).map(e=>`
    <li${EDITING&&EDITING.id===e.id?' class="editing"':""}><span class="kem" aria-hidden="true">${KIND[kindOf(e)].e}</span><button type="button" class="what" data-edit="${esc(e.id)}" aria-label="Edit ${esc(e.note||KIND[kindOf(e)].label)}">${esc(e.note||KIND[kindOf(e)].label)}<small>${KIND[kindOf(e)].label}${e.currency!=="GBP"?` · ${fmtLocal(e.amount,e.currency)}`:""}${e.pay==="cash"?" · 💵 cash":""}${fundTag(e,B)}${logTwinOf(e,act.entries)?` · <span class="dupflag">⚠️ same as another spend this day – delete one if it's a repeat</span>`:""}${e.edited?" · edited":""}${e.pending?" · waiting to sync":""}</small></button><span class="amt">${gbp(e.gbp,2)}</span><button type="button" class="del" data-del="${esc(e.id)}" aria-label="Delete ${esc(e.note||"entry")}">×</button></li>`).join("")
    : `<li class="note">Nothing logged for this day yet.</li>`;
  const none = metaEntries("noSpend").filter(x=>x.date===SEL);
  if (none.length && !act.entries.length) $("day-entries").innerHTML = `<li class="note">Marked as nothing spent. <button type="button" class="linkbtn sm" data-unnone="${esc(none[0].id)}">Undo</button></li>`;
  const spreadHere = bd.spreadIn.filter(p=>p.e.date!==SEL);
  if (spreadHere.length) $("day-entries").insertAdjacentHTML("beforeend", spreadHere.map(p=>`<li class="spread-in"><span class="kem" aria-hidden="true">↔️</span><span class="what">${esc(p.e.note||KIND[kindOf(p.e)].label)}<small>Spread from ${fmtD(p.e.date,{weekday:"short",day:"numeric",month:"short"})} · ${gbp(p.e.gbp,2)} over ${p.n} days</small></span><span class="amt">${gbp(p.part,2)}</span><span></span></li>`).join(""));

  // form defaults (left alone while an entry is being edited)
  if (EDITING) { renderSyncStatusLater(); } else {
  const curSel = $("log-cur"); const curs = [...new Set([...(s.cur||[]), "GBP"])];
  const prevCur = curSel.value;
  curSel.innerHTML = curs.map(c=>`<option value="${c}">${c}</option>`).join("");
  curSel.value = curs.includes(prevCur) ? prevCur : curs[0];
  $("log-date").value = SEL;
  updateLogPreview();
  }
  $("log-date").min = first; $("log-date").max = last;

  // this stay, treat fund, trip to date
  const lastDone = T<first ? null : (T>last ? last : T);
  const doneDays = lastDone ? days.filter(d=>d.date<=lastDone) : [];
  const allowToDate = sum(doneDays,d=>d.total);
  const actualToDate = sum(doneDays,d=>B.days[d.date].eff);
  const diff = allowToDate - actualToDate;
  const cur = B.stops.find(x=>x.stop===(days.find(d=>d.date===(T<first?first:T>last?last:T))||days[0]).stop);
  const past = cur.days.filter(d=>d.date<T), ahead = cur.days.filter(d=>d.date>=T);
  const curDiff = sum(past,d=>d.total-B.days[d.date].eff), curLeft = cur.pot - sum(past,d=>B.days[d.date].eff);
  const fundNote = B.doneStops.length
    ? B.doneStops.slice(-3).map(x=>`${esc(short(x.stop.where))} <b class="${x.diff<0?"neg":""}">${x.diff>=0?"+":"−"}${gbp(Math.abs(x.diff),0)}</b>`).join(" · ") + (B.doneStops.length>3?` · ${B.doneStops.length-3} more`:"") + (B.fundOut?` · ${gbp(B.fundOut,2)} spent from it`:"")
    : `Fills up as each stay ends under budget${B.fundOut?` · ${gbp(B.fundOut,2)} spent from it so far`:""}`;
  const unc = sum(B.doneStops,x=>x.unconfirmed);
  $("trip-stats").innerHTML = `
    <div class="fstat"><div class="eyebrow">${esc(short(cur.stop.where))} so far</div>
      <div class="v ${curDiff<0?"neg":""}">${past.length ? (curDiff>=0?gbp(curDiff,0)+"<small> under</small>":gbp(-curDiff,0)+"<small> over</small>") : gbp(cur.pot,0)+"<small> for the stay</small>"}</div>
      <div class="n">${ahead.length ? `${gbp(curLeft,0)} left for ${ahead.length} day${ahead.length>1?"s":""} · ${gbp(Math.max(0,curLeft)/ahead.length,2)} a day` : `Stay finished`} · plan ${gbp(cur.days[0].total,2)} a day</div></div>
    <div class="fstat hero"><div class="eyebrow">🎁 Treat fund</div>
      <div class="v ${B.fund<0?"neg":""}">${B.fund<0?"−":""}${gbp(Math.abs(B.fund),2)}</div>
      <div class="n">${fundNote}${B.fund<0?" · overspend comes out of contingency":""}${unc?` · ${unc} day${unc>1?"s":""} with nothing logged counted at plan`:""}</div></div>
    <div class="fstat"><div class="eyebrow">Trip so far</div>
      <div class="v ${diff<0?"neg":""}">${doneDays.length? (diff>=0?gbp(diff,0)+"<small> under</small>":gbp(-diff,0)+"<small> over</small>") : "–"}</div>
      <div class="n">${doneDays.length?`${gbp(actualToDate,0)} spent of ${gbp(allowToDate,0)} planned over ${doneDays.length} day${doneDays.length>1?"s":""} · treat-fund spends not included`:"Starts "+fmtD(first)}</div></div>`;

  renderDailyChart(M, days, T);

  // per-stop table
  let t = `<thead><tr><th>Stop</th><th>Dates</th><th class="r">Food</th><th class="r">Transport</th><th class="r">Activities</th><th class="r">Shopping</th><th class="r fd">Per day</th><th class="r">Local</th><th class="r">Actual / day</th></tr></thead><tbody>`;
  M.groups.forEach(g=>{
    t += `<tr class="grp"><td colspan="9">${esc(g.country)}</td></tr>`;
    g.stops.forEach(st=>{
      const sd = days.filter(d=>d.stop===st), pd = sd[0]?.total||0;
      const logged = sd.filter(d=>d.date<=T && d.date>=first && T>=first);
      const actAvg = logged.length ? sum(logged,d=>B.days[d.date].spent)/logged.length : null;
      t += `<tr${st===s?' class="cur"':""}><td>${esc(short(st.where))}${st.meal?`<span class="meal">${st.meal}</span>`:""}</td><td class="nw">${fmtD(st.start)} – ${fmtD(addD(st.start,st.nights))}</td><td class="r">${gbp(st.foodD,2)}</td><td class="r">${gbp(st.trans/st.nights,2)}</td><td class="r">${gbp(st.act/st.nights,2)}</td><td class="r">${gbp(st.misc/st.nights,2)}</td><td class="r fd">${gbp(pd,2)}</td><td class="r mono">${localOf(pd,st)}</td><td class="r ${actAvg!=null&&actAvg>pd?"neg":""}">${actAvg==null?"–":gbp(actAvg,2)}</td></tr>`;
    });
  });
  t += `<tr class="total"><td>Whole trip</td><td></td><td class="r">${gbp(M.planned.Food)}</td><td class="r">${gbp(M.planned["Local transport"])}</td><td class="r">${gbp(M.planned.Activities)}</td><td class="r">${gbp(M.planned["Shopping & misc"])}</td><td class="r">${gbp(sum(days,d=>d.total)/days.length,2)} avg</td><td></td><td></td></tr></tbody>`;
  $("daily-table").innerHTML = t;
  renderSyncStatus();
}

function renderDailyChart(M, days, T){
  const wrap = $("daily-chart-wrap");
  const W = Math.max(320, wrap.clientWidth||900), H = 240, m = {l:40,r:12,t:24,b:40};
  const n = days.length, iw=W-m.l-m.r, ih=H-m.t-m.b;
  const B = budgetState(M, T), allow = days.map(d=>B.days[d.date].allow);
  const actuals = days.map(d=>B.days[d.date].spent);
  const hi = Math.max(...allow, ...actuals, 10);
  const yMax = Math.ceil(hi*1.1/20)*20;
  const X = i => m.l + i/n*iw, Y = v => m.t + ih - v/yMax*ih, bw = iw/n;
  let g = `<svg class="fchart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily budget and actual spending across the trip">`;
  const step = yMax<=60?10:yMax<=150?25:50;
  for (let v=0; v<=yMax; v+=step) g += `<line x1="${m.l}" x2="${W-m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${m.l-8}" y="${Y(v)+4}" text-anchor="end" font-size="11" fill="var(--muted)">£${v}</text>`;
  // actual bars
  days.forEach((d,i)=>{ const a=actuals[i]; if(!a) return; const over=a>allow[i]+0.005;
    g += `<rect x="${X(i)+bw*0.15}" y="${Y(a)}" width="${Math.max(1,bw*0.7)}" height="${Y(0)-Y(a)}" rx="1.5" fill="var(${over?"--crit":"--c1"})" fill-opacity="${over?.85:.75}"/>`; });
  days.forEach((d,i)=>{ if (B.days[d.date].unconfirmed) g += `<text x="${X(i)+bw/2}" y="${Y(0)-4}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--warn-ink)">?</text>`; });
  // budget step line
  const step2 = f => { let p=""; days.forEach((d,i)=>{ const y=Y(f(d,i)); p += (i?` L${X(i)},${y}`:`M${X(i)},${y}`)+` L${X(i+1)},${y}`; }); return p; };
  g += `<path d="${step2(d=>d.total)}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="4 4" stroke-linejoin="round"/>`;
  g += `<path d="${step2((d,i)=>allow[i])}" fill="none" stroke="var(--c3)" stroke-width="2.5" stroke-linejoin="round"/>`;
  // hit areas
  days.forEach((d,i)=>{ const a=actuals[i];
    const tip = `<b>${fmtD(d.date,{weekday:"short",day:"numeric",month:"short"})}</b>${esc(short(d.stop.where))} · budget ${gbp(allow[i],2)}${Math.abs(allow[i]-d.total)>=0.5?` (plan ${gbp(d.total,2)})`:""}<br>${a?`Spent ${gbp(a,2)} (${a>allow[i]?gbp(a-allow[i],2)+" over":gbp(allow[i]-a,2)+" under"})`:B.days[d.date].unconfirmed?"Nothing logged yet – counted at plan":"Nothing logged"}`;
    g += `<rect class="hit" x="${X(i)}" y="${m.t}" width="${bw}" height="${ih}" fill="transparent" data-tip="${esc(tip)}" data-day="${d.date}" style="cursor:pointer"/>`; });
  // country bands
  let a2=0; M.groups.forEach(gr=>{ const x0=X(a2)+1, x1=X(a2+gr.nights)-1; a2+=gr.nights;
    g += `<line x1="${x0}" x2="${x1}" y1="${m.t+ih+8}" y2="${m.t+ih+8}" stroke="var(--ink-2)" stroke-width="2"/>`;
    const lbl = gr.country.replace("Malaysia & Singapore","MY & SG");
    if (x1-x0 >= lbl.length*6) g += `<text x="${x0}" y="${m.t+ih+24}" font-size="11" fill="var(--ink-2)">${esc(lbl)}</text>`; });
  g += `<line x1="${m.l}" x2="${W-m.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--base)" stroke-width="1"/>`;
  const si = days.findIndex(d=>d.date===SEL);
  if (si>=0) g += `<rect x="${X(si)}" y="${m.t}" width="${bw}" height="${ih}" fill="var(--ink)" fill-opacity=".07" pointer-events="none"/>`;
  const ti = days.findIndex(d=>d.date===T);
  if (ti>=0) { const tx=X(ti)+bw/2; g += `<line x1="${tx}" x2="${tx}" y1="${m.t-6}" y2="${Y(0)}" stroke="var(--crit)" stroke-width="1.5" stroke-dasharray="3 3" pointer-events="none"/><text x="${tx}" y="${m.t-10}" text-anchor="middle" font-size="11" font-weight="700" fill="var(--crit)">Today</text>`; }
  wrap.innerHTML = g + `</svg>`;
}
$("daily-chart-wrap").addEventListener("click", e=>{ const d=e.target.closest?.("[data-day]")?.dataset.day; if(d && MODEL){ SEL=d; renderDaily(MODEL); $("p-daily").scrollIntoView({behavior:"smooth",block:"start"}); } });


// ---------- days with nothing logged
function renderUnlogged(M, B, T){
  const el = $("unlogged"); if (!el) return;
  const list = B.unconfirmed.slice(-3).reverse();
  if (!list.length) { el.hidden = true; return; }
  el.hidden = false;
  el.innerHTML = `<div class="ul-h"><b>${B.unconfirmed.length===1?"A day":B.unconfirmed.length+" days"} with nothing logged</b><small>Counted at plan until you add spends or confirm you spent nothing</small></div>` +
    list.map(d=>`<div class="ul-row"><span>${fmtD(d,{weekday:"short",day:"numeric",month:"short"})}</span><span class="btns2"><button type="button" class="linkbtn sm" data-goto="${d}">Add spends</button><button type="button" class="btn sm" data-none="${d}">Nothing spent</button></span></div>`).join("") +
    (B.unconfirmed.length>3?`<div class="note">+ ${B.unconfirmed.length-3} earlier</div>`:"");
}
$("unlogged").addEventListener("click", e=>{
  const g=e.target.closest("[data-goto]"); if (g && MODEL) { SEL=g.dataset.goto; renderDaily(MODEL); $("log-form").scrollIntoView({behavior:"smooth",block:"center"}); return; }
  const n=e.target.closest("[data-none]"); if (n) addMeta("noSpend", {date:n.dataset.none});
});

// ---------- end-of-stay wrap-up (first two days of the next stay)
function renderWrapup(M, B, day, T){
  const el = $("wrapup"); if (!el) return;
  const i = B.stops.findIndex(x=>x.stop===day.stop), prev = B.stops[i-1];
  if (!prev || !prev.done || day.i>1) { el.hidden = true; return; }
  const ents = logEntries().filter(e=>e.date>=prev.stop.start && e.date<prev.end);
  const daily = ents.filter(e=>isDaily(e) && fundOf(e)!=="treat");
  const byKind = {}; daily.forEach(e=>byKind[e.kind]=(byKind[e.kind]||0)+e.gbp);
  const top = Object.entries(byKind).sort((a,b)=>b[1]-a[1]).slice(0,3);
  const big = daily.slice().sort((a,b)=>b.gbp-a.gbp)[0];
  const other = ents.filter(e=>!isDaily(e)), treats = ents.filter(e=>isDaily(e) && fundOf(e)==="treat");
  const n = prev.stop.nights, under = prev.diff>=0;
  el.hidden = false;
  el.innerHTML = `<div class="card-head"><h2>${esc(short(prev.stop.where))}, wrapped up</h2><span class="sub">${fmtD(prev.stop.start)} – ${fmtD(prev.end)} · ${n} night${n>1?"s":""}</span></div>
    <div class="wu-grid">
      <div><div class="eyebrow">Day-to-day</div><div class="v">${gbp(prev.spent,0)}<small> of ${gbp(prev.pot,0)}</small></div><div class="n">${gbp(prev.spent/n,2)} a day · plan ${gbp(prev.pot/n,2)}</div></div>
      <div><div class="eyebrow">Treat fund</div><div class="v ${under?"":"neg"}">${under?"+":"−"}${gbp(Math.abs(prev.diff),2)}</div><div class="n">${under?"left over, added to the fund":"over, taken from the fund"}</div></div>
    </div>
    ${top.length?`<div class="wu-top">${top.map(([k,v])=>`<span class="chip">${KIND[k].e} ${KIND[k].chip} ${gbp(v,0)}</span>`).join("")}</div>`:""}
    <p class="note">${big?`Biggest: ${esc(big.note||KIND[big.kind].label)} ${gbp(big.gbp,2)}. `:""}${treats.length?`From the treat fund: ${gbp(sum(treats,e=>e.gbp),2)}. `:""}${other.length?`Also logged: ${gbp(sum(other,e=>e.gbp),2)} on stays, flights, trains and admin. `:""}${prev.unconfirmed?`${prev.unconfirmed} day${prev.unconfirmed>1?"s":""} had nothing logged and count at plan.`:""}</p>`;
}

// ---------- bookings & to-dos with deadlines (checklist tab + flights still to book)
const MON = {jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11};
const isoOf = (m, day) => { const y = m>=6 ? 2026 : 2027; return `${y}-${String(m+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`; };
const lastDay = m => new Date(Date.UTC(m>=6?2026:2027, m+1, 0)).getUTCDate();
// "Before 11 Nov" / "Early Nov" / "Within 3 days of 26 Nov" / "Now" → the date it's due by (ISO), or null
function dueBy(txt, T){
  const s = String(txt||"").toLowerCase();
  if (/^(now|asap|soon|today|this week)/.test(s)) return T;
  let m = s.match(/within (\d+) days? of (\d{1,2}) ([a-z]{3})/); if (m && MON[m[3]]!=null) return isoOf(MON[m[3]], +m[2]);
  const dates = [...s.matchAll(/(\d{1,2}) ([a-z]{3})/g)].filter(x=>MON[x[2]]!=null).map(x=>isoOf(MON[x[2]], +x[1]));
  if (dates.length) return dates.find(d=>d>=T) || dates[dates.length-1];
  m = s.match(/(early|mid|late|end)[ -]?([a-z]{3})/); if (m && MON[m[2]]!=null) { const mo=MON[m[2]]; return isoOf(mo, m[1]==="early"?10:m[1]==="mid"?20:lastDay(mo)); }
  return null;
}
function todoItems(M, T){
  const ticked = new Set(metaEntries("taskDone").map(x=>x.key));
  const items = M.d.todo.filter(t=>!t.done).map(t=>({key:"todo:"+t.task, what:t.task, when:t.due, notes:t.notes, by:dueBy(t.due,T)}));
  const word = x => String(x||"").split(/[\s(/]/)[0].toLowerCase();
  M.flights.filter(f=>!f.booked && f.by && !/^done$/i.test(f.by)).forEach(f=>{
    const a = word(f.from), b = word(f.to);
    if (items.some(t=>/^book/i.test(t.what) && t.what.toLowerCase().includes(a) && t.what.toLowerCase().includes(b))) return;
    items.push({key:`flight:${f.from}>${f.to}:${f.date}`, what:`Book ${short(f.from)} → ${short(f.to)} flight (${fmtD(f.date)})`, when:f.by, notes:f.notes, by:dueBy(f.by,T)});
  });
  return items.filter(t=>!ticked.has(t.key)).sort((x,y)=>(x.by||"9999").localeCompare(y.by||"9999"));
}
let TODO_OPEN = false;
function renderTodo(M, T){
  const el = $("todo-card"); if (!el) return;
  const items = todoItems(M, T); if (!items.length) { el.hidden = true; return; }
  const days = d => Math.round((D(d)-D(T))/864e5);
  const soon = items.filter(t=>t.by && days(t.by)<=14), later = items.filter(t=>!soon.includes(t));
  const row = t => { const n = t.by!=null ? days(t.by) : null;
    const tag = n==null ? `<span class="chip todo">${esc(t.when||"No date")}</span>` : n<0 ? `<span class="chip urgent">${-n} day${n<-1?"s":""} overdue</span>` : n===0 ? `<span class="chip urgent">Due today</span>` : `<span class="chip ${n<=3?"urgent":"todo"}">${n} day${n>1?"s":""} left</span>`;
    return `<li><button type="button" class="tick" data-tick="${esc(t.key)}" aria-label="Mark done: ${esc(t.what)}"></button><div><b>${esc(t.what)}</b><small>${esc(t.when||"")}${t.notes?` · ${esc(t.notes)}`:""}</small></div>${tag}</li>`; };
  const done = metaEntries("taskDone").sort((a,b)=>(b.ts||"").localeCompare(a.ts||""))[0];
  el.hidden = false;
  el.innerHTML = `<div class="card-head"><h2>To book &amp; do</h2><span class="sub">From the checklist and flights tabs · tick when done</span></div>
    <ul class="todo-list">${soon.map(row).join("") || `<li class="note">Nothing due in the next two weeks.</li>`}</ul>
    ${later.length?`<details class="todo-later"${TODO_OPEN?" open":""}><summary>${later.length} later</summary><ul class="todo-list">${later.map(row).join("")}</ul></details>`:""}
    ${done?`<p class="note">Last ticked: ${esc(done.what||done.key)} <button type="button" class="linkbtn sm" data-untick="${esc(done.id)}">Undo</button></p>`:""}`;
}
$("todo-card").addEventListener("click", e=>{
  const t=e.target.closest("[data-tick]"); if (t && MODEL) { const it=todoItems(MODEL, isoToday()).find(x=>x.key===t.dataset.tick); addMeta("taskDone", {key:t.dataset.tick, what:it?.what||"", date:isoToday()}); return; }
  const u=e.target.closest("[data-untick]"); if (u) delMeta(u.dataset.untick);
});
$("todo-card").addEventListener("toggle", e=>{ if (e.target.matches?.(".todo-later")) TODO_OPEN = e.target.open; }, true);

// ---------- cash wallet: withdrawals in, cash spends out, per currency
function walletBalances(){
  const ev = [];
  allEntries().forEach(e=>{
    if (e.cat==="cashin") ev.push({c:e.currency, t:e.ts, d:+e.amount, e});
    else if (e.cat==="cashcount") ev.push({c:e.currency, t:e.ts, set:+e.amount, e});
    else if (!META.has(e.cat) && e.pay==="cash") ev.push({c:e.currency, t:e.ts||e.date, d:-(+e.amount), e});
  });
  ev.sort((x,y)=>String(x.t).localeCompare(String(y.t)));
  const bal = {}, start = {};
  ev.forEach(x=>{
    if (x.set!=null) { bal[x.c] = x.set; start[x.c] = true; }
    else if (x.e.cat==="cashin") { bal[x.c] = (bal[x.c]||0) + x.d; start[x.c] = true; }
    else if (start[x.c]) bal[x.c] += x.d;   // cash spent before any withdrawal or count in that currency isn't tracked
  });
  return {bal, ev};
}
function renderWallet(M, s, T){
  const el = $("wallet"); if (!el) return;
  const {bal, ev} = walletBalances();
  const curs = [...new Set([...(s.cur||[]), ...Object.keys(bal).filter(c=>Math.abs(bal[c])>0.004)])];
  // leaving a currency soon? (the next stay uses different money)
  const days = tripDays(M), today = days.find(d=>d.date===T);
  let leaving = "";
  if (today) {
    const st = today.stop, idx = M.stops.indexOf(st), next = M.stops[idx+1];
    const out = addD(st.start, st.nights), left = Math.round((D(out)-D(T))/864e5);
    const gone = (st.cur||[]).filter(c=>!(next?.cur||[]).includes(c) && (bal[c]||0)>0);
    if (left<=2 && gone.length) leaving = `<p class="wl-warn">Leaving ${esc(st.country)} ${left===0?"today":left===1?"tomorrow":"in 2 days"}: ${gone.map(c=>`${fmtLocal(bal[c],c)}${rate(c)?` (≈ ${gbp(bal[c]/rate(c),2)})`:""}`).join(", ")} left. Spend it down or keep it for the way back.</p>`;
  }
  const opts = [...new Set([...(s.cur||[]), ...Object.keys(CUR)])];
  const recent = ev.filter(x=>x.e.cat==="cashin"||x.e.cat==="cashcount").slice(-4).reverse();
  if (!$("wallet-form")) el.innerHTML = `<div class="card-head"><h2>💵 Cash wallet</h2><span class="sub">Withdrawals in, cash spends out. Not part of the budget</span></div>
    <div id="wallet-body"></div>
    <form class="wl-form" id="wallet-form" autocomplete="off">
      <label class="sr" for="w-amt">Amount</label><input id="w-amt" type="number" inputmode="decimal" step="any" min="0" placeholder="Amount">
      <label class="sr" for="w-cur">Currency</label><select id="w-cur"></select>
      <button type="submit" class="btn sm" data-act="in">🏧 Withdrew</button>
      <button type="submit" class="linkbtn sm" data-act="count">Counted</button>
    </form>
    <p class="note">🏧 adds cash you took out. <b>Counted</b> sets the wallet to what you actually have. Log ATM fees as Visa &amp; admin.</p>
    <ul class="wl-recent" id="wallet-recent"></ul>`;
  $("wallet-body").innerHTML = `<div class="wl-bal">${curs.length ? curs.map(c=>`<div class="wl-c"><div class="eyebrow">${c}</div><div class="v ${(bal[c]||0)<0?"neg":""}">${(bal[c]||0)<0?"−":""}${fmtLocal(Math.abs(bal[c]||0),c)}</div><div class="n">${c!=="GBP"&&rate(c)?"≈ "+gbp((bal[c]||0)/rate(c),2):""}</div></div>`).join("") : `<p class="note">No cash yet. Add a withdrawal below.</p>`}</div>${leaving}`;
  const sel = $("w-cur"), want = opts.join(",");
  if (sel.dataset.opts!==want && document.activeElement!==sel) { const v = sel.value; sel.innerHTML = opts.map(c=>`<option>${c}</option>`).join(""); sel.value = opts.includes(v) ? v : opts[0]; sel.dataset.opts = want; }
  $("wallet-recent").innerHTML = recent.map(x=>`<li>${x.e.cat==="cashin"?"🏧 Withdrew":"🧮 Counted"} ${fmtLocal(x.e.amount,x.e.currency)} <small>${fmtD(x.e.date)}</small><button type="button" class="del" data-wdel="${esc(x.e.id)}" aria-label="Remove">×</button></li>`).join("");
}
$("wallet").addEventListener("submit", e=>{
  e.preventDefault();
  const act = e.submitter?.dataset.act || "in", amount = parseFloat($("w-amt").value), currency = $("w-cur").value;
  if (!(amount>=0) || (act==="in" && !(amount>0))) { $("w-amt").focus(); return; }
  addMeta(act==="in"?"cashin":"cashcount", {date:isoToday(), currency, amount});
  $("w-amt").value = "";
});
$("wallet").addEventListener("click", e=>{ const d=e.target.closest("[data-wdel]"); if (d) delMeta(d.dataset.wdel); });

// ---------- logging form
function selStop(){ if(!MODEL) return null; const d=tripDays(MODEL).find(x=>x.date===$("log-date").value); return d?.stop || null; }
function updateLogPreview(){
  const amt=parseFloat($("log-amt").value), c=$("log-cur").value;
  $("log-gbp").textContent = amt>0 && c!=="GBP" && rate(c) ? `≈ ${gbp(amt/rate(c),2)}` : "";
}
["input","change"].forEach(ev=>{ $("log-amt").addEventListener(ev,updateLogPreview); $("log-cur").addEventListener(ev,updateLogPreview); });
$("log-form").addEventListener("submit", e=>{
  e.preventDefault();
  const amount = parseFloat($("log-amt").value), currency=$("log-cur").value, date=$("log-date").value;
  const kind = (document.querySelector('input[name="log-kind"]:checked')||{}).value || "meals";
  const cat = KIND[kind].cat;
  const pay = (document.querySelector('input[name="log-pay"]:checked')||{}).value || "card";
  const fund = DCAT[cat].daily ? ((document.querySelector('input[name="log-fund"]:checked')||{}).value || "day") : "day";
  if (!(amount>0)) { $("log-msg").textContent = "Enter an amount above zero."; $("log-amt").focus(); return; }
  if (!date) { $("log-msg").textContent = "Pick a date."; return; }
  const note = $("log-note").value.trim().slice(0,120);
  // keep the original rate when only the note/category/date changed, so the £ value doesn't drift
  const sameMoney = EDITING && EDITING.amount===amount && EDITING.currency===currency;
  const r = sameMoney ? EDITING.rate : rate(currency);
  const gbpVal = sameMoney ? EDITING.gbp : Math.round(amount/r*100)/100;
  const twin = !EDITING && logEntries().find(x=>sameSpend(x,{id:"new", date, cat, gbp:gbpVal, currency, amount}));
  // a booking (hotel, flight, train, admin) that's already typed into the Tracker
  const line = DCAT[cat].budgetCat;
  const tTwin = !EDITING && !twin && !DCAT[cat].daily && (DATA?.spend||[]).find(s=>!s.logId && s.cat===line && amtClose(s.amt,gbpVal));
  const sig = [date,cat,gbpVal].join("|");
  if (twin && DUP_SIG!==sig) {
    DUP_SIG = sig;
    $("log-msg").innerHTML = `⚠️ Looks like a repeat of <b>${esc(twin.note||KIND[kindOf(twin)].label)}</b> (${gbp(twin.gbp,2)}), already logged for ${fmtD(date)}. Tap <b>Add</b> again if it's a separate spend.`;
    return;
  }
  if (tTwin && DUP_SIG!==sig) {
    DUP_SIG = sig;
    $("log-msg").innerHTML = `⚠️ Already in the spreadsheet's Tracker: <b>${esc(tTwin.desc||line)}</b> (${gbp(tTwin.amt,2)}${tTwin.date?`, ${/^\d{4}-/.test(tTwin.date)?fmtD(tTwin.date):esc(tTwin.date)}`:""}). It's already counted, so logging it would count it twice. Tap <b>Add</b> again only if it's a separate payment.`;
    return;
  }
  DUP_SIG = null;
  if (EDITING) {
    const entry = {...EDITING, date, cat, kind, pay, amount, currency, gbp:gbpVal, rate:r, note, edited:new Date().toISOString()};
    delete entry.pending; if (fund==="day") delete entry.fund; else entry.fund = fund;
    queueOp({op:"edit", entry});
    $("log-msg").textContent = `Updated to ${gbp(entry.gbp,2)} · ${KIND[kind].e} ${KIND[kind].chip.toLowerCase()}.`;
    stopEditing();
  } else {
    const entry = {id: Date.now().toString(36)+Math.random().toString(36).slice(2,6), date, cat, kind, pay, amount, currency,
      gbp:gbpVal, rate:r, note, ts:new Date().toISOString()};
    if (fund!=="day") entry.fund = fund;
    queueOp({op:"add", entry});
    $("log-msg").textContent = `Added ${gbp(entry.gbp,2)} · ${KIND[kind].e} ${KIND[kind].chip.toLowerCase()}.`;
  }
  $("log-amt").value=""; $("log-note").value=""; $("fund-day").checked = true; updateKindHint(); updateLogPreview();
  SEL = date; rerender();
});
let EDITING = null, DUP_SIG = null;
function renderSyncStatusLater(){ setTimeout(renderSyncStatus,0); }
function startEditing(id){
  const e = logEntries().find(x=>x.id===id); if(!e) return;
  EDITING = {...e}; delete EDITING.pending;
  const curSel=$("log-cur");
  if (![...curSel.options].some(o=>o.value===e.currency)) curSel.insertAdjacentHTML("beforeend",`<option value="${esc(e.currency)}">${esc(e.currency)}</option>`);
  curSel.value = e.currency; $("log-amt").value = e.amount; $("log-note").value = e.note||""; $("log-date").value = e.date;
  const r=$("kind-"+kindOf(e)); if(r) r.checked = true; updateKindHint();
  $(e.pay==="cash"?"pay-cash":"pay-card").checked = true;
  $("fund-"+fundOf(e)).checked = true; updateKindHint();
  $("log-submit").textContent = "Save changes"; $("log-cancel").hidden = false;
  $("h-log").textContent = "Edit spend"; $("log-msg").textContent = "";
  updateLogPreview(); rerender();
  $("log-form").scrollIntoView({behavior:"smooth",block:"center"}); $("log-amt").focus({preventScroll:true});
}
function stopEditing(){
  EDITING = null; $("log-submit").textContent = "Add"; $("log-cancel").hidden = true; $("h-log").textContent = "Log a spend";
}
$("log-cancel").addEventListener("click", ()=>{ stopEditing(); $("log-amt").value=""; $("log-note").value=""; $("fund-day").checked = true; updateKindHint(); $("log-msg").textContent=""; rerender(); });
$("day-entries").addEventListener("click", e=>{
  const un=e.target.closest("[data-unnone]"); if(un){ delMeta(un.dataset.unnone); return; }
  const ed=e.target.closest("[data-edit]"); if(ed){ startEditing(ed.dataset.edit); return; }
  const b=e.target.closest("[data-del]"); if(!b) return;
  if (b.dataset.confirm!=="1") { b.dataset.confirm="1"; b.textContent="Delete?"; b.classList.add("confirm"); setTimeout(()=>{ if(b.isConnected){ b.dataset.confirm=""; b.textContent="×"; b.classList.remove("confirm"); } },3000); return; }
  if (EDITING && EDITING.id===b.dataset.del) { stopEditing(); $("log-amt").value=""; $("log-note").value=""; }
  queueOp({op:"del", id:b.dataset.del}); rerender();
});

// ---------- spend log storage (spend-log.json in the GitHub repo)
const LOG_PATH = "spend-log.json";
let REMOTE = {entries:[]}, REMOTE_SHA = null, SYNC_STATE = "idle", SYNC_MSG = "";
const ls = { get(k,d){ try{ const v=localStorage.getItem(k); return v==null?d:JSON.parse(v);}catch(e){return d;} }, set(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} } };
let PENDING = ls.get("sabbatical-pending", []);
const guessRepo = () => { const m = location.hostname.match(/^([^.]+)\.github\.io$/); const p = location.pathname.split("/").filter(Boolean)[0]; return m && p ? `${m[1]}/${p}` : ""; };
const cfg = () => ({ repo: ls.get("sabbatical-gh-repo", guessRepo()), token: ls.get("sabbatical-gh-token", "") });

function applyOps(entries, ops){
  let out = entries.slice();
  ops.forEach(o=>{
    if(o.op==="add" && !out.some(e=>e.id===o.entry.id)) out.push(o.entry);
    if(o.op==="edit") out = out.map(e=>e.id===o.entry.id ? o.entry : e);   // an entry deleted elsewhere stays deleted
    if(o.op==="del") out = out.filter(e=>e.id!==o.id);
  });
  return out;
}
// The log also keeps a few records that aren't spends, and are never counted as spending:
// noSpend (you confirmed nothing was spent that day), cashin (cash withdrawn), cashcount (cash counted),
// taskDone (a checklist or booking item ticked off here).
const META = new Set(["noSpend","cashin","cashcount","taskDone"]);
function allEntries(){
  const pendingIds = new Set(PENDING.filter(o=>o.op==="add"||o.op==="edit").map(o=>o.entry.id));
  return applyOps(REMOTE.entries||[], PENDING).map(e=>pendingIds.has(e.id)?{...e,pending:true}:e);
}
function logEntries(){ return allEntries().filter(e=>!META.has(e.cat)).map(normEntry); }
const metaEntries = cat => allEntries().filter(e=>e.cat===cat);
const newId = () => Date.now().toString(36)+Math.random().toString(36).slice(2,6);
function addMeta(cat, fields){ queueOp({op:"add", entry:{id:newId(), cat, ...fields, ts:new Date().toISOString()}}); rerender(); }
function delMeta(id){ queueOp({op:"del", id}); rerender(); }
function queueOp(op){ PENDING.push(op); ls.set("sabbatical-pending", PENDING); syncLog(); }

const b64enc = str => { const bytes=new TextEncoder().encode(str); let bin=""; bytes.forEach(b=>bin+=String.fromCharCode(b)); return btoa(bin); };
const b64dec = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\n/g,"")), c=>c.charCodeAt(0)));

async function ghGet(){
  const {repo, token} = cfg();
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${LOG_PATH}?t=${Date.now()}`, {headers:{Authorization:`Bearer ${token}`, Accept:"application/vnd.github+json"}, cache:"no-store"});
  if (res.status===404) return {entries:[], sha:null};
  if (res.status===401 || res.status===403) throw Object.assign(new Error("GitHub didn't accept the access code. Check it hasn't expired and has Contents: read & write on this repo."),{auth:true});
  if (!res.ok) throw new Error("GitHub returned "+res.status);
  const j = await res.json();
  let data={entries:[]}; try{ data = JSON.parse(b64dec(j.content)); }catch(e){}
  return {entries:Array.isArray(data.entries)?data.entries:[], sha:j.sha};
}
async function ghPut(entries, sha){
  const {repo, token} = cfg();
  const body = {message:`Log spend (${entries.length} entries)`, content:b64enc(JSON.stringify({updated:new Date().toISOString(), entries}, null, 1)+"\n")};
  if (sha) body.sha = sha;
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${LOG_PATH}`, {method:"PUT", headers:{Authorization:`Bearer ${token}`, Accept:"application/vnd.github+json","Content-Type":"application/json"}, body:JSON.stringify(body)});
  if (res.status===409 || res.status===422) return null; // someone else wrote first – retry
  if (res.status===401 || res.status===403 || res.status===404) throw Object.assign(new Error("GitHub refused the save. The access code needs Contents: read & write on "+repo+"."),{auth:true});
  if (!res.ok) throw new Error("GitHub returned "+res.status);
  return {sha:(await res.json()).content?.sha};
}

let syncing = false;
async function syncLog(){
  const {repo, token} = cfg();
  if (!token || !repo) { SYNC_STATE = PENDING.length ? "local" : "readonly"; renderSyncStatus(); return; }
  if (syncing) return; syncing = true; SYNC_STATE="saving"; renderSyncStatus();
  try {
    let done=false;
    for (let attempt=0; attempt<3 && !done; attempt++){
      const cur = await ghGet();
      const ops = PENDING.slice();
      if (!ops.length) { REMOTE={entries:cur.entries}; REMOTE_SHA=cur.sha; done=true; break; }
      const next = applyOps(cur.entries, ops);
      const put = await ghPut(next, cur.sha);
      if (!put) continue; // someone else saved first: re-read and try again
      REMOTE={entries:next}; REMOTE_SHA=put.sha;
      PENDING = PENDING.slice(ops.length); ls.set("sabbatical-pending", PENDING);
      done = !PENDING.length;
    }
    if (!done) throw new Error("Couldn't save after several tries – will retry.");
    SYNC_STATE="ok"; SYNC_MSG = `Saved to GitHub · ${fmtStamp(Date.now())}`;
  } catch(e){
    SYNC_STATE = e.auth ? "auth" : "offline";
    SYNC_MSG = e.auth ? e.message : `Couldn't reach GitHub – ${PENDING.length} entr${PENDING.length===1?"y":"ies"} saved on this phone and will sync when you're back online.`;
  } finally { syncing=false; rerender(); }
}
async function loadLogPublic(){
  try {
    const res = await fetch(LOG_PATH+"?t="+Date.now(), {cache:"no-store"});
    if (res.ok) { const j = await res.json(); REMOTE = {entries:Array.isArray(j.entries)?j.entries:[]}; }
  } catch(e){}
}
async function refreshLog(){ if (cfg().token) await syncLog(); else { await loadLogPublic(); SYNC_STATE = PENDING.length?"local":"readonly"; rerender(); } }

function renderSyncStatus(){
  const el = $("sync-status"); if(!el) return;
  const n = PENDING.length;
  const map = {
    readonly:["", "Viewing only. Add your GitHub access code in Logging setup to add spends from this device."],
    local:["warn", `${n} entr${n===1?"y":"ies"} saved on this device only. Add your GitHub access code in Logging setup to sync ${n===1?"it":"them"}.`],
    saving:["", "Saving…"], ok:["ok", SYNC_MSG], offline:["warn", SYNC_MSG], auth:["bad", SYNC_MSG], idle:["", ""]
  };
  const [cls, msg] = map[SYNC_STATE]||["",""];
  el.className = "sync-status "+cls; el.textContent = msg;
}

// setup panel
(function(){
  const c = cfg();
  $("gh-repo").value = c.repo; $("gh-token").value = c.token ? "••••••••" : "";
  $("gh-save").addEventListener("click", ()=>{
    const repo = $("gh-repo").value.trim().replace(/^https?:\/\/github\.com\//,"").replace(/\.git$/,"").replace(/\/$/,"");
    const tok = $("gh-token").value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { $("gh-msg").textContent = "Repository should look like owner/name, e.g. mhbae-dev/sabbatical-dashboard."; return; }
    ls.set("sabbatical-gh-repo", repo);
    if (tok && !/^•+$/.test(tok)) ls.set("sabbatical-gh-token", tok);
    $("gh-token").value = cfg().token ? "••••••••" : "";
    $("gh-msg").textContent = "Saved on this device. Checking GitHub…";
    syncLog().then(()=>{ $("gh-msg").textContent = SYNC_STATE==="ok" ? "Connected. Spends you add now save to GitHub." : SYNC_MSG; });
  });
  $("gh-forget").addEventListener("click", ()=>{ try{ localStorage.removeItem("sabbatical-gh-token"); }catch(e){} $("gh-token").value=""; $("gh-msg").textContent="Access code removed from this device."; SYNC_STATE="readonly"; renderSyncStatus(); });
})();

// rates editor
const rg = $("rates-grid");
rg.innerHTML = Object.keys(DEFAULT_RATES).map(c=>`<label for="rate-${c}">${c}<input id="rate-${c}" type="number" step="any" min="0" value="${RATES[c]}"></label>`).join("") + `<button type="button" class="linkbtn" id="rates-reset">Reset</button>`;
rg.addEventListener("input",e=>{ const c=e.target.id?.replace("rate-",""); const v=parseFloat(e.target.value); if(DEFAULT_RATES[c]&&v>0){ RATES[c]=v; ls.set("sabbatical-rates",RATES); MODEL&&renderDaily(MODEL); } });
$("rates-reset").addEventListener("click",()=>{ RATES={...DEFAULT_RATES}; try{localStorage.removeItem("sabbatical-rates");}catch(_){} Object.keys(RATES).forEach(c=>$("rate-"+c).value=RATES[c]); MODEL&&renderDaily(MODEL); });
let rz; addEventListener("resize",()=>{ clearTimeout(rz); rz=setTimeout(()=>{ if(MODEL && !$("p-daily").hidden) renderDailyChart(MODEL, tripDays(MODEL), isoToday()); if(MODEL && !$("p-spending").hidden) renderSpending(MODEL); },150); });
addEventListener("online", ()=>{ if (PENDING.length) syncLog(); });

// ---------- stays
// ---------- credit card pay-back reminder (card spends only; "paid back" is remembered on this device)
const PAYBACK_HOUR = 18;
const paidBack = () => ls.get("sabbatical-paidback", {});
function cardDay(date){
  const es = logEntries().filter(e=>e.date===date && e.pay!=="cash");
  const byCur = {}; es.forEach(e=>byCur[e.currency]=(byCur[e.currency]||0)+e.amount);
  return {n:es.length, gbp:Math.round(sum(es,e=>e.gbp)*100)/100, local:Object.entries(byCur).map(([c,a])=>fmtLocal(a,c)).join(" + ")};
}
function renderPayback(){
  const el = $("payback"); if (!el || !SEL) return;
  const T = isoToday(), P = paidBack(), c = cardDay(SEL);
  const owed = Math.max(0, Math.round((c.gbp-(P[SEL]||0))*100)/100);
  const evening = SEL<T || (SEL===T && new Date().getHours()>=PAYBACK_HOUR);
  // earlier days with card spends not yet marked as paid back
  const earlier = SEL===T ? [...new Set(logEntries().filter(e=>e.date<T && e.pay!=="cash").map(e=>e.date))]
    .map(d=>({d, o:Math.max(0, cardDay(d).gbp-(P[d]||0))})).filter(x=>x.o>0.004) : [];
  const earlierT = sum(earlier,x=>x.o);
  const dayWord = SEL===T ? "today" : SEL===addD(T,-1) ? "yesterday" : "on "+fmtD(SEL,{weekday:"short",day:"numeric",month:"short"});
  let html = "", cls = "payback";
  if (!c.n && !earlierT) { el.hidden = true; return; }
  if (!evening) {
    if (!c.n) { el.hidden = true; return; }
    html = `<span class="pb-ico" aria-hidden="true">💳</span><div><b>${gbp(c.gbp,2)} on your card so far today</b><small>${c.local} · reminder to pay it back at ${PAYBACK_HOUR}:00</small></div>`;
    cls += " quiet";
  } else if (owed>0.004) {
    html = `<span class="pb-ico" aria-hidden="true">💳</span><div><b>Pay back ${gbp(owed,2)} to your credit card</b><small>${c.n} card spend${c.n>1?"s":""} ${dayWord}${c.local?` · ${c.local}`:""}${P[SEL]?` · ${gbp(P[SEL],2)} already paid`:""} · cash not included · roughly, your card's rate may differ</small></div>
      <button type="button" class="btn" data-paid="${SEL}">Mark as paid</button>`;
    cls += " due";
  } else if (c.n) {
    html = `<span class="pb-ico" aria-hidden="true">✅</span><div><b>Paid back ${gbp(c.gbp,2)} for ${dayWord}</b><small>${c.local}</small></div><button type="button" class="linkbtn" data-unpaid="${SEL}">Undo</button>`;
    cls += " done";
  }
  if (earlierT>0.004) html += `<div class="pb-earlier">Also ${gbp(earlierT,2)} from ${earlier.length} earlier day${earlier.length>1?"s":""} not marked as paid (${earlier.slice(-4).map(x=>fmtD(x.d)).join(", ")}${earlier.length>4?"…":""}) <button type="button" class="linkbtn sm" data-paid-all="1">Mark all as paid</button></div>`;
  if (!html) { el.hidden = true; return; }
  el.className = cls; el.innerHTML = html; el.hidden = false;
}
$("payback").addEventListener("click", e=>{
  const P = paidBack();
  const a = e.target.closest("[data-paid]"); if (a) { P[a.dataset.paid] = cardDay(a.dataset.paid).gbp; }
  const u = e.target.closest("[data-unpaid]"); if (u) { delete P[u.dataset.unpaid]; }
  if (e.target.closest("[data-paid-all]")) { const T=isoToday(); new Set(logEntries().filter(x=>x.date<T && x.pay!=="cash").map(x=>x.date)).forEach(d=>P[d]=cardDay(d).gbp); }
  if (a || u || e.target.closest("[data-paid-all]")) { ls.set("sabbatical-paidback", P); renderPayback(); }
});
setInterval(()=>{ if (MODEL && !$("p-daily").hidden) renderPayback(); }, 60000);

// ---------- tonight card: where you sleep, how to get there, what's next
function splitContact(txt){
  const s = String(txt||"");
  const phones = [...s.matchAll(/\+?\d[\d\s()-]{6,}\d/g)].map(m=>m[0].trim());
  let addr = s; phones.forEach(p=>addr=addr.replace(p,""));
  addr = addr.replace(/\b(tel|phone|ph)\b\.?:?/gi,"").replace(/[·|;,\s]+$/,"").replace(/^[·|;,\s]+/,"").trim();
  return {addr, phones};
}
const whenRel = (iso, T) => { const n = Math.round((D(iso)-D(T))/864e5); return n===0?"today":n===1?"tomorrow":n===-1?"yesterday":n>0?`in ${n} days`:`${-n} days ago`; };
function renderTonight(M, days, day, T){
  const s = day.stop, h = s.hotel||{}, el = $("tonight");
  const checkout = addD(s.start, s.nights), isToday = day.date===T;
  const name = h.name || short(s.where);
  const {addr, phones} = splitContact(h.contact);
  const chip = s.cls==="booked" ? '<span class="chip booked">Booked</span>' : s.cls==="host" ? '<span class="chip host">With friends</span>' : `<span class="chip urgent">${esc(s.st)}</span>`;
  const outTxt = checkout===addD(day.date,1) ? `<b>Check out tomorrow</b> · ${fmtD(checkout,{weekday:"short",day:"numeric",month:"short"})}` : `Check out ${fmtD(checkout,{weekday:"short",day:"numeric",month:"short"})} · ${s.nights-day.i-1} more night${s.nights-day.i-1===1?"":"s"} after this`;
  const facts = [];
  if (addr) facts.push(`<div class="tfact"><span class="ti" aria-hidden="true">📍</span><div><div class="addr">${esc(addr)}</div>
      <div class="tbtns"><button type="button" class="linkbtn" data-taxi="${esc(addr)}">🚕 Show driver</button><a class="linkbtn" href="https://maps.apple.com/?q=${encodeURIComponent(addr)}" target="_blank" rel="noopener">🗺️ Maps</a><button type="button" class="linkbtn" data-copy="${esc(addr)}">Copy</button></div></div></div>`);
  else if (s.cls==="booked") facts.push(`<div class="tfact muted"><span class="ti" aria-hidden="true">📍</span><div>No address yet. Add it on the Hotels tab under <b>Address / contact</b> (column M), with the local-script version for taxi drivers.</div></div>`);
  phones.forEach(p=>facts.push(`<div class="tfact"><span class="ti" aria-hidden="true">📞</span><div><a href="tel:${esc(p.replace(/[^\d+]/g,""))}">${esc(p)}</a></div></div>`));
  if (h.ref) facts.push(`<div class="tfact"><span class="ti" aria-hidden="true">🔖</span><div>Booking ref <b class="mono">${esc(h.ref)}</b> <button type="button" class="linkbtn sm" data-copy="${esc(h.ref)}">Copy</button></div></div>`);
  if (h.payment && !/^n\/?a$/i.test(h.payment)) facts.push(`<div class="tfact"><span class="ti" aria-hidden="true">💳</span><div>${esc(h.payment)}</div></div>`);
  if (h.cancel && checkout>T) facts.push(`<div class="tfact"><span class="ti" aria-hidden="true">↩️</span><div>Free cancellation until ${esc(h.cancel)}</div></div>`);
  if (h.notes) facts.push(`<div class="tfact"><span class="ti" aria-hidden="true">📝</span><div>${esc(h.notes)}</div></div>`);
  if (s.cls==="todo") facts.unshift(`<div class="tfact warn"><span class="ti" aria-hidden="true">⚠️</span><div><b>Not booked yet.</b> Budget is ${gbp(s.accN,0)} a night${s.note?` · ${esc(s.note)}`:""}</div></div>`);

  // coming up: next flight, next stay, first stay still to book
  const up = [];
  const nf = M.flights.filter(f=>f.date && f.date>=day.date && !(f.date===day.date && !isToday)).sort((a,b)=>(a.date+(a.dep||"")).localeCompare(b.date+(b.dep||"")))[0];
  if (nf) up.push(`<li><span class="ti" aria-hidden="true">✈️</span><div><b>${esc(code(nf.from)||nf.from)} → ${esc(code(nf.to)||nf.to)}</b> ${whenRel(nf.date,T)==="today"||whenRel(nf.date,T)==="tomorrow"?`<span class="chip urgent">${whenRel(nf.date,T)}</span>`:`<span class="rel">${whenRel(nf.date,T)}</span>`}
      <small>${fmtD(nf.date,{weekday:"short",day:"numeric",month:"short"})}${nf.dep?` · ${esc(nf.dep)}${nf.arr?` → ${esc(nf.arr)}`:""}`:""}${nf.flight?` · ${esc(nf.flight)}`:""}${nf.booked?"":` · <span class="neg">to book${nf.by&&nf.by!=="Done"?`, ${esc(nf.by)}`:""}</span>`}</small></div></li>`);
  const idx = M.stops.indexOf(s), next = M.stops[idx+1];
  if (next) up.push(`<li><span class="ti" aria-hidden="true">🏨</span><div><b>${esc(next.hotel?.name && next.cls==="booked" ? next.hotel.name : short(next.where))}</b> <span class="rel">${whenRel(next.start,T)}</span>
      <small>${esc(short(next.where))}, ${esc(next.country)} · from ${fmtD(next.start,{weekday:"short",day:"numeric",month:"short"})} · ${next.nights} night${next.nights>1?"s":""} · ${next.cls==="booked"?"booked":next.cls==="host"?"with friends":'<span class="neg">to book</span>'}</small></div></li>`);
  const todo = M.stops.slice(idx+2).find(x=>x.cls==="todo");
  if (todo && next?.cls!=="todo") up.push(`<li><span class="ti" aria-hidden="true">📌</span><div><b>Next stay to book: ${esc(short(todo.where))}</b> <span class="rel">${whenRel(todo.start,T)}</span>
      <small>From ${fmtD(todo.start,{day:"numeric",month:"short"})} · ${todo.nights} nights · budget ${gbp(todo.accN,0)}/night</small></div></li>`);

  el.innerHTML = `<div class="t-main">
      <div class="eyebrow">🛏️ ${isToday?"Tonight":day.date===addD(T,1)?"Tomorrow night":"Night of "+fmtD(day.date,{weekday:"short",day:"numeric",month:"short"})}</div>
      <h2 class="t-name">${esc(name)}</h2>
      <div class="t-sub">${esc(short(s.where))}, ${esc(s.country)} · night ${day.i+1} of ${s.nights} ${chip}</div>
      <div class="t-out">🧳 ${outTxt}</div>
      <div class="tfacts">${facts.join("")}</div>
    </div>
    <div class="t-next"><div class="eyebrow">Coming up</div><ul>${up.join("") || '<li class="note">Nothing else on the plan. Home time!</li>'}</ul></div>`;
}
$("tonight").addEventListener("click", async e=>{
  const c = e.target.closest("[data-copy]");
  if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); const t=c.textContent; c.textContent="Copied ✓"; setTimeout(()=>c.textContent=t,1500); } catch(_){} return; }
  const t = e.target.closest("[data-taxi]");
  if (t) { $("taxi-text").textContent = t.dataset.taxi; $("taxi").hidden = false; $("taxi-close").focus(); }
});
document.body.insertAdjacentHTML("beforeend", `<div class="taxi" id="taxi" role="dialog" aria-modal="true" aria-label="Address for the driver" hidden><div class="taxi-text" id="taxi-text"></div><button type="button" class="btn" id="taxi-close">Close</button></div>`);
$("taxi").addEventListener("click", e=>{ if (e.target.id==="taxi" || e.target.id==="taxi-close") $("taxi").hidden = true; });
document.addEventListener("keydown", e=>{ if (e.key==="Escape") $("taxi").hidden = true; });

// ---------- spending tab: where the day-to-day money goes (log entries only, no hotels or flights)
let SP_FOCUS = null, SP_GRAN = "day";
function renderSpending(M){
  const days = tripDays(M); if (!days.length) return;
  const T = isoToday(), first = days[0].date, last = days[days.length-1].date;
  const dayOf = Object.fromEntries(days.map(d=>[d.date,d]));
  const all = logEntries().filter(isDaily).map(e=>({...e, kind:kindOf(e), country: dayOf[e.date]?.stop.country || (e.date<first?"Before the trip":"After the trip")}));
  const total = sum(all,e=>e.gbp);
  const pct = n => total ? Math.round(n/total*100) : 0;
  const byKind = Object.fromEntries(KINDS.map(x=>[x.k,{t:0,n:0}]));
  all.forEach(e=>{ byKind[e.kind].t+=e.gbp; byKind[e.kind].n++; });
  const ranked = KINDS.filter(x=>byKind[x.k].n).sort((a,b)=>byKind[b.k].t-byKind[a.k].t);
  if (SP_FOCUS && !byKind[SP_FOCUS]?.n) SP_FOCUS = null;
  const lastDone = T<first ? null : (T>last ? last : T);
  const elapsed = lastDone ? days.filter(d=>d.date<=lastDone) : [];
  const spentElapsed = sum(all.filter(e=>lastDone && e.date>=first && e.date<=lastDone), e=>e.gbp);
  const avg = elapsed.length ? spentElapsed/elapsed.length : 0;
  const allowAvg = elapsed.length ? sum(elapsed,d=>d.total)/elapsed.length : sum(days,d=>d.total)/days.length;
  const ref = lastDone || T;
  const last7 = sum(all.filter(e=>e.date>addD(ref,-7) && e.date<=ref),e=>e.gbp);
  const prev7 = sum(all.filter(e=>e.date>addD(ref,-14) && e.date<=addD(ref,-7)),e=>e.gbp);
  const delta = prev7 ? Math.round((last7-prev7)/prev7*100) : null;
  const firstLogged = all.reduce((m,e)=>!m||e.date<m?e.date:m, "");
  const top = ranked[0];

  $("sp-stats").innerHTML = `
    <div class="fstat"><div class="eyebrow">💸 Spent so far</div><div class="v">${gbp(total,2)}</div>
      <div class="n">${all.length} spend${all.length===1?"":"s"} logged${firstLogged?` since ${fmtD(firstLogged)}`:""}</div></div>
    <div class="fstat"><div class="eyebrow">📅 Average a day</div><div class="v ${elapsed.length&&avg>allowAvg?"neg":""}">${elapsed.length?gbp(avg,2):"–"}</div>
      <div class="n">${elapsed.length?`over ${elapsed.length} day${elapsed.length>1?"s":""} · daily budget averages ${gbp(allowAvg,2)}`:`Trip starts ${fmtD(first)}`}</div></div>
    <div class="fstat hero"><div class="eyebrow">🏆 Top category</div><div class="v sm">${top?`<span class="em" aria-hidden="true">${top.e}</span> ${top.chip}`:"–"}</div>
      <div class="n">${top?`${gbp(byKind[top.k].t,2)} · ${pct(byKind[top.k].t)}% of everything`:"Log a spend on the Daily tab"}</div></div>
    <div class="fstat"><div class="eyebrow">📈 Last 7 days</div><div class="v">${gbp(last7,2)}</div>
      <div class="n">${delta==null ? (last7?"Nothing logged the week before":"Nothing logged yet") : `${delta>=0?"▲":"▼"} ${Math.abs(delta)}% on the 7 days before`}</div></div>`;

  const kmax = top ? byKind[top.k].t : 1;
  const unused = KINDS.filter(x=>!byKind[x.k].n);
  $("sp-kinds").innerHTML = ranked.length ? ranked.map(x=>{ const b=byKind[x.k], on=SP_FOCUS===x.k;
    return `<button type="button" class="krow${on?" on":""}${SP_FOCUS&&!on?" dim":""}" data-kind="${x.k}" aria-pressed="${on}">
      <span class="em" aria-hidden="true">${x.e}</span>
      <span class="kl"><b>${x.label}</b><small>${b.n} spend${b.n>1?"s":""} · ${gbp(b.t/b.n,2)} each on average</small></span>
      <span class="kv"><b>${gbp(b.t,2)}</b><small>${pct(b.t)}%</small></span>
      <span class="kt"><i style="width:${b.t/kmax*100}%;background:var(${x.c})"></i></span></button>`; }).join("")
    + (unused.length && ranked.length ? `<p class="note kunused">Nothing yet on ${unused.map(x=>`${x.e} ${x.chip}`).join(" · ")}</p>` : "")
    : `<p class="note">Nothing logged yet. Spends you add on the Daily tab show up here.</p>`;

  const ents = SP_FOCUS ? all.filter(e=>e.kind===SP_FOCUS) : all;
  const fk = SP_FOCUS && KIND[SP_FOCUS];
  $("sp-focus").innerHTML = fk ? `Showing ${fk.e} ${esc(fk.label)} · <button type="button" class="linkbtn" data-kind="${fk.k}">Show all</button>` : "";
  $("sp-top-sub").textContent = fk ? `${fk.e} ${fk.label}` : "Across every category";
  const biggest = [...ents].sort((a,b)=>b.gbp-a.gbp).slice(0,6);
  $("sp-top").innerHTML = biggest.length ? biggest.map(e=>`<li><span class="kem" aria-hidden="true">${KIND[e.kind].e}</span><span class="what2">${esc(e.note||KIND[e.kind].label)}<small>${fmtD(e.date,{weekday:"short",day:"numeric",month:"short"})} · ${esc(e.country)}${e.currency!=="GBP"?` · ${fmtLocal(e.amount,e.currency)}`:""}</small></span><span class="amt">${gbp(e.gbp,2)}</span></li>`).join("")
    : `<li class="note">Nothing logged yet.</li>`;

  document.querySelectorAll("#p-spending [data-gran]").forEach(b=>b.setAttribute("aria-pressed", b.dataset.gran===SP_GRAN));
  renderSpendChart(days, all, ents, T);

  // by country, in trip order
  const order = [...new Set(["Before the trip", ...M.groups.map(g=>g.country), "After the trip"])];
  const byC = {}; all.forEach(e=>{ const c=byC[e.country] ||= {t:0,k:{}}; c.t+=e.gbp; c.k[e.kind]=(c.k[e.kind]||0)+e.gbp; });
  const cs = order.filter(c=>byC[c]);
  const cmax = Math.max(1, ...cs.map(c=>byC[c].t));
  $("sp-country").innerHTML = cs.length ? cs.map(c=>{ const x=byC[c];
    const nd = days.filter(d=>d.stop.country===c && lastDone && d.date<=lastDone).length;
    const topK = KINDS.filter(k=>x.k[k.k]).sort((a,b)=>x.k[b.k]-x.k[a.k])[0];
    const segs = KINDS.filter(k=>x.k[k.k]).map(k=>`<span tabindex="0" style="width:${x.k[k.k]/cmax*100}%;background:var(${k.c})" data-tip="${esc(`<b>${k.e} ${k.label}</b>${c}: ${gbp(x.k[k.k],2)} · ${Math.round(x.k[k.k]/x.t*100)}%`)}"></span>`).join("");
    return `<div class="crow"><div>${esc(c)}</div><div class="t">${segs}</div><div class="val"><b>${gbp(x.t,2)}</b><small>${nd?`${gbp(x.t/nd,2)}/day · `:""}most on ${topK.e} ${topK.chip.toLowerCase()}</small></div></div>`; }).join("")
    : `<p class="note">Nothing logged yet.</p>`;
}

function renderSpendChart(days, all, ents, T){
  const wrap = $("sp-chart-wrap");
  const first = days[0].date, last = days[days.length-1].date;
  const lastLogged = all.reduce((m,e)=>e.date>m?e.date:m, first);
  let end = [T, lastLogged, addD(first, SP_GRAN==="day"?13:27)].sort().pop(); if (end>last) end = last;
  const span = days.slice(0, days.findIndex(d=>d.date===end)+1);
  const periods = [];
  if (SP_GRAN==="day") span.forEach(d=>periods.push({from:d.date, to:d.date, days:[d], label:fmtD(d.date), name:fmtD(d.date,{weekday:"short",day:"numeric",month:"short"})}));
  else for (let i=0; i<span.length; i+=7) { const ch=days.slice(i,i+7); periods.push({from:ch[0].date, to:ch[ch.length-1].date, days:ch, label:"Wk "+(i/7+1), name:`Week ${i/7+1} · ${fmtD(ch[0].date)} – ${fmtD(ch[ch.length-1].date)}`}); }
  periods.forEach(p=>{ p.k={}; p.t=0; ents.filter(e=>e.date>=p.from && e.date<=p.to).forEach(e=>{ p.k[e.kind]=(p.k[e.kind]||0)+e.gbp; p.t+=e.gbp; }); p.budget=sum(p.days,d=>d.total); });
  const showBudget = !SP_FOCUS;
  const hi = Math.max(10, ...periods.map(p=>p.t), ...(showBudget?periods.map(p=>p.budget):[]));
  const raw = hi/4, mag = 10**Math.floor(Math.log10(raw)), step = [1,2,2.5,5,10].map(x=>x*mag).find(x=>x>=raw);
  const yMax = Math.ceil(hi*1.05/step)*step;
  const W = Math.max(320, wrap.clientWidth||900), H = 260, m = {l:46,r:12,t:18,b:34};
  const iw = W-m.l-m.r, ih = H-m.t-m.b, n = periods.length, bw = iw/n;
  const X = i => m.l + i*bw, Y = v => m.t + ih - v/yMax*ih;
  let g = `<svg class="fchart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spending by ${SP_GRAN}, stacked by category">`;
  for (let v=0; v<=yMax+1e-9; v+=step) g += `<line x1="${m.l}" x2="${W-m.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${m.l-8}" y="${Y(v)+4}" text-anchor="end" font-size="11" fill="var(--muted)">£${+v.toFixed(2)}</text>`;
  const barW = Math.max(2, bw*(SP_GRAN==="day"?0.7:0.6));
  periods.forEach((p,i)=>{ let acc=0;
    KINDS.forEach(k=>{ const v=p.k[k.k]; if(!v) return; const y0=Y(acc), y1=Y(acc+v); acc+=v;
      g += `<rect x="${X(i)+(bw-barW)/2}" y="${y1}" width="${barW}" height="${Math.max(0.5,y0-y1)}" fill="var(${k.c})"/>`; }); });
  if (showBudget) { let line=""; periods.forEach((p,i)=>{ const y=Y(p.budget); line += (i?` L${X(i)},${y}`:`M${X(i)},${y}`)+` L${X(i+1)},${y}`; });
    g += `<path d="${line}" fill="none" stroke="var(--ink-2)" stroke-width="1.5" stroke-dasharray="4 3" stroke-linejoin="round"/>`; }
  const every = Math.max(1, Math.ceil(n/(iw/58)));
  periods.forEach((p,i)=>{ if (i%every===0) g += `<text x="${X(i)+bw/2}" y="${H-12}" text-anchor="middle" font-size="11" fill="var(--ink-2)">${esc(p.label)}</text>`; });
  g += `<line x1="${m.l}" x2="${W-m.r}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--base)"/>`;
  const ti = periods.findIndex(p=>T>=p.from && T<=p.to);
  if (ti>=0 && SP_GRAN==="day") { const tx=X(ti)+bw/2; g += `<line x1="${tx}" x2="${tx}" y1="${m.t-4}" y2="${Y(0)}" stroke="var(--crit)" stroke-width="1.5" stroke-dasharray="3 3" pointer-events="none"/>`; }
  periods.forEach((p,i)=>{
    const lines = KINDS.filter(k=>p.k[k.k]).sort((a,b)=>p.k[b.k]-p.k[a.k]).map(k=>`${k.e} ${k.chip} ${gbp(p.k[k.k],2)}`).join("<br>");
    const tip = `<b>${esc(p.name)}</b>${lines || "Nothing logged"}${p.t?`<br>Total ${gbp(p.t,2)}`:""}${showBudget?` · budget ${gbp(p.budget,2)}`:""}`;
    g += `<rect x="${X(i)}" y="${m.t}" width="${bw}" height="${ih}" fill="transparent" data-tip="${esc(tip)}"/>`; });
  wrap.innerHTML = g + `</svg>`;
  const present = KINDS.filter(k=>periods.some(p=>p.k[k.k]));
  $("sp-legend").innerHTML = present.map(k=>`<span><i style="background:var(${k.c})"></i>${k.e} ${k.chip}</span>`).join("") + (showBudget?`<span><i class="dash"></i>${SP_GRAN==="day"?"Daily":"Weekly"} budget</span>`:"");
}
$("p-spending").addEventListener("click", e=>{
  const k = e.target.closest("[data-kind]"); if (k) { SP_FOCUS = SP_FOCUS===k.dataset.kind ? null : k.dataset.kind; if (MODEL) renderSpending(MODEL); return; }
  const gb = e.target.closest("[data-gran]"); if (gb) { SP_GRAN = gb.dataset.gran; if (MODEL) renderSpending(MODEL); }
});

// ---------- stays & flights
const stayChip = s => s.cls==="booked"?'<span class="chip booked">Booked</span>':s.cls==="host"?'<span class="chip host">With friends</span>':`<span class="chip todo">${esc(s.st)}</span>`;
function renderStays(M){
  const t0 = D(M.stops[0].start), end = D(addD(M.stops[M.stops.length-1].start, M.stops[M.stops.length-1].nights));
  const span = (end-t0)/864e5, dayOf = iso => (D(iso)-t0)/864e5, P = d => (d/span*100)+"%";
  $("h-journey").textContent = `The journey · ${M.nights} nights`;
  let h = `<div class="tl-months">`;
  for (let d=new Date(t0.getFullYear(),t0.getMonth()+1,1); d<end; d.setMonth(d.getMonth()+1)) h += `<span style="left:${P((d-t0)/864e5)}">${d.toLocaleDateString("en-GB",{month:"short"})}</span>`;
  h += `</div><div class="tl-strip">`;
  M.stops.forEach(s=>{
    const tip = `<b>${esc(s.hotel?.name && s.cls!=="host" ? s.hotel.name : s.where)}</b>${esc(short(s.where))}, ${esc(s.country)} · ${s.nights} night${s.nights>1?"s":""} from ${fmtD(s.start)}<br>${s.acc?gbp(s.accN)+"/night · "+gbp(s.acc):"No accommodation cost"} · ${esc(s.st)}`;
    h += `<div class="tl-seg ${s.cls}" tabindex="0" data-tip="${esc(tip)}" style="left:calc(${P(dayOf(s.start))} + 1px);width:calc(${P(s.nights)} - 2px)">${s.nights>=3?esc(short(s.where)):""}</div>`;
  });
  h += `</div>`;
  [["2026-10-25","Yokohama Marathon"],["2026-11-24","Yi Peng"],["2026-12-25","Christmas"]].forEach(([d,l])=>{ if(dayOf(d)>=0&&dayOf(d)<=span) h += `<div class="tl-event" style="left:${P(dayOf(d)+0.5)}">${l}</div>`; });
  h += `<div class="tl-countries">` + M.groups.map(g=>`<div class="tl-country" title="${esc(g.country)}" style="left:calc(${P(dayOf(g.start))} + 1px);width:calc(${P(g.nights)} - 4px)">${esc(g.country.replace("Malaysia & Singapore","Malaysia & SG"))}<small>${g.nights}n</small></div>`).join("") + `</div>`;
  $("tl").innerHTML = h;

  const bookable = M.stops.filter(s=>s.cls!=="host");
  const booked = bookable.filter(s=>s.cls==="booked");
  $("hotel-sum").textContent = `${booked.length} of ${bookable.length} booked · ${gbp(sum(booked,s=>s.acc))} booked · ${gbp(sum(bookable.filter(s=>s.cls!=="booked"),s=>s.acc))} to book`;
  let t = `<thead><tr><th>Stay</th><th>Dates</th><th class="r">Nights</th><th class="r">£ / night</th><th class="r">Total</th><th>Status</th><th>Details</th></tr></thead><tbody>`;
  M.groups.forEach(g=>{
    t += `<tr class="grp"><td colspan="4">${esc(g.country)}</td><td class="r"><span class="num">${gbp(sum(g.stops,s=>s.acc))}</span></td><td colspan="2"></td></tr>`;
    g.stops.forEach(s=>{
      const hname = s.hotel?.name;
      const det = [
        s.hotel?.payment && s.hotel.payment!=="N/A" ? `Payment: ${esc(s.hotel.payment)}` : "",
        s.hotel?.ref ? `Ref: <span class="mono">${esc(s.hotel.ref)}</span>` : "",
        s.hotel?.cancel ? `Free cancellation until ${esc(s.hotel.cancel)}` : "",
        s.hotel?.contact ? esc(s.hotel.contact) : "",
        s.hotel?.notes ? esc(s.hotel.notes) : ""
      ].filter(Boolean).join("<br>");
      t += `<tr><td><b>${esc(short(s.where))}</b>${hname?`<div class="note">${esc(hname)}</div>`:(s.cls==="todo"?`<div class="note">No property chosen yet</div>`:"")}</td><td class="nw">${fmtD(s.start,{weekday:"short",day:"numeric",month:"short"})} –<br>${fmtD(addD(s.start,s.nights),{weekday:"short",day:"numeric",month:"short"})}</td><td class="r">${s.nights}</td><td class="r">${s.accN?gbp(s.accN):"–"}</td><td class="r"><b>${s.acc?gbp(s.acc):"–"}</b></td><td>${stayChip(s)}</td><td class="note" style="min-width:220px">${det||"–"}</td></tr>`;
    });
  });
  t += `<tr class="total"><td>All stays</td><td></td><td class="r">${M.nights}</td><td></td><td class="r">${gbp(M.planned.Accommodation)}</td><td colspan="2"></td></tr></tbody>`;
  $("hotels").innerHTML = t;
}

// ---------- flights
function renderFlights(M){
  const F=M.flights, booked=F.filter(f=>f.booked), toBook=F.filter(f=>!f.booked);
  const next = F.find(f=>D(f.date)>=today);
  $("flight-kpis").innerHTML = [
    {l:"Flights",v:String(F.length),n:`${booked.length} booked · ${toBook.length} to book`},
    {l:"Paid",v:gbp(sum(booked,f=>f.cost)),n:"Booked flights"},
    {l:"Still to book",v:gbp(sum(toBook,f=>f.cost)),n:"Estimates",cls:""},
    {l:"Next flight",v:next?`${code(next.from)} → ${code(next.to)}`:"–",n:next?`${fmtD(next.date,{weekday:"short",day:"numeric",month:"short"})}${next.flight?" · "+esc(next.flight):""}`:"All flown"}
  ].map(x=>`<div class="kpi"><div class="eyebrow">${x.l}</div><div class="v">${x.v}</div><div class="n">${x.n}</div></div>`).join("");
  const byB=[]; M.allFlights.forEach(f=>{ const k=f.booking||"Other"; let g=byB.find(x=>x.k===k); if(!g){g={k,items:[]};byB.push(g);} g.items.push(f); });
  $("flights").innerHTML = byB.map(g=>{
    const tot = sum(g.items,f=>f.cost), allB = g.items.every(f=>f.booked||f.cancelled);
    return `<div class="fgroup"><h3><span>${esc(g.k)}</span><span>${gbp(tot)}${allB?" · booked":""}</span></h3>` + g.items.map(f=>{
      const urgent = !f.booked && /this week|now|asap/i.test(f.by||"");
      const chip = f.cancelled?`<span class="chip todo">${esc(f.status)}</span>`:f.booked?'<span class="chip booked">Booked</span>':`<span class="chip ${urgent?"urgent":"todo"}">Book ${esc((f.by||"").replace(/^(Mid|Late)/,m=>"by "+m.toLowerCase()).replace(/^This/,"this").replace(/^After/,"after"))}</span>`;
      const times = [f.dep?`dep ${esc(f.dep)}`:"", f.arr?`arr ${esc(f.arr)}`:""].filter(Boolean).join(" · ");
      const meta = [f.flight?`<b>${esc(f.flight)}</b>`:"", times, f.ref?`Ref <span class="mono">${esc(f.ref)}</span>`:"", esc(f.notes||"")].filter(Boolean).join(" · ");
      return `<div class="flight${D(f.date)<today?" past":""}"><div class="when"><b>${fmtD(f.date)}</b>${fmtD(f.date,{weekday:"short"})} ${D(f.date).getFullYear()}</div>
        <div style="min-width:0"><div class="codes">${esc(f.from)}<span class="arr">→</span>${esc(f.to)}</div><div class="meta">${meta}</div></div>
        <div class="amt">${f.cost?gbp(f.cost):(f.booked?'<span class="note">in ticket</span>':"–")}${chip}</div></div>`;
    }).join("") + `</div>`;
  }).join("");
}

// ---------- budget
function renderBudget(M){
  const B=M.budget, scaleMax=Math.max(B,M.totalPlan)*1.02, pct=n=>(n/scaleMax*100)+"%";
  $("h-budget").textContent = `Where the ${gbp(B)} goes`;
  const barRow = (label, sub, vals, withTag) => {
    const tot = sum(CATS,c=>vals[c.k]);
    const segs = CATS.filter(c=>vals[c.k]>0).map(c=>`<div class="seg" tabindex="0" style="background:var(${c.c});flex:${vals[c.k]} 0 0" data-tip="${esc(`<b>${c.k}</b>${label}: ${gbp(vals[c.k])}<br>${Math.round(vals[c.k]/B*100)}% of the ${gbp(B)} budget`)}" aria-label="${c.k} ${label} ${gbp(vals[c.k])}"></div>`).join("");
    return `<div class="bar-row"><div class="lab"><b>${label}</b>${sub}</div><div class="track"><div class="stack" style="width:${pct(tot)}">${segs}</div><div class="limit" style="left:${pct(B)}"></div>${withTag?`<div class="limit-tag" style="left:${pct(B)}">${gbp(B)} budget</div>`:""}</div></div>`;
  };
  let ticks=""; for(let t=0;t<=scaleMax;t+=2000) ticks+=`<span style="left:${pct(t)}">${t===0?"£0":"£"+(t/1000)+"k"}</span>`;
  $("bars").innerHTML = barRow("Planned", gbp(Math.round(M.totalPlan),0), M.planned, true) + barRow("Committed", gbp(M.totalCommitted), M.committed) + `<div class="axis"><div></div><div class="ticks">${ticks}</div></div>`;
  $("legend").innerHTML = CATS.map(c=>`<span><i style="background:var(${c.c})"></i>${c.k}</span>`).join("");
  let th = `<thead><tr><th>Category</th><th class="r">Planned</th><th class="r">Committed</th><th class="r">Still to pay</th><th style="width:22%">Committed of planned</th></tr></thead><tbody>`;
  CATS.forEach(c=>{ const p=M.planned[c.k], cm=M.committed[c.k], sh=p?Math.min(100,cm/p*100):0;
    th += `<tr><td><span class="sw" style="background:var(${c.c})"></span>${c.k}</td><td class="r">${gbp(p)}</td><td class="r">${cm?gbp(cm):"–"}</td><td class="r">${gbp(p-cm)}</td><td><div class="mini" title="${Math.round(sh)}%"><div style="width:${sh}%;background:var(${c.c})"></div></div></td></tr>`; });
  th += `<tr><td>Contingency buffer</td><td class="r ${M.buffer<0?"neg":""}">${gbp(M.buffer)}</td><td class="r">${M.other?gbp(M.other):"–"}</td><td class="r ${M.buffer<0?"neg":""}">${gbp(M.buffer-M.other)}</td><td class="note">${M.buffer<0?"Over budget":""}</td></tr>`;
  th += `<tr class="total"><td>Total</td><td class="r">${gbp(B)}</td><td class="r">${gbp(M.totalCommitted)}</td><td class="r">${gbp(B-M.totalCommitted)}</td><td class="r note">${Math.round(M.totalCommitted/B*100)}% committed</td></tr></tbody>`;
  $("cat-table").innerHTML = th;

  const byC={}; M.stops.forEach(s=>{ byC[s.country]=byC[s.country]||{total:0,nights:0}; byC[s.country].total+=s.total; byC[s.country].nights+=s.nights; });
  const spentC={}; M.d.spend.filter(s=>byC[s.country] && s.cat!=="Flights" && s.cat!=="Insurance & admin").forEach(s=>spentC[s.country]=(spentC[s.country]||0)+s.amt);
  // spends logged on the Daily tab count towards the country you were in that day
  const dayC = Object.fromEntries(tripDays(M).map(d=>[d.date,d.stop.country]));
  logEntries().filter(e=>dayC[e.date] && e.cat!=="flights" && e.cat!=="admin").forEach(e=>spentC[dayC[e.date]]=(spentC[dayC[e.date]]||0)+e.gbp);
  const cmax=Math.max(...Object.values(byC).map(x=>x.total));
  $("cbars").innerHTML = Object.entries(byC).map(([c,x])=>{ const sp=spentC[c]||0;
    return `<div class="cbar" tabindex="0" data-tip="${esc(`<b>${c}</b>${x.nights} nights · ${gbp(x.total)} budget<br>${gbp(Math.round(x.total/x.nights))} per day${sp?`<br>Committed so far: ${gbp(sp)}`:""}`)}"><div>${esc(c)}</div><div class="t"><div style="width:${x.total/cmax*100}%"></div>${sp?`<div class="spent" style="width:${Math.max(sp/cmax*100,0.8)}%"></div>`:""}</div><div class="val"><b>${gbp(x.total)}</b><small>${x.nights}n · ${gbp(Math.round(x.total/x.nights))}/day</small></div></div>`; }).join("");

  const catC = Object.fromEntries(CATS.map(c=>[c.k,c.c]));
  $("spend-sum").textContent = `${gbp(M.totalCommitted)} across ${M.d.spend.length} bookings${M.logCount?` + ${M.logCount} daily spends`:""}${M.dupRows.length?` · ${M.dupRows.length} Tracker row${M.dupRows.length>1?"s":""} matching a logged spend counted once (${M.dupRows.map(s=>`${s.desc} ${gbp(s.amt,2)}`).join(", ")})`:""}`;
  $("spend").innerHTML = `<thead><tr><th>Date</th><th>What</th><th class="r">Amount</th></tr></thead><tbody>` +
    M.d.spend.map(s=>`<tr><td class="nw">${/^\d{4}-\d\d-\d\d$/.test(s.date||"")?fmtD(s.date):esc(s.date)}</td><td><span class="sw" style="background:var(${catC[s.cat]||"--muted"})"></span>${esc(s.desc)}<div class="note">${esc(s.cat)} · ${esc(s.country)}${s.status&&s.status!=="Paid"?" · "+esc(s.status):""}</div></td><td class="r">${gbp(s.amt)}</td></tr>`).join("") +
    DCATS.map(c=>{ const es=logEntries().filter(e=>e.cat===c.k); if(!es.length) return "";
      return `<tr><td class="nw">Daily log</td><td><span class="sw" style="background:var(${c.c})"></span>${c.label} logged on the Daily tab<div class="note">${es.length} entr${es.length===1?"y":"ies"} · counted under ${esc(c.budgetCat)}</div></td><td class="r">${gbp(sum(es,e=>e.gbp),2)}</td></tr>`; }).join("") +
    `<tr class="total"><td></td><td>Total committed</td><td class="r">${gbp(M.totalCommitted)}</td></tr></tbody>`;
}

// ---------- tooltip
const tip = $("tip");
function show(t,x,y){ tip.innerHTML=t; tip.hidden=false; const w=tip.offsetWidth,h=tip.offsetHeight; let L=x+14,T=y+14; if(L+w>innerWidth-8)L=x-w-14; if(T+h>innerHeight-8)T=y-h-14; tip.style.left=Math.max(8,L)+"px"; tip.style.top=Math.max(8,T)+"px"; }
document.addEventListener("pointermove",e=>{ const t=e.target.closest?.("[data-tip]"); if(t) show(t.dataset.tip,e.clientX,e.clientY); else tip.hidden=true; });
document.addEventListener("focusin",e=>{ const t=e.target.closest?.("[data-tip]"); if(t){ const r=t.getBoundingClientRect(); show(t.dataset.tip,r.left+r.width/2,r.bottom); } });
document.addEventListener("focusout",()=>tip.hidden=true);
document.addEventListener("scroll",()=>tip.hidden=true,{passive:true});

// ---------- read the spreadsheet in the browser (SheetJS)
const XLSX_URL = "Sabbatical_Plan_and_Budget.xlsx";
const POLL_MS = 5 * 60 * 1000;

function parseWorkbook(buf){
  const wb = XLSX.read(buf, {type:"array", cellDates:false});
  const sh = n => { const s = wb.Sheets[n]; if (!s) throw new Error(`The spreadsheet has no "${n}" tab.`); return s; };
  const raw = (s, ref) => { const c = sh(s)[ref]; return c ? c.v : null; };
  const val = (s, ref) => { let v = raw(s, ref); if (typeof v === "string") { v = v.trim(); return v || null; } return v ?? null; };
  const num = (s, ref) => { const v = raw(s, ref); const n = typeof v === "number" ? v : parseFloat(v); return isFinite(n) ? n : 0; };
  const serialToISO = n => new Date(Date.UTC(1899,11,30) + Math.round(n)*864e5).toISOString().slice(0,10);
  const dateVal = (s, ref) => { const v = raw(s, ref); if (typeof v === "number") return serialToISO(v); if (typeof v === "string") { const m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`; return v.trim()||null; } return null; };
  const maxRow = s => XLSX.utils.decode_range(sh(s)["!ref"] || "A1").e.r + 1;
  const rowsUntilTotal = (s, start) => { const out=[]; for (let r=start; r<start+400 && r<=maxRow(s); r++){ const a=val(s,"A"+r); if (typeof a==="string" && /^total/i.test(a)) break; out.push(r);} return out; };

  const data = { budget: num("Overview","B3") || 10000, tripTitle: val("Overview","A1"), tripSubtitle: val("Overview","A2") };

  const hasHotels = !!wb.Sheets["Hotels"];
  let d = hasHotels && typeof raw("Hotels","C5")==="number" ? serialToISO(raw("Hotels","C5")) : "2026-10-19";
  const addDays = (iso,n) => new Date(Date.UTC(+iso.slice(0,4), +iso.slice(5,7)-1, +iso.slice(8,10)+n)).toISOString().slice(0,10);
  data.stops = [];
  rowsUntilTotal("Itinerary",5).forEach(r=>{
    if (!val("Itinerary","A"+r)) return;
    const nights = Math.round(num("Itinerary","D"+r));
    if (nights<=0) return; // a cancelled stop kept on the sheet with 0 nights (e.g. the Ha Long cruise)
    const H = k => hasHotels ? val("Hotels", k+r) : null;
    data.stops.push({
      country: val("Itinerary","A"+r), where: val("Itinerary","B"+r), start: d, nights,
      accN: hasHotels && raw("Hotels","H"+r)!=null ? num("Hotels","H"+r) : num("Itinerary","E"+r),
      foodD: num("Itinerary","F"+r), trans: num("Itinerary","G"+r), act: num("Itinerary","H"+r), misc: num("Itinerary","O"+r), rail: num("Itinerary","P"+r), note: val("Itinerary","N"+r),
      hotel: { name:H("F"), status:H("G") || ({"Yes":"Booked","N/A – host":"Staying with friends"}[val("Itinerary","M"+r)] || "To book"),
               payment:H("J"), ref:H("K"), cancel:H("L"), contact:H("M"), notes:H("N") }
    });
    d = addDays(d, nights);
  });

  data.flights = [];
  rowsUntilTotal("Flights",5).forEach(r=>{
    if (!(val("Flights","C"+r) || val("Flights","D"+r))) return;
    data.flights.push({ date:dateVal("Flights","B"+r), from:val("Flights","C"+r), to:val("Flights","D"+r), flight:val("Flights","E"+r),
      dep:val("Flights","F"+r), arr:val("Flights","G"+r), booking:val("Flights","H"+r), cost:num("Flights","I"+r),
      status:val("Flights","J"+r) || "To book", by:val("Flights","K"+r), ref:val("Flights","L"+r), notes:val("Flights","M"+r) });
  });

  const AD = "Admin & checklist";
  data.admin = [];
  rowsUntilTotal(AD,5).forEach(r=>{ if (val(AD,"A"+r)) data.admin.push({item:val(AD,"A"+r), amt:num(AD,"B"+r), status:val(AD,"C"+r), notes:val(AD,"D"+r)}); });
  data.todo = [];
  let start = 0; for (let r=1; r<=maxRow(AD); r++) if (val(AD,"A"+r)==="Task") { start=r+1; break; }
  if (start) for (let r=start; r<=maxRow(AD); r++) {
    const t = val(AD,"A"+r); if (!t) continue;
    const done = val(AD,"C"+r);
    data.todo.push({task:t, due:val(AD,"B"+r), done: !!done && !/^(no|n|false|0)$/i.test(String(done)), notes:val(AD,"D"+r)});
  }

  data.spend = [];
  for (let r=5; r<=maxRow("Tracker"); r++) {
    if (raw("Tracker","E"+r)==null || raw("Tracker","E"+r)==="") continue;
    data.spend.push({date:dateVal("Tracker","A"+r), country:val("Tracker","B"+r), cat:val("Tracker","C"+r), desc:val("Tracker","D"+r), amt:num("Tracker","E"+r), status:val("Tracker","F"+r), logId:val("Tracker","J"+r)});
  }
  if (!data.stops.length) throw new Error("No stops found on the Itinerary tab.");
  return data;
}

const fmtStamp = t => t ? new Date(t).toLocaleString("en-GB",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}) : "";
function setSource(state, text){
  const el=$("sync"); el.className = "sync " + state; el.querySelector("span").textContent = text;
}
function showError(msg){ $("load-error").hidden = false; $("load-error").innerHTML = `<strong>Couldn't read the spreadsheet.</strong> ${esc(msg)}`; }

let lastSig = null, viewingLocal = false, DATA = null;
function rerender(){ if (DATA) { try { render(build({data:DATA})); } catch(e){ console.error(e); } } }
function load(buf, when, label){
  const sig = buf.byteLength + ":" + new Uint8Array(buf).slice(-64).join(",");
  if (sig === lastSig) return false;
  const data = parseWorkbook(buf);
  lastSig = sig; DATA = data;
  $("load-error").hidden = true; $("empty").hidden = true; $("app").hidden = false;
  render(build({data}));
  showTab(currentTab);
  return true;
}

async function fetchRepoCopy(manual){
  if (viewingLocal && !manual) return;
  try {
    const res = await fetch(XLSX_URL + "?t=" + Date.now(), {cache:"no-store"});
    if (!res.ok) throw new Error(res.status === 404 ? "404" : "HTTP " + res.status);
    const buf = await res.arrayBuffer();
    const lm = res.headers.get("Last-Modified");
    load(buf);
    viewingLocal = false;
    setSource("live", `Live from ${XLSX_URL}${lm?` · file updated ${fmtStamp(lm)}`:""} · checked ${fmtStamp(Date.now())}`);
  } catch (e) {
    if (String(e.message) === "404" || e instanceof TypeError) {
      if (!MODEL) { $("empty").hidden = false; $("app").hidden = true; }
      setSource("", MODEL ? `Couldn't reach ${XLSX_URL} just now · showing what was loaded ${fmtStamp(Date.now())}` : `No spreadsheet found next to this page yet`);
    } else { showError(e.message); }
  }
}

function openLocal(file){
  if (!file) return;
  file.arrayBuffer().then(buf=>{
    try { lastSig = null; load(buf); viewingLocal = true;
      setSource("local", `Viewing ${file.name} from your computer (saved ${fmtStamp(file.lastModified)}) · not uploaded anywhere`);
    } catch(e){ showError(e.message); }
  });
}
$("file").addEventListener("change", e=>{ openLocal(e.target.files[0]); e.target.value=""; });
document.querySelectorAll("[data-open]").forEach(b=>b.addEventListener("click",()=>$("file").click()));
$("reload").addEventListener("click", ()=>{ viewingLocal=false; lastSig=null; fetchRepoCopy(true).then(refreshLog); syncWish(); });
addEventListener("dragover", e=>{ e.preventDefault(); document.body.classList.add("dragging"); });
addEventListener("dragleave", e=>{ if (e.target===document.documentElement || !e.relatedTarget) document.body.classList.remove("dragging"); });
addEventListener("drop", e=>{ e.preventDefault(); document.body.classList.remove("dragging"); const f=[...(e.dataTransfer?.files||[])].find(f=>/\.xlsx$/i.test(f.name)); if(f) openLocal(f); });
document.addEventListener("visibilitychange", ()=>{ if (!document.hidden) { fetchRepoCopy(false); refreshLog(); } });
setInterval(()=>{ fetchRepoCopy(false); refreshLog(); }, POLL_MS);

// ---------- wishlist (wishlist.json in the GitHub repo, saved with the same access code as the spend log)
const WISH_PATH = "wishlist.json";
let WISH = [], WISH_PENDING = ls.get("sabbatical-wish-pending", []), WISH_EDIT = null, wishSyncing = false, WISH_STATE = "";
function wishApply(items, ops){
  let out = items.slice();
  ops.forEach(o=>{
    if (o.op==="add" && !out.some(i=>i.id===o.item.id)) out.push(o.item);
    if (o.op==="edit") out = out.map(i=>i.id===o.id ? {...i, ...o.patch} : i);
    if (o.op==="del") out = out.filter(i=>i.id!==o.id);
  });
  return out;
}
const wishItems = () => wishApply(WISH, WISH_PENDING).sort((a,b)=>(a.order||0)-(b.order||0));
function wishQueue(op){ WISH_PENDING.push(op); ls.set("sabbatical-wish-pending", WISH_PENDING); renderWishlist(); syncWish(); }
async function wishGet(){
  const {repo, token} = cfg();
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${WISH_PATH}?t=${Date.now()}`, {headers:{Authorization:`Bearer ${token}`, Accept:"application/vnd.github+json"}, cache:"no-store"});
  if (res.status===404) return {items:[], sha:null};
  if (res.status===401 || res.status===403) throw Object.assign(new Error("GitHub didn't accept the access code."),{auth:true});
  if (!res.ok) throw new Error("GitHub returned "+res.status);
  const j = await res.json(); let data={items:[]}; try{ data = JSON.parse(b64dec(j.content)); }catch(e){}
  return {items:Array.isArray(data.items)?data.items:[], sha:j.sha};
}
async function wishPut(items, sha){
  const {repo, token} = cfg();
  const body = {message:`Update wishlist (${items.length} items)`, content:b64enc(JSON.stringify({updated:new Date().toISOString(), items}, null, 1)+"\n")};
  if (sha) body.sha = sha;
  const res = await fetch(`https://api.github.com/repos/${repo}/contents/${WISH_PATH}`, {method:"PUT", headers:{Authorization:`Bearer ${token}`, Accept:"application/vnd.github+json","Content-Type":"application/json"}, body:JSON.stringify(body)});
  if (res.status===409 || res.status===422) return null;
  if (res.status===401 || res.status===403 || res.status===404) throw Object.assign(new Error("GitHub refused the save."),{auth:true});
  if (!res.ok) throw new Error("GitHub returned "+res.status);
  return true;
}
async function syncWish(){
  const {repo, token} = cfg();
  if (!token || !repo) {
    try { const r = await fetch(WISH_PATH+"?t="+Date.now(), {cache:"no-store"}); if (r.ok) { const j = await r.json(); WISH = Array.isArray(j.items)?j.items:[]; } } catch(e){}
    WISH_STATE = WISH_PENDING.length ? "Changes saved on this device only. Add your GitHub access code in Logging setup (Daily tab) to sync them." : "Viewing only. Add your GitHub access code in Logging setup (Daily tab) to edit from this device.";
    renderWishlist(); return;
  }
  if (wishSyncing) return; wishSyncing = true; WISH_STATE = "Saving…"; renderWishlist();
  try {
    let done = false;
    for (let attempt=0; attempt<3 && !done; attempt++){
      const cur = await wishGet(); const ops = WISH_PENDING.slice();
      if (!ops.length) { WISH = cur.items; done = true; break; }
      const next = wishApply(cur.items, ops);
      if (!(await wishPut(next, cur.sha))) continue;
      WISH = next; WISH_PENDING = WISH_PENDING.slice(ops.length); ls.set("sabbatical-wish-pending", WISH_PENDING);
      done = !WISH_PENDING.length;
    }
    if (!done) throw new Error("retry");
    WISH_STATE = `Saved to GitHub · ${fmtStamp(Date.now())}`;
  } catch(e){
    WISH_STATE = e.auth ? "GitHub refused the save. Check the access code in Logging setup (Daily tab)." : `Couldn't reach GitHub – ${WISH_PENDING.length} change${WISH_PENDING.length===1?"":"s"} saved on this device and will sync when you're back online.`;
  } finally { wishSyncing = false; renderWishlist(); }
}
function renderWishlist(){
  const all = wishItems(), open = all.filter(i=>!i.done), got = all.filter(i=>i.done);
  const pend = new Set(WISH_PENDING.map(o=>o.id||o.item?.id));
  const row = it => WISH_EDIT===it.id
    ? `<li class="wl-item" data-id="${esc(it.id)}"><form class="wl-edit" data-wl-edit>
        <input type="text" name="t" value="${esc(it.title)}" maxlength="120" aria-label="Item" required>
        <input type="text" name="n" value="${esc(it.note||"")}" maxlength="200" placeholder="Note (optional)" aria-label="Note">
        <button class="btn" type="submit">Save</button><button class="linkbtn" type="button" data-wl="cancel">Cancel</button></form></li>`
    : `<li class="wl-item${it.done?" done":""}" data-id="${esc(it.id)}">
        <input type="checkbox" data-wl="toggle" ${it.done?"checked":""} aria-label="Mark ${esc(it.title)} as got">
        <div class="wl-body"><div class="wl-title">${esc(it.title)}</div>${it.note||pend.has(it.id)?`<div class="wl-note">${esc(it.note||"")}${pend.has(it.id)?`${it.note?" · ":""}waiting to sync`:""}</div>`:""}</div>
        <button type="button" class="linkbtn" data-wl="edit">Edit</button>
        <button type="button" class="del" data-wl="del" aria-label="Delete ${esc(it.title)}">×</button></li>`;
  $("wl-list").innerHTML = open.length ? open.map(row).join("") : `<li class="note wl-empty">${got.length?"Everything on the list is ticked off.":"Nothing on the list yet. Add the first thing above."}</li>`;
  $("wl-got").innerHTML = got.map(row).join("");
  $("wl-got-wrap").hidden = !got.length; $("wl-got-h").textContent = `Got it · ${got.length}`;
  $("wl-sum").textContent = all.length ? `${open.length} to get · ${got.length} got` : "";
  $("wl-status").textContent = WISH_STATE;
  if (WISH_EDIT) document.querySelector(`.wl-item[data-id="${CSS.escape(WISH_EDIT)}"] input[name=t]`)?.focus();
}
$("wl-form").addEventListener("submit", e=>{
  e.preventDefault(); const t = $("wl-title").value.trim(); if (!t) { $("wl-title").focus(); return; }
  const order = Math.max(0, ...wishItems().map(i=>i.order||0)) + 1;
  wishQueue({op:"add", item:{id:Date.now().toString(36)+Math.random().toString(36).slice(2,6), title:t.slice(0,120), note:$("wl-note").value.trim().slice(0,200), done:false, order, added:new Date().toISOString()}});
  $("wl-title").value = ""; $("wl-note").value = ""; $("wl-title").focus();
});
$("p-wishlist").addEventListener("click", e=>{
  const b = e.target.closest("[data-wl]"); if (!b) return; const id = b.closest(".wl-item")?.dataset.id; if (!id) return;
  const a = b.dataset.wl;
  if (a==="edit") { WISH_EDIT = id; renderWishlist(); }
  else if (a==="cancel") { WISH_EDIT = null; renderWishlist(); }
  else if (a==="toggle") wishQueue({op:"edit", id, patch:{done:b.checked}});
  else if (a==="del") {
    if (!b.classList.contains("confirm")) { b.classList.add("confirm"); b.textContent = "Delete?"; setTimeout(()=>{ if (b.isConnected){ b.classList.remove("confirm"); b.textContent = "×"; } }, 3000); return; }
    if (WISH_EDIT===id) WISH_EDIT = null; wishQueue({op:"del", id});
  }
});
$("p-wishlist").addEventListener("submit", e=>{
  const f = e.target.closest("[data-wl-edit]"); if (!f) return; e.preventDefault();
  const id = f.closest(".wl-item").dataset.id, t = f.t.value.trim(); if (!t) return;
  WISH_EDIT = null; wishQueue({op:"edit", id, patch:{title:t.slice(0,120), note:f.n.value.trim().slice(0,200)}});
});
$("p-wishlist").addEventListener("keydown", e=>{ if (e.key==="Escape" && WISH_EDIT) { WISH_EDIT = null; renderWishlist(); } });
addEventListener("online", ()=>{ if (WISH_PENDING.length) syncWish(); });

// ---------- boot
let currentTab = location.hash.replace("#","");
if (currentTab==="food") currentTab="daily";
if (!TABS.includes(currentTab)) { try{ currentTab = localStorage.getItem("sabbatical-tab") || "daily"; }catch(e){ currentTab="daily"; } }
if (currentTab==="food") currentTab="daily";
showTab(currentTab);
fetchRepoCopy(true).then(refreshLog);
syncWish();
})();
