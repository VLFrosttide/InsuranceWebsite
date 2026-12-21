"use strict";

// The broker dashboard is for admins (1), workers (2), and broker-linked
// clients (3). A broker sees only their own broker (enforced by the server).
const role = getRole();
const isBroker = role === "3" && !!getBrokerId();
if (!getToken() || (role !== "1" && role !== "2" && !isBroker)) {
  clearSession();
  window.location.replace("index.html");
}

// A broker only ever has one broker, so hide the search box and relabel.
function applyBrokerMode() {
  const search = document.getElementById("BrokerSearch");
  if (search) search.style.display = isBroker ? "none" : "";
  const heading = document.querySelector(".sidebar h2");
  if (heading) heading.textContent = isBroker ? t("nav.myBroker") : t("nav.brokers");
}
applyBrokerMode();

const BrokerList = document.getElementById("BrokerList");
const BrokerSearch = document.getElementById("BrokerSearch");
const UserName = document.getElementById("UserName");
const LogoutBtn = document.getElementById("LogoutBtn");
const EmptyState = document.getElementById("EmptyState");
const Detail = document.getElementById("Detail");
const DetailName = document.getElementById("DetailName");
const StatBalance = document.getElementById("StatBalance");
const StatBalanceLabel = document.getElementById("StatBalanceLabel");
const StatBalanceHint = document.getElementById("StatBalanceHint");
const StatInactive = document.getElementById("StatInactive");
const StatPolicies = document.getElementById("StatPolicies");
const PeriodRows = document.getElementById("PeriodRows");
const TotalPolicies = document.getElementById("TotalPolicies");
const PaymentsPanel = document.getElementById("PaymentsPanel");
const PaymentRows = document.getElementById("PaymentRows");
const PaymentsCount = document.getElementById("PaymentsCount");
const PaymentsTotal = document.getElementById("PaymentsTotal");
const PaymentsMsg = document.getElementById("PaymentsMsg");
const PoliciesBtn = document.getElementById("PoliciesBtn");
const PaymentBanner = document.getElementById("PaymentBanner");
const BillRows = document.getElementById("BillRows");
const BillsPanel = document.getElementById("BillsPanel");
const BillsCount = document.getElementById("BillsCount");
const BillsUnbilled = document.getElementById("BillsUnbilled");
const PoliciesPanel = document.getElementById("PoliciesPanel");
const PoliciesRows = document.getElementById("PoliciesRows");
const PoliciesSince = document.getElementById("PoliciesSince");
const InactivePoliciesBtn = document.getElementById("InactivePoliciesBtn");
const InactivePoliciesPanel = document.getElementById("InactivePoliciesPanel");
const InactivePoliciesRows = document.getElementById("InactivePoliciesRows");
const InactivePoliciesCount = document.getElementById("InactivePoliciesCount");
const PoliciesFrom = document.getElementById("PoliciesFrom");
const PoliciesTo = document.getElementById("PoliciesTo");
const PoliciesDateClear = document.getElementById("PoliciesDateClear");
const PoliciesExportBtn = document.getElementById("PoliciesExportBtn");
const PoliciesTotalBalance = document.getElementById("PoliciesTotalBalance");
const PoliciesBreakdown = document.getElementById("PoliciesBreakdown");
const PoliciesPager = document.getElementById("PoliciesPager");
const PoliciesPrevBtn = document.getElementById("PoliciesPrevBtn");
const PoliciesNextBtn = document.getElementById("PoliciesNextBtn");
const PoliciesPageLabel = document.getElementById("PoliciesPageLabel");
const Report = document.getElementById("Report");
const ReportFrom = document.getElementById("ReportFrom");
const ReportTo = document.getElementById("ReportTo");
const ReportBrokerBalance = document.getElementById("ReportBrokerBalance");
const ReportKapAndreevoCash = document.getElementById("ReportKapAndreevoCash");
const ReportKapAndreevoCard = document.getElementById("ReportKapAndreevoCard");
const ReportLesovoCash = document.getElementById("ReportLesovoCash");
const ReportLesovoCard = document.getElementById("ReportLesovoCard");
const ReportExpenses = document.getElementById("ReportExpenses");
const ReportTotal = document.getElementById("ReportTotal");
const ReportNetTotal = document.getElementById("ReportNetTotal");
const ReportMsg = document.getElementById("ReportMsg");
const CashInflowGrid = document.getElementById("CashInflowGrid");
const CashInflowMsg = document.getElementById("CashInflowMsg");

// The report is a company-wide aggregate, so broker accounts never see it.
// Hide immediately (before any async load) to avoid a flash of empty report.
if (Report && isBroker) Report.classList.add("hidden");

UserName.textContent = getUsername();
LogoutBtn.addEventListener("click", () => {
  clearSession();
  window.location.replace("index.html");
});

let brokers = [];
let selectedId = null;
let schedule = null;
let policiesHidePricing = false;

function isPricingHidden(b) {
  if (!b) return false;
  if (b.hidePricing !== undefined) return Boolean(b.hidePricing);
  const isSub = Boolean(b.IsSubBroker || b.isSubBroker);
  const hasParent =
    b.ParentBrokerId !== null &&
    b.ParentBrokerId !== undefined &&
    Number(b.ParentBrokerId) > 0;
  const configured = Boolean(b.PricingConfigured ?? b.pricingConfigured);
  return isSub && !(hasParent && configured);
}

function renderBrokerList() {
  const q = BrokerSearch.value.trim().toLowerCase();
  const items = brokers.filter((b) =>
    String(b.Name || "").toLowerCase().includes(q)
  );

  BrokerList.innerHTML = "";
  if (items.length === 0) {
    const li = document.createElement("li");
    li.className = "broker-item muted";
    li.textContent = brokers.length ? t("list.noMatches") : t("list.noBrokers");
    BrokerList.appendChild(li);
    return;
  }

  for (const b of items) {
    const li = document.createElement("li");
    li.className = "broker-item" + (b.id === selectedId ? " active" : "");
    li.dataset.id = b.id;

    const name = document.createElement("span");
    name.className = "broker-name";
    name.textContent = b.Name;

    const sub = document.createElement("span");
    sub.className = "broker-sub";
    const inactive = t("list.inactive", { n: b.InactivePolicies ?? 0 });
    const balance = brokerBalanceValue(b);
    // A signed figure alone does not say whether it is credit or debt, so the
    // side list names it. A broker whose money is hidden keeps the old line.
    sub.textContent =
      isPricingHidden(b) || balance === null
        ? inactive
        : (balance > 0
            ? t("list.credit", { amount: formatMoney(balance) })
            : balance < 0
              ? t("list.owes", { amount: formatMoney(-balance) })
              : formatMoney(0)) +
          " · " +
          inactive;

    li.appendChild(name);
    li.appendChild(sub);
    li.addEventListener("click", () => selectBroker(b.id));
    BrokerList.appendChild(li);
  }
}

// --- Bills -------------------------------------------------------------------
// A bill covers one payment period and asks for what the broker owed at its
// end. The table shows the bill as a running account: the balance brought over
// from the previous period, the period's charges (their sum is the bill's
// total), what was paid during the period, what credit was used, and what is
// still to pay. The balance brought over and the period-end debt are read from
// the broker's balance history (the same "Balance at the end of the day" the
// history page shows), so a bill struck for the period's own charges carries
// the previous period's balance the way the client expects it to.
// An earlier open bill is folded into the newest one and marked `carried`, so
// a broker has one payable bill at a time. The page shows them next to the
// periods and the banner warns with the unpaid one.
const billsById = new Map();

// The last /brokers/:id/bills answer, or null when it has not loaded.
function brokerBills(brokerId) {
  return billsById.get(Number(brokerId)) || null;
}

// The handover credit already spent on a bill (`creditApplied`, never more
// than the bill itself). A server that does not send it has none applied.
function billCreditApplied(bill) {
  const amount = Number(bill && bill.amount) || 0;
  const applied = Number(bill && bill.creditApplied) || 0;
  return Math.max(0, Math.min(amount, roundMoney(applied)));
}

// The payment movements of a broker already loaded for the Payments panel, or
// null while they have not loaded yet. Both the panel and the bill totals read
// the same cached list.
function brokerPayments(brokerId) {
  const rows = paymentsCache.get(Number(brokerId));
  return Array.isArray(rows) ? rows : null;
}

// The broker's payments dated inside a bill's period (both days included): the
// money the period's own ledger balance saw, WHATEVER bill a payment is
// connected to. The carried balance is derived from these, because the broker's
// balance (the ledger) always moves with the payment's own day. A branch top-up
// ("increase") and a hand-over ("handover") are the payments; the ledger stamps
// them in the client's wall clock, so the calendar day is the day the office
// recorded it.
//
// `types` narrows the movement types (default: both payment types).
function billDatePayments(brokerId, bill, types) {
  const rows = brokerPayments(brokerId);
  if (!rows || !rows.length) return 0;
  const start = String((bill && bill.periodStart) || "").slice(0, 10);
  const end = String((bill && bill.periodEnd) || "").slice(0, 10);
  if (!start || !end) return 0;
  const allowed = Array.isArray(types) && types.length ? types : PAYMENT_TYPES;
  let total = 0;
  for (const m of rows) {
    if (!m) continue;
    if (!allowed.includes(String(m.Type || "").trim())) continue;
    const day = toDate(m.CreatedAt);
    if (!day) continue;
    const ymd = localDateString(day);
    if (ymd >= start && ymd <= end) total += Number(m.Amount) || 0;
  }
  return roundMoney(total);
}

// The payments that count for a bill: a branch top-up ("increase") or a
// hand-over ("handover") that belongs to it, and any leftover of the broker's
// other payments that spilled over onto it. The desktop client's Bills tab
// (Insurance/renderer/WorkPage/WorkPage.js - billsPeriodPayments) and the
// server's own settlement (InsuranceServer/db/brokerBills.js -
// reconcilePayments) work it out the same way, so the three always agree.
//
// Every payment belongs to ONE bill:
//   - the bill it is connected to (`BillId` on the payment, whatever its day),
//     so money paid outside the bill's period still pays the bill the office
//     connected it to (PUT /brokers/:id/payments/:paymentId/bill);
//   - a payment with no bill belongs to the bill whose period contains its day.
// A bill struck for the period-end debt already has every payment made up to
// its last day inside its amount (that is the balance it was struck for), so a
// payment from those days - connected to it or not - is never new money for it:
// the bill's own period is added back by billFigures instead, and it can never
// spill onto another bill.
// A bill keeps what it still needs (its amount less the handover credit already
// applied to it); whatever is left over of a payment whose bill is covered is
// pooled. The pool covers the OLDEST bill still owing first, then the next one,
// until the money is used up - it may spill backwards to an older bill or
// forwards to a newer one (`bills` is the broker's bills; without it nothing
// spills). A settled bill (paid or carried into another) takes its own payments
// for display and spills nothing.
//
// `types` narrows the movement types (default: both payment types).
function billAllocatedPayments(brokerId, bill, bills, types) {
  const rows = brokerPayments(brokerId);
  const targetId = Number(bill && bill.id) || 0;
  if (!rows || !rows.length || !targetId) return 0;
  const allowed =
    Array.isArray(types) && types.length ? types : PAYMENT_TYPES;

  // Every bill the money can cover, oldest first. The bill asked about is
  // always one of them; the others are the broker's open bills.
  const order = [];
  const byId = new Map();
  const addBill = (b) => {
    const id = Number(b && b.id) || 0;
    if (!id || byId.has(id)) return;
    const need = Math.max(
      0,
      roundMoney(roundMoney(b.amount) - billCreditApplied(b))
    );
    const entry = {
      id,
      open: String((b && b.status) || "open") === "open",
      // A bill struck for the period-end debt already has every payment made up
      // to its last day inside its amount, so those payments are not new money
      // for it (see the note above).
      nets: billNetsPeriodPayments(b),
      periodStart: String((b && b.periodStart) || "").slice(0, 10),
      periodEnd: String((b && b.periodEnd) || "").slice(0, 10),
      need,
      direct: 0,
      covered: 0,
    };
    byId.set(id, entry);
    order.push(entry);
  };
  addBill(bill);
  for (const b of Array.isArray(bills) ? bills : []) {
    if (b && String(b.status || "open") !== "open") continue;
    addBill(b);
  }
  order.sort(
    (a, b) =>
      String(a.periodStart).localeCompare(String(b.periodStart)) || a.id - b.id
  );

  // 1) Every payment goes to its own bill.
  for (const m of rows) {
    if (!m) continue;
    const type = String(m.Type || "").trim();
    if (!allowed.includes(type)) continue;
    const amount = Number(m.Amount) || 0;
    if (amount <= 0) continue;
    const linked = Number(m.BillId) || 0;
    const day = toDate(m.CreatedAt);
    const ymd = day ? localDateString(day) : "";
    let target = linked ? byId.get(linked) || null : null;
    if (linked) {
      // Connected to a bill: it settles that bill whatever its day - unless
      // the bill already nets its period-end debt, where money paid on or
      // before the period's last day is already inside its amount.
      if (target && target.nets && ymd && ymd <= target.periodEnd) continue;
    } else {
      if (!ymd) continue;
      target =
        order.find(
          (b) =>
            b.periodStart &&
            b.periodEnd &&
            ymd >= b.periodStart &&
            ymd <= b.periodEnd
        ) || null;
      // An unconnected payment belongs to the bill of its own day; a bill that
      // already nets the period's payments does not take it a second time.
      if (target && target.nets) continue;
    }
    if (target) target.direct = roundMoney(target.direct + amount);
  }

  // 2) Each bill keeps what it needs; the rest is leftover. A settled bill
  // keeps its own payments for display and gives nothing to the pool.
  let pool = 0;
  for (const b of order) {
    const keep = Math.min(b.direct, b.need);
    b.covered = roundMoney(keep);
    if (!b.open) continue;
    pool = roundMoney(pool + (b.direct - keep));
  }
  // 3) The leftover covers the oldest bill still owing, then the next one,
  // until the money is used up.
  for (const b of order) {
    if (pool <= MONEY_EPS) break;
    if (!b.open) continue;
    const still = roundMoney(b.need - b.covered);
    if (still <= MONEY_EPS) continue;
    const take = Math.min(pool, still);
    b.covered = roundMoney(b.covered + take);
    pool = roundMoney(pool - take);
  }
  const target = byId.get(targetId);
  return target ? target.covered : 0;
}

// The hand-over part of the payments counting for a bill (the part that can
// also appear as the handover credit applied to it).
function billAllocatedHandovers(brokerId, bill, bills) {
  return billAllocatedPayments(brokerId, bill, bills, ["handover"]);
}

// Whether a bill's amount already has the period's payments netted into it.
// A bill struck after the server's period-end-debt rule asks for the debt at
// the end of the period - the balance already nets every payment made inside
// it - so subtracting the period's payments again would understate the bill.
// Older bills ask for the period's own total (`charges - refund + carried`),
// which leaves the payments made inside the period to be taken off here. An
// admin adjustment keeps the same split: lowered from the period total it is
// still charges-based, rewritten from a period-end debt it already nets them.
function billNetsPeriodPayments(bill) {
  if (!bill) return false;
  const charges = Number(bill.charges);
  if (!Number.isFinite(charges)) return false;
  const refund = Number(bill.refund) || 0;
  const carried = Number(bill.carriedOver) || 0;
  const own = roundMoney(Math.max(0, charges - refund + carried));
  const amount = Number(bill.amount) || 0;
  if (amount >= own - MONEY_EPS) return false;
  if (bill.originalAmount !== null && bill.originalAmount !== undefined) {
    const original = Number(bill.originalAmount);
    if (Number.isFinite(original) && original >= own - MONEY_EPS) return false;
  }
  return true;
}

// The balance a bill's period starts and ends with, as the broker history
// shows it ("Balance at the end of the day"): owed positive, a credit on the
// account negative. `opening` is the balance at the end of the day before the
// period starts, `closing` the balance at the end of the period's last day.
// The page works the carried-over balance and the period's debt out of these
// (see billFigures).
function billLedger(data, bill) {
  const map = data && data.ledger;
  if (!map || !bill) return null;
  const entry = map[String(bill.id)];
  return entry || null;
}

// The day after a "YYYY-MM-DD" day, worked out on the local calendar so a UTC
// conversion can never shift it.
function nextDayYmd(value) {
  const d = toDate(value);
  if (!d) return "";
  d.setDate(d.getDate() + 1);
  return localDateString(d);
}

// The opening (before the period's first day) and closing (after its last day)
// balance of one bill's period from the broker history - the API behind the
// balance history page. The history window is [since, until), so asking for
// the period's own days gives the balance right before and right after it.
// Returns owed-positive figures, or null when the server sends no balances (a
// worker account is not shown money) or the call fails.
async function fetchBillLedger(brokerId, bill) {
  const start = String((bill && bill.periodStart) || "").slice(0, 10);
  const end = String((bill && bill.periodEnd) || "").slice(0, 10);
  if (!start || !end) return null;
  const until = nextDayYmd(end);
  if (!until) return null;
  const qs =
    "since=" + encodeURIComponent(start) +
    "&until=" + encodeURIComponent(until) +
    "&page=1&pageSize=1&tzOffset=" + clientTzOffset();
  const data = await api("/brokers/" + brokerId + "/history?" + qs);
  const raw = (v) =>
    v === null || v === undefined || String(v).trim() === "" ? NaN : Number(v);
  const opening = raw(data && data.balanceAtStart);
  const closing = raw(data && data.balanceAtEnd);
  if (!Number.isFinite(opening) || !Number.isFinite(closing)) return null;
  return { opening: roundMoney(-opening), closing: roundMoney(-closing) };
}

// What a bill adds up to, period by period:
//   paid     the payments counting for this bill: its own (dated in the period,
//            or connected to it whatever the day) plus the leftover of other
//            payments that spilled over onto it (see billAllocatedPayments);
//   carried  what of the previous period's balance this bill carries - owed
//            when positive (added to the bill), a credit when negative (taken
//            off it);
//   total    carried + the period's charges - the bill's total before what was
//            paid or covered by credit is taken off;
//   payable  what is still to pay on the bill;
//   covered  handover credit already spent on it (`creditApplied`);
//   excess   a bill asking more than its own charges plus the balance it
//            carried from before (an admin raised it: the office corrects it).
// With the period's ledger at hand the closing balance is the authority (the
// same debt the server's period-end bills ask for); without it (a worker
// account does not see money) the bill's own figures are all there is.
function billFigures(data, bill, brokerId) {
  const amount = Number(bill && bill.amount) || 0;
  const charges = Number(bill && bill.charges);
  const hasCharges = Number.isFinite(charges);
  const refund = Number(bill && bill.refund) || 0;
  const applied = billCreditApplied(bill);
  const status = String((bill && bill.status) || "open");
  const open = status === "open";
  const id =
    brokerId === undefined || brokerId === null ? null : Number(brokerId);
  const bills = (data && data.bills) || [];
  // Whether the bill's amount already nets the payments of its own period (the
  // server's period-end-debt bill: amount = the balance of the period's last
  // day, every payment made up to then included).
  const nets = billNetsPeriodPayments(bill);
  // Payments dated inside the period (whatever bill they belong to) are the
  // money the period's ledger balance saw: the carried balance is derived from
  // them.
  const walkPaid = id === null ? 0 : billDatePayments(id, bill);
  const walkHandover =
    id === null ? 0 : billDatePayments(id, bill, ["handover"]);
  // The money counting for THIS bill beyond what its own amount already nets:
  // the payments connected to it from outside the period's ledger, plus the
  // leftover of other payments that spilled over onto it. The handover credit
  // applied to the bill is taken off too, except the part a hand-over already
  // counts: a hand-over paid inside the period is both a payment of the period
  // and the credit applied to the bill, so subtracting the two separately would
  // show a paid bill as still owing.
  const coveredPaid = id === null ? 0 : billAllocatedPayments(id, bill, bills);
  const coveredHandover =
    id === null ? 0 : billAllocatedHandovers(id, bill, bills);
  // A bill struck for the period-end debt already has the period's own payments
  // inside its amount, and the total shows them (grossed up): the allocator
  // leaves them out - so they can neither fill the bill's need a second time
  // nor spill onto the other bills - and they are added back here.
  const periodPaid = roundMoney(coveredPaid + (nets ? walkPaid : 0));
  const handoverPaid = roundMoney(
    coveredHandover + (nets ? walkHandover : 0)
  );
  const creditExtra = Math.max(0, roundMoney(applied - handoverPaid));
  // Everything that settles this bill, each payment and the credit counted once.
  const settled = roundMoney(periodPaid + creditExtra);
  const ledger = billLedger(data, bill);
  const adjusted =
    bill.originalAmount !== null && bill.originalAmount !== undefined;

  let carried = 0;
  let total = amount;
  let payable = 0;
  if (ledger && hasCharges) {
    const closing = roundMoney(Number(ledger.closing) || 0);
    const chargesNet = roundMoney(charges - refund);
    // The period's charges and its payments explain all of the balance change
    // but the brought-forward balance, which is the remainder; a credit the
    // period received for an older policy (an annulment, say) lowers it, so
    // what is shown is what of the previous period is still to be paid.
    carried = roundMoney(closing + walkPaid - chargesNet);
    total = roundMoney(carried + chargesNet);
    // A hand-adjusted bill keeps the office's figure; every other bill is what
    // its total still owes once the money that settles it is taken off.
    payable = !open
      ? 0
      : adjusted
        ? Math.max(0, roundMoney(amount - (nets ? applied : settled)))
        : Math.max(0, roundMoney(total - settled));
  } else {
    // No ledger for the period: a bill whose amount already nets everything
    // (the server's period-end debt) carries its balance inside `amount`; an
    // older charges-based bill is raised by the balance it stores as carried.
    carried = nets ? 0 : Number(bill && bill.carriedOver) || 0;
    total = roundMoney(amount + carried);
    payable = !open
      ? 0
      : Math.max(0, roundMoney(amount + carried - (nets ? applied : settled)));
  }

  // An admin can raise a bill above what its own policies and the balance it
  // carried come to; the ledger never charged the excess, so it is flagged
  // instead of being covered by payments or credit.
  const storedCarried = Number(bill && bill.carriedOver) || 0;
  const legit = hasCharges
    ? roundMoney(Math.max(0, charges - refund + storedCarried))
    : amount;
  const excess = open ? Math.max(0, roundMoney(amount - legit)) : 0;
  // An open bill with nothing left to pay is covered: by payments/handover
  // credit, or by credit carried in (a negative carried balance, a credit
  // total, or the bill's own credit) when no payment is shown yet.
  const creditCarried =
    carried < -MONEY_EPS ||
    total < -MONEY_EPS ||
    Number(bill && bill.credit) > MONEY_EPS ||
    applied > MONEY_EPS;
  const coveredByCredit = open && payable <= MONEY_EPS && creditCarried;
  const state = !open
    ? "none"
    : coveredByCredit
      ? "full"
      : settled <= MONEY_EPS
        ? "none"
        : payable <= MONEY_EPS
          ? "full"
          : "partial";

  return {
    // The money movements counting for this bill (its own payments and what
    // spilled over from others). The handover credit applied to it is shown
    // apart (`covered`) and takes the rest off `payable`.
    paid: roundMoney(periodPaid),
    covered: applied,
    carried,
    // This period's own charges: the total less the balance brought over from
    // the previous period.
    periodOwed: roundMoney(total - carried),
    total,
    payable,
    excess,
    state,
    creditCovered: coveredByCredit,
    ledger: Boolean(ledger),
  };
}

// What is still to pay on a bill (see billFigures). The bills loaded for the
// broker carry the period ledgers the figure is built on.
function billPayable(bill, brokerId) {
  if (!bill) return 0;
  if (String(bill.status || "open") !== "open") return 0;
  const data =
    brokerId === undefined || brokerId === null ? null : brokerBills(brokerId);
  return billFigures(data, bill, brokerId).payable;
}

// The open bill the banner speaks about, newest first. The bill's own amount is
// what the server counts on (an open bill with money on it), not the remainder
// after the period's payments: a bill whose charges are already covered by
// them is still open until the office confirms it, and its period is the one
// the banner has to name.
function unpaidBillFor(brokerId) {
  const data = brokerBills(brokerId);
  const bills = (data && data.bills) || [];
  return (
    bills.find(
      (bill) =>
        bill &&
        bill.status === "open" &&
        (Number(bill.amount) || 0) > MONEY_EPS
    ) || null
  );
}

// The open bill with the EARLIEST deadline (the server lists them newest
// first). Its grace is the one that decides the cut-off
// (InsuranceServer/Requests/BrokerCutOff.js enforces OPEN bills only - a
// `carried` one was folded into a newer bill, which carries its own deadline).
function oldestUnpaidBillFor(brokerId) {
  const data = brokerBills(brokerId);
  const bills = (data && data.bills) || [];
  return (
    [...bills]
      .reverse()
      .find(
        (bill) =>
          bill &&
          bill.status === "open" &&
          (Number(bill.amount) || 0) > MONEY_EPS
      ) || null
  );
}

// What the broker owes on its bills: every open bill's payable, with the
// payments counting for the bill (its own and what spilled over from other
// payments) and the handover credit applied to it taken off.
function owedTotalFor(brokerId) {
  const data = brokerBills(brokerId);
  if (!data) return 0;
  const bills = data.bills || [];
  return roundMoney(
    bills
      .filter((bill) => bill && bill.status === "open")
      .reduce((sum, bill) => sum + billPayable(bill, brokerId), 0)
  );
}

// --- Balance vs. bills -------------------------------------------------------
//
// The balance is rebuilt from the source data by the server
// (InsuranceServer/Requests/Brokers.js - refreshBrokerBalance):
//
//   CashBalance = starting balance + payments - every live policy charge
//
// so it is the LIVE running total: every policy charge is already taken off it
// when the policy is written, a positive balance is money still on account and
// a negative one is what the broker owes at this moment (policies of the
// running period included). A bill is struck for one closed period and carries
// its own figures (`amount`, `creditApplied`, `outstanding`). The two are not
// interchangeable: setting the live balance off against a bill's total invented
// a "credit" the broker never had and turned the balance of the moment into
// the bill's payable.

// The signed balance of a broker, or null when it is unknown/hidden (a broker
// without a price list, a worker account - the server sends null there).
function brokerBalanceValue(b) {
  const raw = b ? b.CashBalance : null;
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return null;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// The two halves of the balance: money still on account and what is still owed.
function brokerCredit(b) {
  const balance = brokerBalanceValue(b);
  if (balance === null) return { onAccount: 0, debt: 0, known: false };
  return {
    onAccount: balance > 0 ? balance : 0,
    debt: balance < 0 ? -balance : 0,
    known: true,
  };
}

// How the open bills of a broker stand.
//
// `gross` is what the open bills come to before what was paid or covered by
// credit (the balance carried over from the previous period plus the period's
// charges), `carried` the brought-forward part of it, `paid` the payments
// counting for each bill (its own - made in the period or connected to it
// whatever the day - plus what spilled over from other payments), `covered` the
// handover credit already applied to them (the server's `creditApplied`) and
// `payable` what is still to pay on them. `figures` holds the per-bill
// breakdown for every bill the table shows (paid/carried bills included).
function billCreditAllocation(brokerId, broker) {
  const data = brokerBills(brokerId);
  const bills = (data && data.bills) || [];
  const credit = brokerCredit(broker);

  let gross = 0;
  let paid = 0;
  let covered = 0;
  let payable = 0;
  let hasCarried = false;
  const rows = new Map();
  const figures = new Map();

  for (const bill of bills) {
    if (!bill) continue;
    const figs = billFigures(data, bill, brokerId);
    figures.set(bill.id, figs);
    if (Math.abs(figs.carried) > MONEY_EPS) hasCarried = true;
    if (bill.status !== "open") continue;
    const amount = Number(bill.amount) || 0;
    if (amount <= MONEY_EPS) continue;

    gross += figs.total;
    paid += figs.paid;
    covered += figs.covered;
    payable += figs.payable;
    rows.set(bill.id, {
      paid: figs.paid,
      covered: figs.covered,
      payable: figs.payable,
      carried: figs.carried,
      total: figs.total,
      excess: figs.excess,
      state: figs.state,
    });
  }

  // A negative balance larger than what the open bills still ask for: the rest
  // is money for the policies of the running period, not billed yet.
  const debtLeft = credit.known
    ? Math.max(0, roundMoney(credit.debt - payable))
    : 0;

  return {
    rows,
    figures,
    gross: roundMoney(gross),
    paid: roundMoney(paid),
    covered: roundMoney(covered),
    payable: roundMoney(payable),
    onAccount: credit.onAccount,
    debtLeft,
    known: credit.known,
    // False when the bills call failed: nothing is claimed about coverage then.
    loaded: Boolean(data) && !data.error,
    hasPaid: paid > MONEY_EPS,
    hasCredit: covered > MONEY_EPS,
    hasCarried,
  };
}

// The period a bill covers, with the payment window of the semi-monthly rule.
// The bill's own dates win for the range (it stores what it really covers); the
// grace dates come from the issue day, which is always a 1st or a 15th. A
// legacy 14-day bill (any other start) has no grace window: the server does not
// enforce the automatic cut-off on it (Requests/BrokerCutOff.js), so the page
// must not invent a deadline either.
function billPeriod(bill) {
  const p = periodFor(bill && bill.periodStart);
  if (!p) return null;
  const start = toDate(bill.periodStart);
  const end = toDate(bill.periodEnd);
  const semiMonthly = Boolean(
    start && (start.getDate() === 1 || start.getDate() === 15)
  );
  return {
    start: start ? localDateString(start) : p.start,
    end: end ? localDateString(end) : p.end,
    cutoff: semiMonthly ? p.cutoff : "",
    dueBy: semiMonthly ? p.dueBy : "",
    cutOffFrom: semiMonthly ? p.cutOffFrom : "",
  };
}

// The status chip of a bill: the payment state, or how much of it the period's
// payments and handover credit already cover.
function billStatus(bill, coverage) {
  const status = String((bill && bill.status) || "open");
  if (status === "paid") return { key: "bills.status.paid", cls: "is-paid" };
  if (status === "carried") {
    return { key: "bills.status.carried", cls: "is-carried" };
  }
  if (status === "open") {
    if (coverage && coverage.excess > MONEY_EPS) {
      return { key: "bills.status.anomaly", cls: "is-anomaly" };
    }
    if (coverage && coverage.state === "full") {
      return coverage.covered > MONEY_EPS || coverage.creditCovered
        ? { key: "bills.status.credit", cls: "is-credit" }
        : { key: "bills.status.paidInPeriod", cls: "is-credit" };
    }
    if (coverage && coverage.state === "partial") {
      return { key: "bills.status.partial", cls: "is-partial" };
    }
    const adjusted =
      bill.originalAmount !== null && bill.originalAmount !== undefined;
    if (adjusted) return { key: "bills.status.adjusted", cls: "is-open" };
  }
  return { key: "bills.status.open", cls: "is-open" };
}

// The bill table's columns, in order: the balance brought over from the
// previous period, the period's own charges (both added together into the
// total), what was paid in the period, what credit was used and what is still
// to pay. The carried, paid, credit and to-pay columns only appear when a bill
// has one (`has-carried` / `has-paid` / `has-credit` / `has-detail` on
// #BillsPanel, set by renderBills); without them the table keeps its plain
// columns.
const BILL_COLUMNS = [
  "period",
  "due",
  "policies",
  "carried",
  "periodOwed",
  "total",
  "paid",
  "credit",
  "payable",
  "status",
];

// `shown` holds the visibility of each optional column: carried, paid, credit
// and payable.
function billsVisibleColumns(shown) {
  const flags = shown || {};
  return BILL_COLUMNS.filter((key) => {
    if (key === "carried") return Boolean(flags.carried);
    if (key === "paid") return Boolean(flags.paid);
    if (key === "credit") return Boolean(flags.credit);
    if (key === "payable") return Boolean(flags.payable);
    return true;
  });
}

function renderBills(data, broker) {
  if (!BillRows) return;
  const bills = (data && data.bills) || [];
  const brokerId = broker ? broker.id : null;
  const alloc = billCreditAllocation(brokerId, broker);
  // The detail columns (paid in the period, credit used, to pay) only exist
  // for a broker with payments made inside a bill's period or handover credit
  // on an open bill; the carried column only when a bill brings a balance over
  // from the previous period. Without them the table keeps its plain columns.
  const showDetail = Boolean(broker) && (alloc.hasPaid || alloc.hasCredit);
  const showCarried = Boolean(broker) && alloc.hasCarried;
  const showPaid = Boolean(broker) && alloc.hasPaid;
  const showCredit = Boolean(broker) && alloc.hasCredit;
  if (BillsPanel) {
    BillsPanel.classList.toggle("has-detail", showDetail);
    BillsPanel.classList.toggle("has-carried", showCarried);
    BillsPanel.classList.toggle("has-paid", showPaid);
    BillsPanel.classList.toggle("has-credit", showCredit);
  }
  const shown = {
    carried: showCarried,
    paid: showPaid,
    credit: showCredit,
    payable: showDetail,
  };
  const columns = billsVisibleColumns(shown).length;
  BillRows.innerHTML = "";

  const carriedOwedHint = t("bills.carriedOwedHint");
  const carriedCreditHint = t("bills.carriedCreditHint");
  const periodOwedHint = t("bills.periodOwedHint");
  const totalHint = t("bills.totalHint");
  const paidHint = t("bills.paidHint");
  const creditHint = t("bills.creditHint");
  const payableHint = t("bills.payableHint");

  for (const bill of bills) {
    const period = billPeriod(bill);
    const coverage = alloc.rows.get(bill.id) || null;
    const figs =
      alloc.figures.get(bill.id) || billFigures(data, bill, brokerId);
    const status = billStatus(bill, coverage);
    const row = document.createElement("tr");
    row.className = "bill-row is-" + String(bill.status || "open");
    if (coverage && coverage.state === "full") row.classList.add("is-covered");
    // A bill an admin raised above its own policies: the ledger never charged
    // the excess, so it is flagged instead of being covered by payments.
    if (coverage && coverage.excess > MONEY_EPS) {
      row.title = t("bills.exceedsPolicies", {
        amount: formatMoney(coverage.excess),
      });
    }
    // The balance brought over from the previous period, signed the way a
    // balance is read: owed is a negative figure (yellow), a credit on the
    // account a positive one (green).
    const carried = Number(figs.carried) || 0;
    let carriedCell = "—";
    let carriedCls = "num bills-carried-col";
    let carriedTitle = "";
    if (carried > MONEY_EPS) {
      carriedCell = formatSignedMoney(-carried);
      carriedCls += " bills-carried-owed";
      carriedTitle = carriedOwedHint;
    } else if (carried < -MONEY_EPS) {
      carriedCell = formatSignedMoney(-carried);
      carriedCls += " bills-carried-credit";
      carriedTitle = carriedCreditHint;
    }
    const periodOwedCell = formatMoney(figs.periodOwed);
    const totalCell = formatMoney(figs.total);
    const coveredCell =
      coverage && coverage.covered > MONEY_EPS ? formatMoney(coverage.covered) : "—";
    const paidCell =
      coverage && coverage.paid > MONEY_EPS ? formatMoney(coverage.paid) : "—";
    const payableCell = coverage ? formatMoney(coverage.payable) : "—";
    const payableCls =
      "num bills-payable-col bills-payable" +
      (coverage ? (coverage.payable > MONEY_EPS ? " neg" : " pos") : "");
    row.innerHTML =
      "<td>" +
      escapeHtml(
        period
          ? t("table.periodRange", {
              from: formatDotDate(period.start),
              to: formatDotDate(period.end),
            })
          : "—"
      ) +
      "</td>" +
      "<td>" +
      escapeHtml(period ? formatDayEnd(period.dueBy) : "—") +
      "</td>" +
      '<td class="num">' +
      Number(bill.policyCount || 0) +
      "</td>" +
      '<td class="' +
      carriedCls +
      '"' +
      (carriedTitle ? ' title="' + escapeHtml(carriedTitle) + '"' : "") +
      ">" +
      escapeHtml(carriedCell) +
      "</td>" +
      '<td class="num" title="' +
      escapeHtml(periodOwedHint) +
      '">' +
      escapeHtml(periodOwedCell) +
      "</td>" +
      '<td class="num bill-total" title="' +
      escapeHtml(totalHint) +
      '">' +
      escapeHtml(totalCell) +
      "</td>" +
      '<td class="num bills-paid-col bill-paid" title="' +
      escapeHtml(paidHint) +
      '">' +
      escapeHtml(paidCell) +
      "</td>" +
      '<td class="num bills-credit-col bill-credit" title="' +
      escapeHtml(creditHint) +
      '">' +
      escapeHtml(coveredCell) +
      "</td>" +
      '<td class="' +
      payableCls +
      '" title="' +
      escapeHtml(payableHint) +
      '">' +
      escapeHtml(payableCell) +
      "</td>" +
      '<td><span class="bill-status ' +
      status.cls +
      '">' +
      escapeHtml(t(status.key)) +
      "</span></td>";
    BillRows.appendChild(row);
  }

  if (bills.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML =
      '<td colspan="' + columns + '" class="policies-empty">' +
      escapeHtml(data && data.error ? t("bills.loadFailed") : t("bills.empty")) +
      "</td>";
    BillRows.appendChild(row);
  }

  if (BillsCount) BillsCount.textContent = t("bills.count", { n: bills.length });

  if (BillsUnbilled) {
    // A negative balance can be larger than the open bills: the rest is money
    // for the policies of the running period, which are not billed yet.
    const showNote = alloc.loaded && alloc.debtLeft > MONEY_EPS;
    BillsUnbilled.textContent = showNote
      ? t("bills.unbilled", { amount: formatMoney(alloc.debtLeft) })
      : "";
    BillsUnbilled.classList.toggle("hidden", !showNote);
  }
}

// The balance card: the sign decides the label (credit on account vs owed) and
// the open bills explain what is billed and what is still unbilled.
function renderBalanceStat(b) {
  if (!StatBalance) return;
  const balance = brokerBalanceValue(b);
  const value = balance === null ? 0 : balance;
  const hidden = isPricingHidden(b) || balance === null;

  if (StatBalanceLabel) {
    StatBalanceLabel.textContent = hidden
      ? t("stat.balance")
      : value > 0
        ? t("stat.credit")
        : value < 0
          ? t("stat.owed")
          : t("stat.balance");
  }
  StatBalance.textContent = isPricingHidden(b)
    ? ""
    : formatMoney(Math.abs(value));
  StatBalance.className =
    "stat-value" +
    (!hidden && value > 0 ? " pos" : !hidden && value < 0 ? " neg" : "");

  if (!StatBalanceHint) return;
  let hint = "";
  const alloc = hidden ? null : billCreditAllocation(b.id, b);
  if (alloc && alloc.loaded) {
    if (alloc.debtLeft > MONEY_EPS) {
      hint = t("stat.hint.unbilled", { amount: formatMoney(alloc.debtLeft) });
    } else if (alloc.hasCredit) {
      hint =
        alloc.onAccount > MONEY_EPS
          ? t(alloc.payable > MONEY_EPS ? "stat.hint.partial" : "stat.hint.full", {
              covered: formatMoney(alloc.covered),
              total: formatMoney(alloc.gross),
              left: formatMoney(alloc.onAccount),
            })
          : alloc.payable <= MONEY_EPS
            ? t("stat.hint.covered")
            : "";
    }
  }
  StatBalanceHint.textContent = hint;
  StatBalanceHint.classList.toggle("hidden", !hint);
}

async function loadBrokerBills(brokerId) {
  const id = Number(brokerId);
  let data;
  try {
    // A bill struck for the period's own charges is reduced by the payments
    // made inside that period, so read the broker's payments together with the
    // bills before rendering either. A payments failure is not fatal: the
    // bills still render (the Payments panel reports the error on its retry).
    const [billsData] = await Promise.all([
      api("/brokers/" + id + "/bills"),
      ensureBrokerPayments(id).catch((err) => {
        console.error("Failed to load the payments:", err);
        return null;
      }),
    ]);
    data = billsData || { bills: [] };
  } catch (err) {
    console.error("Failed to load the bills:", err);
    data = { bills: [], error: true };
  }
  // The opening and closing balance of every bill's period: the table shows
  // the balance brought over from the previous period as its own figure and
  // adds it to the bill. A history failure is not fatal - the bill still
  // renders from its own figures.
  if (!data.error) {
    const ledger = {};
    await Promise.all(
      ((data && data.bills) || []).map(async (bill) => {
        try {
          const entry = await fetchBillLedger(id, bill);
          if (entry) ledger[String(bill.id)] = entry;
        } catch (err) {
          console.error("Failed to load the period balances:", err);
        }
      })
    );
    data = Object.assign({}, data, { ledger });
  }
  billsById.set(id, data);
  renderBills(data, brokers.find((b) => Number(b.id) === id) || null);
  return data;
}

// The colour of each money figure in the banner copy (style.css): the bill's
// total (white, bold), the balance carried over from the previous period
// (amber), what was paid or credited (green) and what is still to pay (red, a
// step larger). Dates get the strong deadline style (.banner-date).
const BANNER_FIGURE_CLASS = {
  amount: "banner-total",
  carried: "banner-carried",
  paid: "banner-paid",
  covered: "banner-credit",
  credit: "banner-credit",
  left: "banner-credit",
  payable: "banner-payable",
  dueDate: "banner-date",
  cutOffDate: "banner-date",
  since: "banner-date",
  issued: "banner-date",
};

// Like t(), but the banner copy comes back as HTML: the template and every
// value are escaped, and the figures the client has to tell apart are wrapped
// in a span of their own (the placeholder names decide the colour). A missing
// value leaves its placeholder in place, exactly as t() does.
function bannerT(key, vars) {
  const template = escapeHtml(t(key));
  return template.replace(/\{(\w+)\}/g, (match, name) => {
    if (!vars || vars[name] === undefined) return match;
    const value = escapeHtml(String(vars[name]));
    const cls = BANNER_FIGURE_CLASS[name];
    return cls ? '<span class="' + cls + '">' + value + "</span>" : value;
  });
}

function renderBanner(b) {
  // Every figure of the banner copy is coloured by its meaning (see
  // bannerT / BANNER_FIGURE_CLASS); the plain hint stays plain text.
  const t = bannerT;
  if (!PaymentBanner) return;
  if (isPricingHidden(b)) {
    PaymentBanner.hidden = true;
    return;
  }

  const data = brokerBills(b.id);
  const owedBill = unpaidBillFor(b.id);
  // The deadline comes from the OLDEST unpaid period (that is the grace the
  // server enforces); the amount is everything that is still owed.
  const deadlineBill = oldestUnpaidBillFor(b.id) || owedBill;
  // Without a bill (none issued yet, or the bills call failed) the running
  // period is used, so the cycle dates are still the right ones.
  const period =
    (deadlineBill && billPeriod(deadlineBill)) ||
    (schedule && schedule.periodStart
      ? periodFor(schedule.periodStart)
      : currentPeriod());
  if (!period) {
    PaymentBanner.hidden = true;
    return;
  }
  const range = formatDateRangeHuman(period.start, period.end);
  // The credit messages speak about the bill that carries the money, which is
  // the NEWEST open one (the earlier unpaid periods are folded into it), while
  // the deadline above comes from the OLDEST period - that is the grace the
  // server enforces. When both are the same bill, the two ranges are equal.
  const owedBillPeriod = (owedBill && billPeriod(owedBill)) || null;
  const billRange = owedBillPeriod
    ? formatDateRangeHuman(owedBillPeriod.start, owedBillPeriod.end)
    : range;
  // A legacy bill has no payment window, so there is nothing to count down.
  const hasWindow = Boolean(period.cutOffFrom);
  // The two days of the payment window. The times live in the copy itself (23:59
  // and 00:00), so only the days are formatted here, and with the full year: the
  // broker has to read them at a glance.
  const grace = {
    dueDate: formatDotDateFull(period.dueBy),
    cutOffDate: formatDotDateFull(period.cutOffFrom),
  };
  // The sweep latches the automatic block within a quarter of an hour of the
  // grace ending, so the page works the "grace is over" state out itself
  // instead of promising a payment window that has already closed.
  const graceOver = hasWindow && localDateString() >= period.cutOffFrom;
  const owed = owedTotalFor(b.id);
  // The payments counting for each bill (its own and what spilled over from
  // other payments), the handover credit applied to the bills and what is still
  // to pay on them: all read from the bills and the broker's own payment
  // movements. The balance is the live running total
  // (policies sold after the bill's period included), so setting it off against
  // the bill would invent a credit the broker never had and show the balance of
  // the moment as the bill's payable.
  const alloc = billCreditAllocation(b.id, b);
  const payable = owed;
  // A cut-off is reported even when the bills call failed: fall back to the
  // negative balance so the message still names a figure.
  const owedAmount =
    owed > 0 ? owed : Math.abs(Number(b.CashBalance) || 0);
  const owes = Boolean(
    owedBill ||
      (data && data.outstanding && Number(data.outstanding.count) > 0)
  );

  let message = "";
  let variant = "";
  // Lines under the message. `cls` picks the style and `tooltip` is the hint
  // shown on hover/focus; the figures inside the text carry their colour from
  // the template (see bannerT).
  const notes = [];
  const hint = t("banner.cutoffHint");

  if (b.cutOff) {
    variant = "danger";
    // The reason comes from the server: an office block is not a bill block, and
    // a bill block stays one even when the bills call failed.
    if (String(b.cutOffReason || "") === "manual") {
      message = t("banner.cutOffManual", {});
    } else {
      const cut = deadlineBill ? billPeriod(deadlineBill) : period;
      message = t("banner.cutOffBill", {
        range: cut ? formatDateRangeHuman(cut.start, cut.end) : range,
        amount: formatMoney(owedAmount),
        since: formatDotDateFull(
          b.billCutOffAt || (cut && cut.cutOffFrom) || period.cutOffFrom
        ),
      });
    }
    // The block is decided by the server from the bill alone
    // (Requests/BrokerCutOff.js does not look at the balance), so a broker with
    // credit applied can still be cut off: say what the credit covers, but
    // never claim the block lifts on its own.
    if (alloc.hasCredit) {
      notes.push({
        text: t("banner.creditCutOff", { covered: formatMoney(alloc.covered) }),
        tooltip: hint,
      });
    }
    notes.push({ text: hint, cls: "banner-note" });
  } else if (owes) {
    if (payable > MONEY_EPS) {
      // Only the total to be paid is shown. The banner is a shortcut to the
      // bill breakdown below (clicking anywhere on the box scrolls to it).
      variant = graceOver ? "danger" : "warn";
      message = t("banner.toPay", { payable: formatMoney(payable) });
    } else if (alloc.hasPaid) {
      // The period's payments cover the whole bill; it stays open until the
      // office confirms the settlement.
      variant = "success";
      message = t("banner.paidCovered", {
        range: billRange,
        amount: formatMoney(alloc.gross),
        paid: formatMoney(alloc.paid),
      });
      if (alloc.hasCredit) {
        notes.push({
          text: t("banner.creditAppliedNote", {
            covered: formatMoney(alloc.covered),
          }),
          cls: "banner-note",
        });
      }
    } else {
      // Covered by the handover credit already applied to the bill.
      variant = "success";
      message =
        alloc.onAccount > MONEY_EPS
          ? t("banner.creditCovers", {
              range: billRange,
              amount: formatMoney(alloc.gross),
              left: formatMoney(alloc.onAccount),
            })
          : t("banner.creditCovered", {
              range: billRange,
              amount: formatMoney(alloc.gross),
            });
    }
  } else if (alloc.onAccount > MONEY_EPS && alloc.loaded) {
    // Nothing to pay and money on account: the next bill will use it. Only said
    // when the bills really loaded - a failed call proves nothing.
    variant = "info";
    message = t("banner.creditOnly", {
      credit: formatMoney(alloc.onAccount),
    });
    notes.push({ text: t("banner.settled"), cls: "banner-note" });
  } else if (alloc.loaded) {
    // No open bill and no credit: the broker is up to date.
    variant = "info";
    message = t("banner.settled");
  } else {
    // The bills call failed, so nothing is claimed about the payment state -
    // only the cycle is named.
    variant = "info";
    message = t("banner.cycle", {
      range,
      issued: formatDotDateFull(period.cutoff),
    });
  }

  PaymentBanner.className = "banner " + variant;
  // An open bill makes the whole box a shortcut to the bill breakdown below
  // (the amount inside it is part of the same click target).
  const actionable = Boolean(owes) && Boolean(BillsPanel);
  PaymentBanner.classList.toggle("is-clickable", actionable);
  if (actionable) {
    PaymentBanner.setAttribute("role", "button");
    PaymentBanner.setAttribute("tabindex", "0");
    PaymentBanner.setAttribute("title", t("banner.breakdownHint"));
  } else {
    PaymentBanner.removeAttribute("role");
    PaymentBanner.removeAttribute("tabindex");
    PaymentBanner.removeAttribute("title");
  }
  PaymentBanner.innerHTML = "";

  const line = document.createElement("div");
  line.className = "banner-line";
  line.innerHTML = message;
  PaymentBanner.appendChild(line);

  for (const note of notes) {
    if (!note || !note.text) continue;
    const noteLine = document.createElement("div");
    noteLine.className = note.cls || "banner-cutoff";
    noteLine.innerHTML = note.text;
    // A note that still needs the hover hint keeps the tooltip (style.css).
    if (note.tooltip) {
      noteLine.setAttribute("data-tooltip", note.tooltip);
      noteLine.setAttribute("tabindex", "0");
    }
    PaymentBanner.appendChild(noteLine);
  }

  PaymentBanner.hidden = false;
}

// The banner is a shortcut to the bill breakdown: scroll the bills table into
// view and flash it once, so the client sees what the total to pay is made of.
function jumpToBillBreakdown() {
  const target = BillsPanel || BillRows;
  if (!target) return;
  if (typeof target.scrollIntoView === "function") {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  if (!BillsPanel) return;
  BillsPanel.classList.remove("is-flash");
  // Force a reflow so a second click restarts the flash.
  void BillsPanel.offsetWidth;
  BillsPanel.classList.add("is-flash");
  setTimeout(() => BillsPanel.classList.remove("is-flash"), 1500);
}

if (PaymentBanner) {
  // The whole box is the click target, not just the number inside it.
  PaymentBanner.addEventListener("click", () => {
    if (PaymentBanner.classList.contains("is-clickable")) {
      jumpToBillBreakdown();
    }
  });
  PaymentBanner.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!PaymentBanner.classList.contains("is-clickable")) return;
    event.preventDefault();
    jumpToBillBreakdown();
  });
}

let policiesData = [];
let policySort = { key: "created", dir: -1 };
// Date range of the policies panel, as "YYYY-MM-DD" strings.
// `policiesDefaultFrom` is the last payment date (start of the current payment
// period). An empty `to` means "up to today".
let policiesDefaultFrom = "";
let policiesRange = { from: "", to: "" };
// Bumped on every policies request so a slow, outdated response is ignored.
let policiesRequestId = 0;
// The policies table is paged in the browser: the whole date range is loaded
// (so the total and the Excel export cover all of it) and shown a page at a time.
const POLICIES_PAGE_SIZE = 24;
let policiesPage = 1;

// Local calendar day as "YYYY-MM-DD" (built from local components, so the day
// never shifts around midnight).
function localDateString(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}

// --- Payment report (company-wide totals) ------------------------------------

// Read a number from a set of candidate field names on an object. Returns
// `undefined` when no usable value is found, so callers can chain fallbacks.
function pickPaymentValue(data, keys) {
  if (!data) return undefined;
  for (const key of keys) {
    const v = data[key];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

// Accept both a flat shape ({ kapAndreevoCash, kapAndreevoCard, ... }) and a
// nested shape ({ kapAndreevo: { cash, card }, lesovo: { cash, card } }).
function normalizePayments(data) {
  data = data || {};
  const kap = data.kapAndreevo || data.KapAndreevo || {};
  const les = data.lesovo || data.Lesovo || {};
  return {
    kapAndreevoCash:
      pickPaymentValue(data, ["kapAndreevoCash", "KapAndreevoCash", "cashKapAndreevo"]) ??
      pickPaymentValue(kap, ["cash"]) ??
      0,
    kapAndreevoCard:
      pickPaymentValue(data, ["kapAndreevoCard", "KapAndreevoCard", "cardKapAndreevo"]) ??
      pickPaymentValue(kap, ["card"]) ??
      0,
    lesovoCash:
      pickPaymentValue(data, ["lesovoCash", "LesovoCash", "cashLesovo"]) ??
      pickPaymentValue(les, ["cash"]) ??
      0,
    lesovoCard:
      pickPaymentValue(data, ["lesovoCard", "LesovoCard", "cardLesovo"]) ??
      pickPaymentValue(les, ["card"]) ??
      0,
    // Company expenses for the period (money paid out, not collected). The
    // server may return it flat or as { expenses: { total } }.
    expenses:
      pickPaymentValue(data, [
        "expenses",
        "Expenses",
        "totalExpenses",
        "TotalExpenses",
        "expense",
        "Expense",
      ]) ??
      pickPaymentValue(data.expenses || data.Expenses, ["total", "Total", "amount", "Amount"]) ??
      0,
  };
}

// --- Payment periods --------------------------------------------------------
// A bill is issued on the 1st and on the 15th, so a period is the half of a
// month: 1..14 is billed on the 15th, 15..month end on the 1st of the next
// month. The rule belongs to the server
// (InsuranceServer/Requests/PaymentSchedule.js); it is repeated here in a few
// lines so the page can label, page and default to periods without a call.
function periodStartForDay(value) {
  const d = toDate(value);
  if (!d) return "";
  return localDateString(
    new Date(d.getFullYear(), d.getMonth(), d.getDate() <= 14 ? 1 : 15)
  );
}

// The period a day (or a period start) belongs to, with its deadline dates.
function periodFor(value) {
  const d = toDate(value);
  if (!d) return null;
  const firstHalf = d.getDate() <= 14;
  const y = d.getFullYear();
  const m = d.getMonth();
  const start = new Date(y, m, firstHalf ? 1 : 15);
  const end = firstHalf ? new Date(y, m, 14) : new Date(y, m + 1, 0);
  // Issued on the 15th (first half) or on the 1st of the next month.
  const cutoff = firstHalf ? new Date(y, m, 15) : new Date(y, m + 1, 1);
  // Three days to pay, counting the issue day.
  const dueBy = new Date(cutoff);
  dueBy.setDate(dueBy.getDate() + 2);
  const cutOffFrom = new Date(cutoff);
  cutOffFrom.setDate(cutOffFrom.getDate() + 3);
  return {
    start: localDateString(start),
    end: localDateString(end),
    cutoff: localDateString(cutoff),
    dueBy: localDateString(dueBy),
    cutOffFrom: localDateString(cutOffFrom),
  };
}

function nextPeriodStartOf(startYmd) {
  const d = toDate(startYmd);
  if (!d) return "";
  return d.getDate() <= 14
    ? localDateString(new Date(d.getFullYear(), d.getMonth(), 15))
    : localDateString(new Date(d.getFullYear(), d.getMonth() + 1, 1));
}

function previousPeriodStartOf(startYmd) {
  const d = toDate(startYmd);
  if (!d) return "";
  return d.getDate() <= 14
    ? localDateString(new Date(d.getFullYear(), d.getMonth() - 1, 15))
    : localDateString(new Date(d.getFullYear(), d.getMonth(), 1));
}

// The period running today (used until the server's schedule arrives).
function currentPeriod() {
  return periodFor(localDateString(new Date()));
}

// The period a report defaults to: the one that is running now, which is what a
// broker reads a report for. (The old window was the payment window, which is
// now only three days long: the issue day plus the grace.)
function defaultReportRange() {
  if (schedule && schedule.periodStart && schedule.periodEnd) {
    return { from: schedule.periodStart, to: schedule.periodEnd };
  }
  const p = currentPeriod();
  return { from: p.start, to: p.end };
}

async function loadReport() {
  if (!Report) return;

  // Company-wide aggregate — only meaningful for admins/workers.
  if (isBroker) {
    Report.classList.add("hidden");
    return;
  }
  Report.classList.remove("hidden");

  if (!ReportFrom.value || !ReportTo.value) {
    const r = defaultReportRange();
    if (!ReportFrom.value) ReportFrom.value = r.from;
    if (!ReportTo.value) ReportTo.value = r.to;
  }

  const from = ReportFrom.value.trim();
  const to = ReportTo.value.trim();
  const qs = [];
  if (from) qs.push("from=" + encodeURIComponent(from));
  if (to) qs.push("to=" + encodeURIComponent(to));

  let payments = {
    kapAndreevoCash: 0,
    kapAndreevoCard: 0,
    lesovoCash: 0,
    lesovoCard: 0,
    expenses: 0,
  };

  let brokerBalance = 0;
  ReportMsg.textContent = "";
  ReportMsg.className = "msg report-msg";
  try {
    const data = await api(
      "/reports/payments" + (qs.length ? "?" + qs.join("&") : "")
    );
    payments = normalizePayments(data);
    brokerBalance = pickPaymentValue(data, ["brokerBalance", "BrokerBalance"]) ?? 0;
  } catch (err) {
    ReportMsg.textContent = err.message || t("report.loadFailed");
    ReportMsg.className = "msg report-msg error";
  }

  ReportBrokerBalance.textContent = formatMoney(brokerBalance);
  ReportKapAndreevoCash.textContent = formatMoney(payments.kapAndreevoCash);
  ReportKapAndreevoCard.textContent = formatMoney(payments.kapAndreevoCard);
  ReportLesovoCash.textContent = formatMoney(payments.lesovoCash);
  ReportLesovoCard.textContent = formatMoney(payments.lesovoCard);

  // Expenses are money paid out, so they are shown as a negative amount: the
  // five money cells then add up to the grand total exactly, and the grand
  // total plus the (negative) expenses gives the total after expenses.
  const expenses = Math.abs(Number(payments.expenses) || 0);
  ReportExpenses.textContent = formatMoney(-expenses);

  const total =
    brokerBalance +
    payments.kapAndreevoCash +
    payments.kapAndreevoCard +
    payments.lesovoCash +
    payments.lesovoCard;
  ReportTotal.textContent = formatMoney(total);
  ReportNetTotal.textContent = formatMoney(total - expenses);
}

// --- Cash inflow report (per-broker inflows) ---------------------------------

// Pull a broker name from a set of candidate field names on an entry.
function pickCashInflowName(item) {
  if (!item) return "";
  if (typeof item === "string") return item.trim();
  for (const key of [
    "brokerName",
    "BrokerName",
    "name",
    "Name",
    "broker",
    "Broker",
  ]) {
    const v = item[key];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return String(v).trim();
    }
  }
  return "";
}

// Accept a bare array, or a wrapper object such as
// { brokers: [...] }, { items: [...] }, { entries: [...] },
// { cashInflow: [...] }, { cashInflows: [...] } or { inflows: [...] }.
function normalizeCashInflow(data) {
  let list = [];
  if (Array.isArray(data)) {
    list = data;
  } else if (data && typeof data === "object") {
    list =
      data.brokers ||
      data.items ||
      data.entries ||
      data.cashInflow ||
      data.cashInflows ||
      data.inflows ||
      data.data ||
      [];
  }
  if (!Array.isArray(list)) list = [];

  const rows = [];
  for (const item of list) {
    const name = pickCashInflowName(item);
    const cashInflow =
      pickPaymentValue(item, [
        "amount",
        "Amount",
        "cashInflow",
        "CashInflow",
        "inflow",
        "Inflow",
        "paid",
        "Paid",
        "value",
        "Value",
      ]) ?? 0;

    // Owed for the period = the sum of every insurance made by this broker
    // within the requested window. The server reports it under several names.
    const owedForPeriod =
      pickPaymentValue(item, [
        "totalOwed",
        "TotalOwed",
        "owed",
        "Owed",
        "insuranceTotal",
        "InsuranceTotal",
        "insurances",
        "Insurances",
        "policiesTotal",
        "PoliciesTotal",
        "insuranceSum",
        "InsuranceSum",
        "debt",
        "Debt",
      ]) ?? 0;

    // Broker balance right before the period's payment — a signed balance where
    // a negative value means the broker owes money.
    const previousBalance =
      pickPaymentValue(item, [
        "leftover",
        "Leftover",
        "leftoverBalance",
        "LeftoverBalance",
        "previousBalance",
        "PreviousBalance",
        "openingBalance",
        "OpeningBalance",
        "carriedBalance",
        "CarriedBalance",
        "broughtForward",
        "BroughtForward",
        "carryOver",
        "CarryOver",
      ]) ?? 0;

    // Weekly balance is this cycle only: inflow minus owed, excluding any
    // balance carried over from earlier cycles.
    const weeklyBalance = cashInflow - owedForPeriod;

    // Leftover balance = the broker balance right before payment, adjusted by
    // this period's insurances (owed) and payments (inflow). A payment reduces
    // what the broker owes, so a balance of -100 plus a 50 payment leaves -50.
    const leftoverBalance = previousBalance + cashInflow - owedForPeriod;

    // Keep rows that have meaningful data: any owed/balance amount, or a
    // cash inflow of at least €200 (the previous inclusion rule).
    const significant =
      Math.abs(owedForPeriod) > MONEY_EPS ||
      Math.abs(previousBalance) > MONEY_EPS ||
      cashInflow >= 200;
    if (!significant) continue;

    rows.push({
      name: name || t("report.cashInflow.unknownBroker"),
      cashInflow,
      owedForPeriod,
      weeklyBalance,
      previousBalance,
      leftoverBalance,
    });
  }

  return rows;
}

// Interpolate a heat colour for a weekly balance: red for the most negative
// (brokers who owe the most this period) through to green for the most positive.
function weeklyHeat(value, min, max) {
  const t = max === min ? 0.5 : (value - min) / (max - min);
  const hue = Math.round(140 * t); // min -> 0 (red), max -> 140 (green)
  return {
    color: "hsl(" + hue + ", 70%, 45%)",
    tint: "hsla(" + hue + ", 70%, 45%, 0.16)",
  };
}

// Build a single cash-inflow card. `isTotal` marks the all-brokers sum card.
// When `isTotal` is true the four stats become sort controls for the table;
// `sortKey` highlights the active one and `onSort` is called on click.
function buildCashInflowCard(row, isTotal, heat, sortKey, sortDir, onSort) {
  const card = document.createElement("div");
  card.className = "cashinflow-card" + (isTotal ? " cashinflow-total" : "");

  const nameEl = document.createElement("span");
  nameEl.className = "cashinflow-name";
  nameEl.textContent = row.name;

  const stats = document.createElement("div");
  stats.className = "cashinflow-stats";

  // `hint` is the one-line explanation shown in a tooltip on hover/focus.
  // Touch devices have no hover, so the same text is listed in the
  // "What do these numbers mean?" glossary above the cards.
  const addStat = (key, label, value, cls, color, hint) => {
    const item = document.createElement("div");
    item.className = "cashinflow-stat";
    if (hint) item.setAttribute("data-tooltip", hint);

    if (isTotal) {
      item.classList.add("cashinflow-stat-sort");
      item.setAttribute("role", "button");
      item.setAttribute("tabindex", "0");
      if (key === sortKey) item.classList.add("active");
      const activate = () => onSort && onSort(key);
      item.addEventListener("click", activate);
      item.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activate();
        }
      });
    }

    const labelEl = document.createElement("span");
    labelEl.className = "cashinflow-stat-label";
    labelEl.textContent =
      isTotal && key === sortKey ? label + (sortDir === 1 ? " ↑" : " ↓") : label;

    const valueEl = document.createElement("span");
    valueEl.className = "cashinflow-stat-value" + (cls ? " " + cls : "");
    valueEl.textContent = formatMoney(value);
    if (color) valueEl.style.color = color;

    item.appendChild(labelEl);
    item.appendChild(valueEl);
    stats.appendChild(item);
  };

  addStat(
    "owedForPeriod",
    t("report.cashInflow.totalOwed"),
    row.owedForPeriod,
    "",
    isTotal ? "var(--accent)" : "",
    t("report.cashInflow.totalOwed.hint")
  );
  addStat(
    "cashInflow",
    t("report.cashInflow.cashInflow"),
    row.cashInflow,
    "cashinflow-inflow",
    "",
    t("report.cashInflow.cashInflow.hint")
  );
  addStat(
    "weeklyBalance",
    t("report.cashInflow.weeklyBalance"),
    row.weeklyBalance,
    row.weeklyBalance > 0 ? "cashinflow-weekly-pos" : "cashinflow-weekly-neg",
    "",
    t("report.cashInflow.weeklyBalance.hint")
  );
  addStat(
    "leftoverBalance",
    t("report.cashInflow.leftover"),
    row.leftoverBalance,
    "cashinflow-leftover",
    "",
    t("report.cashInflow.leftover.hint")
  );

  card.appendChild(nameEl);
  card.appendChild(stats);

  // Colour-code the card itself by this broker's weekly balance.
  if (!isTotal && heat) {
    card.style.borderLeftColor = heat.color;
    card.style.background =
      "linear-gradient(90deg, " + heat.tint + ", transparent 55%)";
  }

  return card;
}

// Current sort key for the cash-inflow table. Defaults to the weekly balance.
let cashInflowSortKey = "weeklyBalance";
// Sort direction: -1 = highest first (descending), 1 = lowest first (ascending).
let cashInflowSortDir = -1;

function renderCashInflow(rows) {
  // Sort a copy by the selected value, falling back to the weekly balance then
  // the amount owed for the period for stable ordering. `cashInflowSortDir`
  // flips between highest first (-1) and lowest first (1).
  const sorted = rows.slice().sort((a, b) => {
    return (
      (Number(b[cashInflowSortKey]) - Number(a[cashInflowSortKey]) ||
        Number(b.weeklyBalance) - Number(a.weeklyBalance) ||
        Number(b.owedForPeriod) - Number(a.owedForPeriod)) *
      cashInflowSortDir
    );
  });

  // Heat range across brokers so the gradient always spans the full weekly
  // balance spread: red for the most negative, green for the most positive.
  let minWeekly = Infinity;
  let maxWeekly = -Infinity;
  for (const row of rows) {
    if (row.weeklyBalance < minWeekly) minWeekly = row.weeklyBalance;
    if (row.weeklyBalance > maxWeekly) maxWeekly = row.weeklyBalance;
  }
  if (!Number.isFinite(minWeekly)) minWeekly = 0;
  if (!Number.isFinite(maxWeekly)) maxWeekly = 0;

  // One combined card summing every broker into an all-brokers total. Its four
  // stats are the clickable sort controls.
  const totals = rows.reduce(
    (acc, row) => {
      acc.owedForPeriod += row.owedForPeriod;
      acc.cashInflow += row.cashInflow;
      acc.weeklyBalance += row.weeklyBalance;
      acc.leftoverBalance += row.leftoverBalance;
      return acc;
    },
    {
      name: t("report.cashInflow.allBrokers"),
      owedForPeriod: 0,
      cashInflow: 0,
      weeklyBalance: 0,
      leftoverBalance: 0,
    }
  );

  CashInflowGrid.innerHTML = "";
  CashInflowGrid.appendChild(
    buildCashInflowCard(
      totals,
      true,
      null,
      cashInflowSortKey,
      cashInflowSortDir,
      (key) => {
        if (cashInflowSortKey === key) {
          cashInflowSortDir *= -1;
        } else {
          cashInflowSortKey = key;
          cashInflowSortDir = -1;
        }
        renderCashInflow(rows);
      }
    )
  );

  for (const row of sorted) {
    CashInflowGrid.appendChild(
      buildCashInflowCard(
        row,
        false,
        weeklyHeat(row.weeklyBalance, minWeekly, maxWeekly)
      )
    );
  }
}

async function loadCashInflow() {
  if (!CashInflowGrid) return;

  // Company-wide aggregate — only meaningful for admins/workers.
  if (isBroker) {
    CashInflowGrid.innerHTML = "";
    CashInflowMsg.textContent = "";
    CashInflowMsg.className = "msg report-msg";
    return;
  }

  if (!ReportFrom.value || !ReportTo.value) {
    const r = defaultReportRange();
    if (!ReportFrom.value) ReportFrom.value = r.from;
    if (!ReportTo.value) ReportTo.value = r.to;
  }

  const from = ReportFrom.value.trim();
  const to = ReportTo.value.trim();
  const qs = [];
  if (from) qs.push("from=" + encodeURIComponent(from));
  if (to) qs.push("to=" + encodeURIComponent(to));

  CashInflowGrid.innerHTML = "";
  CashInflowMsg.textContent = "";
  CashInflowMsg.className = "msg report-msg";

  let rows = [];
  try {
    const data = await api(
      "/reports/cash-inflow" + (qs.length ? "?" + qs.join("&") : "")
    );
    rows = normalizeCashInflow(data);
  } catch (err) {
    CashInflowMsg.textContent = err.message || t("report.cashInflow.loadFailed");
    CashInflowMsg.className = "msg report-msg error";
    return;
  }

  if (rows.length === 0) {
    const empty = document.createElement("p");
    empty.className = "cashinflow-empty";
    empty.textContent = t("report.cashInflow.empty");
    CashInflowGrid.appendChild(empty);
    return;
  }

  renderCashInflow(rows);
}

ReportFrom.addEventListener("change", loadReport);
ReportTo.addEventListener("change", loadReport);
ReportFrom.addEventListener("change", loadCashInflow);
ReportTo.addEventListener("change", loadCashInflow);

// --- Cash inflow report: fold/unfold -----------------------------------------
// The block is a native <details>, so clicking its title folds the per-broker
// figures away and the browser handles the keyboard and the announced state.
// Only the chosen state is remembered here, so whoever does not need the
// figures keeps them out of the way on the next visit; the first visit opens
// them (the markup ships with `open`).
const CashInflowPanel = document.getElementById("CashInflowPanel");
const CASH_INFLOW_OPEN_KEY = "cashInflowOpen";

function readCashInflowOpen() {
  try {
    return localStorage.getItem(CASH_INFLOW_OPEN_KEY) !== "0";
  } catch (err) {
    // Storage can be blocked (private mode): the block simply stays open.
    return true;
  }
}

if (CashInflowPanel) {
  CashInflowPanel.open = readCashInflowOpen();
  // The glossary <details> inside the block fires toggle events as well.
  CashInflowPanel.addEventListener("toggle", (event) => {
    if (event.target !== CashInflowPanel) return;
    try {
      localStorage.setItem(
        CASH_INFLOW_OPEN_KEY,
        CashInflowPanel.open ? "1" : "0"
      );
    } catch (err) {
      // Persisting is a nicety; folding still works without it.
    }
  });
}

// --- Policies panel date range ------------------------------------------------
//
// The panel defaults to "since the last payment" (the start of the current
// payment period), but the From/To pickers can move the window anywhere, as
// far back as records exist. The server applies the range (?from / ?to).

// Normalise a date-ish value to the "YYYY-MM-DD" form a date input expects.
function dateInputValue(v) {
  const d = toDate(v);
  return d ? localDateString(d) : "";
}

function isDefaultPoliciesRange() {
  return policiesRange.from === policiesDefaultFrom && !policiesRange.to;
}

// The clear button is only useful when the range differs from the default.
function updatePoliciesClearButton() {
  PoliciesDateClear.classList.toggle("hidden", isDefaultPoliciesRange());
}

// Write the active range back into the two date inputs.
function syncPoliciesRangeFields() {
  PoliciesFrom.value = policiesRange.from;
  PoliciesTo.value = policiesRange.to;
  updatePoliciesClearButton();
}

// Back to the default range: from the last payment date up to today.
function resetPoliciesRange() {
  if (!policiesDefaultFrom) {
    policiesDefaultFrom = dateInputValue(schedule && schedule.periodStart);
  }
  policiesRange = { from: policiesDefaultFrom, to: "" };
  policiesPage = 1;
  syncPoliciesRangeFields();
}

// Apply the range typed/picked in the inputs and reload the policies. An empty
// From falls back to the last payment date. The inputs themselves are not
// rewritten here (that would interrupt typing); they are synced on blur.
function applyPoliciesRangeFromInputs() {
  policiesRange = {
    from: PoliciesFrom.value || policiesDefaultFrom,
    to: PoliciesTo.value || "",
  };
  policiesPage = 1;
  updatePoliciesClearButton();
  loadPolicies();
}

// Query string for the policies request. The default range sends no
// parameters, so the server keeps using its own last payment date.
function policiesRangeParams() {
  if (isDefaultPoliciesRange()) return "";
  const qs = [];
  if (policiesRange.from) qs.push("from=" + encodeURIComponent(policiesRange.from));
  if (policiesRange.to) qs.push("to=" + encodeURIComponent(policiesRange.to));
  return qs.length ? "?" + qs.join("&") : "";
}

// Subtitle under the panel title: "Since {date}" or "{from} – {to}".
function renderPoliciesSince() {
  const { from, to } = policiesRange;
  if (!from) {
    PoliciesSince.textContent = "";
  } else if (to) {
    PoliciesSince.textContent = formatDate(from) + " – " + formatDate(to);
  } else {
    PoliciesSince.textContent = t("policies.since", { date: formatDate(from) });
  }
}

function renderPoliciesTotal() {
  if (policiesHidePricing) {
    PoliciesTotalBalance.textContent = "";
    PoliciesTotalBalance.classList.add("hidden");
    return;
  }
  PoliciesTotalBalance.classList.remove("hidden");
  // Annulled policies only contribute their live annulled price (the rest of
  // their price was refunded), so the total matches the sum of the breakdown.
  const total = policiesEffectiveTotal(policiesData);
  PoliciesTotalBalance.textContent =
    t("policies.totalBalance") + ": " + formatMoney(total);
}

// --- Price breakdown ---------------------------------------------------------
// Group the listed policies by price (and currency) so the panel and the Excel
// export can show how many policies of each price there are, e.g.
// "10× 19 EUR, 20× 30 EUR". Prices are rounded like everywhere else on the
// site (whole amounts only).
//
// Annulled policies are kept out of these groups: their price was refunded, so
// they are listed on their own line under their live annulled price (the
// annulment fee the server keeps — see `policyAnnulledPrice`).
function policyAnnulledPrice(p) {
  if (!p) return 0;
  // `AnnulFee` is the live fee stored with the annulment; the other names are
  // accepted in case the API starts exposing the annulled price by itself.
  for (const key of [
    "AnnulFee", "annulFee", "AnnulPrice", "annulPrice",
    "AnnulledPrice", "annulledPrice",
  ]) {
    const v = p[key];
    if (v === undefined || v === null || String(v).trim() === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  // Older servers do not send the fee at all: fall back to the policy price so
  // the annulled line still shows an amount instead of 0.
  const price = Number(p.Price);
  return Number.isFinite(price) ? price : 0;
}

// The amount a policy still contributes to the totals: a normal policy its
// price, an annulled one only its live annulled price (the rest was refunded).
function policyEffectivePrice(p) {
  if (isPolicyAnnulled(p)) return policyAnnulledPrice(p);
  const price = Number(p && p.Price);
  return Number.isFinite(price) ? price : 0;
}

// Sum of a set of policies, each at its effective price. The broker history's
// "Total balance" and the sub-broker "Total owed" both go through this, so
// every policy total on the page is added up the same way.
function policiesEffectiveTotal(policies) {
  return (policies || []).reduce(
    (sum, p) => sum + policyEffectivePrice(p),
    0
  );
}

function groupPoliciesByPrice(policies, priceOf) {
  const groups = new Map();
  for (const p of policies || []) {
    const price = roundMoney(priceOf(p));
    const currency = String(p.CurrencyType ?? "").trim();
    const key = price + "|" + currency;
    const group = groups.get(key);
    if (group) {
      group.count += 1;
    } else {
      groups.set(key, { price, currency, count: 1 });
    }
  }
  // Cheapest type first, so the breakdown always reads the same way.
  return Array.from(groups.values()).sort(
    (a, b) => a.price - b.price || a.currency.localeCompare(b.currency)
  );
}

// Active policies only — annulled ones are counted on their own line.
function policyPriceGroups(policies) {
  return groupPoliciesByPrice(
    (policies || []).filter((p) => !isPolicyAnnulled(p)),
    (p) => Number(p.Price || 0)
  );
}

// Annulled policies, grouped by the live annulled price they contribute.
function policyAnnulledGroups(policies) {
  return groupPoliciesByPrice(
    (policies || []).filter((p) => isPolicyAnnulled(p)),
    policyAnnulledPrice
  );
}

// "19 EUR" (the currency is left out when the API does not return one).
function policyPriceLabel(group) {
  return formatMoney(group.price) + (group.currency ? " " + group.currency : "");
}

// One entry per price type: "10× 19 EUR".
function policyPriceGroupItems(groups) {
  return groups.map((group) =>
    t("policies.breakdownItem", {
      count: group.count,
      price: policyPriceLabel(group),
    })
  );
}

function policiesBreakdownItems(policies) {
  return policyPriceGroupItems(policyPriceGroups(policies));
}

// "3× 9 EUR" lines for the annulled policies (their live annulled price).
function policiesAnnulledBreakdownItems(policies) {
  return policyPriceGroupItems(policyAnnulledGroups(policies));
}

// One line inside the breakdown block; the annulled line gets its own class so
// it can be tinted like the annulled table rows.
function policiesBreakdownLine(text, annulled) {
  const line = document.createElement("div");
  if (annulled) line.className = "policies-breakdown-annulled";
  line.textContent = text;
  return line;
}

// "By price: 10× 19 EUR, 20× 30 EUR" under the panel title, followed by
// "Annulled: 2× 9 EUR" for the annulled policies. Hidden while pricing is
// hidden for the broker (the panel shows no prices at all then).
function renderPoliciesBreakdown() {
  const items = policiesHidePricing ? [] : policiesBreakdownItems(policiesData);
  const annulledItems = policiesHidePricing
    ? []
    : policiesAnnulledBreakdownItems(policiesData);
  PoliciesBreakdown.textContent = "";
  if (!items.length && !annulledItems.length) {
    PoliciesBreakdown.classList.add("hidden");
    return;
  }
  if (items.length) {
    PoliciesBreakdown.appendChild(
      policiesBreakdownLine(t("policies.breakdown", { items: items.join(", ") }))
    );
  }
  if (annulledItems.length) {
    PoliciesBreakdown.appendChild(
      policiesBreakdownLine(
        t("policies.breakdownAnnulled", { items: annulledItems.join(", ") }),
        true
      )
    );
  }
  PoliciesBreakdown.classList.remove("hidden");
}

function policySortValue(p) {
  if (policySort.key === "created") {
    const d = toDate(p.CreationDate);
    return d ? d.getTime() : Number.NEGATIVE_INFINITY;
  }
  return policySort.key === "policy" ? p.PolicyNumber : p.BlancNumber;
}

function comparePolicies(a, b) {
  if (policySort.key === "created") {
    return policySortValue(a) - policySortValue(b);
  }
  const av = policySortValue(a);
  const bv = policySortValue(b);
  const na = Number(av);
  const nb = Number(bv);
  if (
    av != null && bv != null && av !== "" && bv !== "" &&
    !Number.isNaN(na) && !Number.isNaN(nb)
  ) {
    return na - nb;
  }
  return String(av ?? "").localeCompare(String(bv ?? ""), undefined, { numeric: true });
}

function sortedPolicies() {
  const arr = policiesData.slice();
  arr.sort((a, b) => comparePolicies(a, b) * policySort.dir);
  return arr;
}

// --- Policy field accessors (tolerant of different API field names) ----------

function policyCarNumber(p) {
  if (!p) return "";
  for (const key of [
    "CarNumber", "CarRegNumber", "CarRegistrationNumber",
    "VehicleNumber", "VehicleRegNumber", "VehicleRegistrationNumber",
    "RegistrationNumber", "RegNumber", "Registration",
    "LicensePlate", "PlateNumber", "Plate", "NumberPlate",
    "CarNo", "RegistrationNo", "RegNo", "RegPlate",
  ]) {
    const v = p[key];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return String(v).trim();
    }
  }
  return "";
}

function policyDuration(p) {
  if (!p) return "";
  for (const key of [
    "Duration", "InsuranceDuration", "DurationMonths", "Months",
    "InsuranceMonths", "Period", "InsurancePeriod", "Term",
    "InsuranceTerm", "ValidityMonths", "DurationInMonths",
  ]) {
    const v = p[key];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return String(v).trim();
    }
  }
  return "";
}

function isPolicyAnnulled(p) {
  if (!p) return false;
  for (const key of [
    "IsAnnulled", "isAnnulled", "Annulled", "annulled",
    "IsCanceled", "isCanceled", "IsCancelled", "isCancelled",
    "Canceled", "Cancelled",
  ]) {
    const v = p[key];
    if (v === undefined || v === null || v === "" || v === false) continue;
    const s = String(v).toLowerCase();
    if (s === "false" || s === "0" || s === "no") continue;
    return true;
  }
  const status = String(p.Status ?? p.status ?? "").toLowerCase();
  return (
    status === "annulled" ||
    status === "canceled" ||
    status === "cancelled" ||
    status === "annulment" ||
    status === "iptal" ||
    status === "anulirana"
  );
}

function updatePolicySortHeaders() {
  document.querySelectorAll("#PoliciesPanel th[data-sort]").forEach((th) => {
    const active = th.getAttribute("data-sort") === policySort.key;
    th.classList.toggle("sort-asc", active && policySort.dir === 1);
    th.classList.toggle("sort-desc", active && policySort.dir === -1);
    th.setAttribute(
      "aria-sort",
      active ? (policySort.dir === 1 ? "ascending" : "descending") : "none"
    );
  });
}

function renderPolicies(data) {
  const currentBroker = brokers.find((x) => x.id === selectedId);
  policiesHidePricing = Boolean(
    (data && data.hidePricing) ||
      (data && data.broker && isPricingHidden(data.broker)) ||
      isPricingHidden(currentBroker)
  );
  policiesData = data.policies || [];
  // The server is the source of truth for the last payment date. If it differs
  // from what we had (or we had none yet), adopt it; a panel still showing the
  // default range follows the new date.
  const serverDefault = dateInputValue(data.schedule && data.schedule.periodStart);
  if (serverDefault && serverDefault !== policiesDefaultFrom) {
    const wasDefault = isDefaultPoliciesRange();
    policiesDefaultFrom = serverDefault;
    if (wasDefault) {
      policiesRange = { from: serverDefault, to: "" };
      syncPoliciesRangeFields();
    } else {
      updatePoliciesClearButton();
    }
  }
  renderPoliciesSince();
  renderPolicyTable();
}

// Previous / "Page x of y" / Next under the table. Hidden when everything
// fits on one page.
function renderPoliciesPager(totalPages) {
  PoliciesPager.classList.toggle("hidden", totalPages <= 1);
  PoliciesPageLabel.textContent = t("history.pageOf", {
    page: policiesPage,
    total: totalPages,
  });
  PoliciesPrevBtn.disabled = policiesPage <= 1;
  PoliciesNextBtn.disabled = policiesPage >= totalPages;
}

function renderPolicyTable() {
  const priceTh = document.querySelector(
    '#PoliciesPanel th[data-i18n="policies.col.price"]'
  );
  const currTh = document.querySelector(
    '#PoliciesPanel th[data-i18n="policies.col.currency"]'
  );
  if (priceTh) priceTh.classList.toggle("hidden", policiesHidePricing);
  if (currTh) currTh.classList.toggle("hidden", policiesHidePricing);

  PoliciesRows.innerHTML = "";
  const policies = sortedPolicies();
  // Keep the page within bounds (the list may have shrunk since it was set).
  const totalPages = Math.max(1, Math.ceil(policies.length / POLICIES_PAGE_SIZE));
  policiesPage = Math.min(Math.max(1, policiesPage), totalPages);
  const pageStart = (policiesPage - 1) * POLICIES_PAGE_SIZE;
  for (const p of policies.slice(pageStart, pageStart + POLICIES_PAGE_SIZE)) {
    const annulled = isPolicyAnnulled(p);
    const row = document.createElement("tr");
    if (annulled) row.classList.add("annulled");
    // An annulled policy shows its live annulled price (the annulment fee it
    // still contributes) instead of the refunded price; the original price
    // stays available as a tooltip.
    const priceCell = annulled
      ? '<td class="num annulled-price" title="' +
        escapeHtml(t("policies.originalPrice", { price: formatMoney(p.Price) })) +
        '">' +
        formatMoney(policyEffectivePrice(p)) +
        "</td>"
      : '<td class="num">' + formatMoney(p.Price) + "</td>";
    row.innerHTML =
      "<td>" +
      escapeHtml(p.PolicyNumber) +
      (annulled
        ? '<span class="annulled-badge">' +
          escapeHtml(t("policies.annulled")) +
          "</span>"
        : "") +
      "</td>" +
      "<td>" + escapeHtml(p.BlancNumber) + "</td>" +
      (policiesHidePricing
        ? ""
        : priceCell +
          "<td>" +
          escapeHtml(p.CurrencyType) +
          "</td>") +
      "<td>" + escapeHtml(formatDate(p.CreationDate)) + "</td>";
    PoliciesRows.appendChild(row);
  }
  if (policies.length === 0) {
    const emptyMessage = isDefaultPoliciesRange()
      ? t("policies.empty")
      : t("policies.emptyForRange");
    const colSpan = policiesHidePricing ? 3 : 5;
    const row = document.createElement("tr");
    row.innerHTML =
      '<td colspan="' +
      colSpan +
      '" class="policies-empty">' +
      escapeHtml(emptyMessage) +
      "</td>";
    PoliciesRows.appendChild(row);
  }
  updatePolicySortHeaders();
  renderPoliciesTotal();
  renderPoliciesBreakdown();
  renderPoliciesPager(totalPages);
}

document.querySelectorAll("#PoliciesPanel th[data-sort]").forEach((th) => {
  th.addEventListener("click", () => {
    const key = th.getAttribute("data-sort");
    if (policySort.key === key) {
      policySort.dir *= -1;
    } else {
      policySort.key = key;
      policySort.dir = key === "created" ? -1 : 1;
    }
    policiesPage = 1;
    renderPolicyTable();
  });
});

PoliciesPrevBtn.addEventListener("click", () => {
  policiesPage -= 1;
  renderPolicyTable();
});
PoliciesNextBtn.addEventListener("click", () => {
  policiesPage += 1;
  renderPolicyTable();
});

PoliciesFrom.addEventListener("change", applyPoliciesRangeFromInputs);
PoliciesTo.addEventListener("change", applyPoliciesRangeFromInputs);
// Once editing is finished, show the range actually in effect (e.g. refill an
// emptied From with the last payment date).
PoliciesFrom.addEventListener("blur", syncPoliciesRangeFields);
PoliciesTo.addEventListener("blur", syncPoliciesRangeFields);

PoliciesDateClear.addEventListener("click", () => {
  resetPoliciesRange();
  loadPolicies();
});

// --- Excel export -----------------------------------------------------------
// "Policies since last payment" is exported as a real .xlsx workbook built by
// xlsx.js - the same OOXML file the desktop client writes and its "Reconcile
// daily report" reads (that feature cannot open the old .xls HTML table).
//
// The sheet is laid out the way the reconcile expects it: the first row names
// the columns (the policy / blank / car / term / price / valid-from headers of
// all three languages are recognised there), then one row per policy. The total
// and the per-price breakdown follow below; the reconcile ignores those rows
// because none of their policy, blank or car cells looks like a number.
//
// A date cell as the export shows it: "dd.mm.yyyy" (a bare string, so the
// reconcile reads it exactly as it was written).
function policyExportFormatDate(raw) {
  const d = toDate(raw);
  if (!d) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return pad(d.getDate()) + "." + pad(d.getMonth() + 1) + "." + d.getFullYear();
}

// A policy's own valid-from date (StartDate) is exported, not its creation
// timestamp: that is the date the reconcile compares a policy by, and for a
// policy sold in advance the two are not the same day. Rows written before
// StartDate existed fall back to their creation date.
function policyExportDate(p) {
  const raw = (p && (p.StartDate ?? p.startDate)) || (p && p.CreationDate) || "";
  return policyExportFormatDate(raw);
}

// When the policy was created (sold). Kept as a column of its own next to the
// valid-from date above: for a policy sold in advance the two differ, and the
// broker needs the day the policy was written.
function policyExportCreatedDate(p) {
  if (!p) return "";
  const raw =
    p.CreationDate ??
    p.creationDate ??
    p.CreatedAt ??
    p.createdAt ??
    p.CreatedDate ??
    p.createdDate ??
    "";
  return policyExportFormatDate(raw);
}

// A stored duration (days) in the shift-log shorthand the reconcile and the
// daily reports use: 15 -> "15D", 30 -> "1M", 90 -> "3M". Anything else is
// exported as written, so no information is dropped.
function policyExportDuration(p) {
  const raw = policyDuration(p);
  const days = Number(raw);
  if (!raw || !Number.isFinite(days)) return raw;
  if (days === 15) return "15D";
  if (days === 30) return "1M";
  if (days === 90) return "3M";
  return String(days);
}

// Build the export as the columns + rows an xlsx.js workbook takes.
// `hidePricing` mirrors the on-screen pricing visibility: a broker whose
// pricing is hidden gets no price, currency, total or breakdown, so the file
// cannot leak amounts.
function policiesExportSheet(policies, hidePricing) {
  const columns = [
    { label: t("policies.col.policy"), width: 16 },
    { label: t("policies.col.blanc"), width: 14 },
    { label: t("policies.col.carNumber"), width: 14 },
    { label: t("policies.col.duration"), width: 9 },
  ];
  if (!hidePricing) {
    columns.push({ label: t("policies.col.price"), width: 10 });
    columns.push({ label: t("policies.col.currency"), width: 9 });
  }
  columns.push({ label: t("policies.col.validFrom"), width: 15 });
  columns.push({ label: t("policies.col.status"), width: 12 });
  // Extra columns (created, and anything added later) come after the ones the
  // reconcile looks for, so its header-based column lookup is unaffected.
  columns.push({ label: t("policies.col.created"), width: 12 });
  const emptyRow = () => new Array(columns.length).fill("");

  const rows = policies.map((p) => {
    const annulled = isPolicyAnnulled(p);
    const row = [
      String(p.PolicyNumber ?? ""),
      String(p.BlancNumber ?? ""),
      policyCarNumber(p),
      policyExportDuration(p),
    ];
    if (!hidePricing) {
      // An annulled policy contributes its live annulled price (the annulment
      // fee); the rest of its price was refunded.
      row.push(roundMoney(policyEffectivePrice(p)));
      row.push(String(p.CurrencyType ?? ""));
    }
    row.push(policyExportDate(p));
    row.push(annulled ? t("policies.annulled") : "");
    // The day the policy was written, separately from its valid-from date.
    row.push(policyExportCreatedDate(p));
    return row;
  });

  if (!hidePricing) {
    const total = policies.reduce((sum, p) => sum + policyEffectivePrice(p), 0);
    const totalRow = emptyRow();
    totalRow[0] = t("policies.totalSum");
    totalRow[4] = roundMoney(total);
    rows.push(totalRow);
  }

  // How many policies of each price there are (e.g. "10× 19 EUR"), listed under
  // the total so the export carries the same summary as the panel. Annulled
  // policies are listed apart, at their live annulled price.
  const breakdownSections = hidePricing
    ? []
    : [
        {
          title: t("policies.breakdownTitle"),
          items: policiesBreakdownItems(policies),
        },
        {
          title: t("policies.breakdownAnnulledTitle"),
          items: policiesAnnulledBreakdownItems(policies),
        },
      ];
  for (const section of breakdownSections) {
    if (!section.items.length) continue;
    const titleRow = emptyRow();
    titleRow[0] = section.title;
    rows.push(titleRow);
    for (const item of section.items) {
      const itemRow = emptyRow();
      itemRow[0] = item;
      rows.push(itemRow);
    }
  }

  return { columns, rows };
}

// Save a workbook built by policiesExportSheet() as a real .xlsx file.
function downloadSpreadsheet(sheet, filename) {
  const bytes = buildXlsxFile({
    sheetName: "Policies",
    columns: sheet.columns,
    rows: sheet.rows,
  });
  const blob = new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// File name for the export: the default range keeps the historical name, a
// custom range is named after its dates.
function policiesExportName() {
  if (isDefaultPoliciesRange() || !policiesRange.from) {
    return "policies-since-last-payment.xlsx";
  }
  return (
    "policies-" +
    policiesRange.from +
    "-to-" +
    (policiesRange.to || localDateString()) +
    ".xlsx"
  );
}

// Download the currently visible "Policies since last payment" rows as a real
// Excel (.xlsx) workbook, so the file opens in every spreadsheet program and
// the desktop's "Reconcile daily report" can read it back. Text cells keep the
// leading zeros of the policy and blanc numbers.
function exportPoliciesExcel() {
  downloadSpreadsheet(
    policiesExportSheet(sortedPolicies(), policiesHidePricing),
    policiesExportName()
  );
}

PoliciesExportBtn.addEventListener("click", exportPoliciesExcel);

async function selectBroker(id) {
  // Re-selecting the same broker (e.g. after a language change) keeps the
  // chosen policies date range; switching broker resets it to the default.
  const sameBroker = selectedId === id;
  selectedId = id;
  renderBrokerList();

  const b = brokers.find((x) => x.id === id);
  if (!b) return;

  const hidePricing = isPricingHidden(b);
  policiesHidePricing = hidePricing;

  DetailName.textContent = b.Name;
  const statBalanceCard = StatBalance ? StatBalance.closest(".stat") : null;
  if (statBalanceCard) {
    statBalanceCard.classList.toggle("hidden", hidePricing);
  }
  StatInactive.textContent = b.InactivePolicies ?? 0;

  const periods = b.periods || [];
  PeriodRows.innerHTML = "";

  let totalPolicies = 0;

  for (const p of periods) {
    totalPolicies += Number(p.policies || 0);

    const row = document.createElement("tr");
    row.innerHTML =
      "<td>" +
      escapeHtml(
        t("table.periodRange", {
          from: formatDotDate(p.start),
          to: formatDotDate(p.end),
        })
      ) +
      "</td>" +
      '<td class="num">' + Number(p.policies || 0) + "</td>";
    PeriodRows.appendChild(row);
  }

  TotalPolicies.textContent = totalPolicies;
  StatPolicies.textContent = totalPolicies;

  // Bills first: the banner speaks about the unpaid one, and the table shows
  // them next to the periods they cover. Bills carry prices, so a broker whose
  // pricing is hidden gets none (not even in the DOM).
  if (BillsPanel) BillsPanel.classList.toggle("hidden", hidePricing);
  if (hidePricing) {
    billsById.delete(Number(id));
    if (BillsPanel) {
      BillsPanel.classList.remove("has-credit");
      BillsPanel.classList.remove("has-carried");
      BillsPanel.classList.remove("has-paid");
      BillsPanel.classList.remove("has-detail");
    }
    if (BillRows) BillRows.innerHTML = "";
    if (BillsCount) BillsCount.textContent = "";
    if (BillsUnbilled) {
      BillsUnbilled.textContent = "";
      BillsUnbilled.classList.add("hidden");
    }
  } else {
    await loadBrokerBills(id);
  }
  renderBalanceStat(b);
  renderBanner(b);
  InactivePoliciesPanel.classList.add("hidden");
  if (!sameBroker) resetPoliciesRange();
  policySort = { key: "created", dir: -1 };

  EmptyState.classList.add("hidden");
  Detail.classList.remove("hidden");

  await Promise.all([loadPolicies(), loadPayments()]);
}

BrokerSearch.addEventListener("input", renderBrokerList);

// --- Payments (money the broker actually handed over) -----------------------

// A payment is money received: a branch top-up ("increase") or a payment handed
// straight to the owner ("handover"). Both live in the broker's balance ledger,
// and the history endpoint is the only one that lists them; the ledger is read
// page by page and filtered here. Payments are rare next to policy charges, so
// the result is cached per broker for the life of the page.
const PAYMENT_TYPES = ["increase", "handover"];
const PAYMENT_PAGE_SIZE = 100;
let paymentsRequestId = 0;
const paymentsCache = new Map();

// The client's offset from UTC in minutes, as the server's date helpers expect
// it (positive east of UTC). Movements are stamped in the client's wall clock,
// so without it a payment recorded in the last few hours would fall outside the
// history window's upper bound.
function clientTzOffset() {
  return -new Date().getTimezoneOffset();
}

async function fetchBrokerPayments(brokerId) {
  const collected = [];
  const seen = new Set();
  let page = 1;
  let totalPages = 1;

  do {
    const data = await api(
      "/brokers/" + brokerId + "/history?page=" + page +
        "&pageSize=" + PAYMENT_PAGE_SIZE +
        "&tzOffset=" + clientTzOffset()
    );
    for (const m of (data && data.movements) || []) {
      if (!PAYMENT_TYPES.includes(String(m.Type || "").trim())) continue;
      const key = m.id === undefined || m.id === null ? null : String(m.id);
      if (key !== null) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      collected.push(m);
    }
    totalPages = Number(data && data.totalPages) || 1;
    page += 1;
  } while (page <= totalPages);

  // Newest first, exactly like the ledger pages they came from.
  collected.sort((a, b) => {
    const ta = toDate(a.CreatedAt);
    const tb = toDate(b.CreatedAt);
    const byDate = (tb ? tb.getTime() : 0) - (ta ? ta.getTime() : 0);
    return byDate || (Number(b.id) || 0) - (Number(a.id) || 0);
  });
  return collected;
}

// The broker's payment movements, fetched once and kept for the session. Both
// the Payments panel and the bill totals read this cache.
async function ensureBrokerPayments(brokerId) {
  const id = Number(brokerId);
  if (paymentsCache.has(id)) return paymentsCache.get(id);
  const rows = await fetchBrokerPayments(id);
  paymentsCache.set(id, rows);
  return rows;
}

// "15–31.12.2026" - a bill's period written the way the desktop client writes
// it: the ending day carries the month and the year, a range crossing a month
// keeps the starting month and one crossing a year keeps both years.
function billPeriodShort(bill) {
  const part = (value) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || "").trim());
    return m ? { y: m[1], m: m[2], d: m[3] } : null;
  };
  const from = part(bill && bill.periodStart);
  const to = part(bill && bill.periodEnd);
  if (from && to) {
    if (from.y === to.y && from.m === to.m) {
      return from.d + "–" + to.d + "." + to.m + "." + to.y;
    }
    if (from.y === to.y) {
      return from.d + "." + from.m + "–" + to.d + "." + to.m + "." + to.y;
    }
    return from.d + "." + from.m + "." + from.y + "–" + to.d + "." + to.m + "." + to.y;
  }
  if (from) return from.d + "." + from.m + "." + from.y;
  if (to) return to.d + "." + to.m + "." + to.y;
  return "";
}

// --- Connecting a payment to a bill ------------------------------------------
// A payment the broker made (a top-up or a hand-over) can be connected to one
// of its bills: broker_payments.BillId, set with
// PUT /brokers/:id/payments/:paymentId/bill (admins only). The money then counts
// for that bill whatever day it was paid - the rule the bills table works its
// figures out with (billAllocatedPayments) and the server settles by
// (InsuranceServer/db/brokerBills.js - reconcilePayments), the same way the
// desktop client's Brokers tab does it.

// "#12 · 15–31.12.2026" - the bill a payment is connected to, or "—" when it
// has none (or the row is not a payment at all).
function paymentBillLabel(row) {
  const id = Number(row && (row.BillId ?? row.billId)) || 0;
  if (!id) return "—";
  const period = billPeriodShort({
    periodStart: row.BillPeriodStart || row.billPeriodStart || "",
    periodEnd: row.BillPeriodEnd || row.billPeriodEnd || "",
  });
  return period ? "#" + id + " · " + period : "#" + id;
}

// The bill a picker option names: "#12 · 15–31.12.2026 · 3,245 EUR · Open".
function paymentBillOptionLabel(bill) {
  const due =
    bill && bill.outstanding !== undefined && bill.outstanding !== null
      ? bill.outstanding
      : bill && bill.amount;
  const status = String((bill && bill.status) || "open").trim().toLowerCase();
  const key =
    status === "paid"
      ? "bills.status.paid"
      : status === "carried"
        ? "bills.status.carried"
        : "bills.status.open";
  return (
    "#" + bill.id + " · " + billPeriodShort(bill) +
    " · " + formatMoney(due) + " " + ((bill && bill.currency) || "EUR") +
    " · " + t(key)
  );
}

// The "Bill" cell of a payment row: the bill the payment is connected to, or
// "—". An admin gets a button - a connected payment shows its bill, an
// unconnected one says "Connect to bill" - and the click opens the bill picker
// right in the cell, so the money can be tied to (or taken off) a bill without
// leaving the page. Everyone else just reads the label.
function paintPaymentBillCell(cell, brokerId, payment) {
  if (!cell) return;
  cell.innerHTML = "";
  const label = paymentBillLabel(payment);
  const canPick =
    role === "1" &&
    Boolean(payment) &&
    Number(payment.PaymentId) > 0 &&
    Number(brokerId) > 0;
  if (!canPick) {
    const span = document.createElement("span");
    if (label === "—") span.className = "muted";
    span.textContent = label;
    cell.appendChild(span);
    return;
  }
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "bill-link";
  btn.textContent = label === "—" ? t("payments.connectBill") : label;
  btn.title = t("payments.connectBillHint");
  btn.addEventListener("click", () =>
    openPaymentBillPicker(cell, brokerId, payment)
  );
  cell.appendChild(btn);
}

// Pick the bill a payment belongs to (or "No bill") and save it. The broker's
// bills are read live, so a paid or carried bill can be picked too, not only
// the open ones.
async function openPaymentBillPicker(cell, brokerId, payment) {
  const id = Number(brokerId) || 0;
  const paymentId = Number(payment && payment.PaymentId) || 0;
  if (!id || !paymentId) return;
  let bills = [];
  try {
    const data = await api("/brokers/" + id + "/bills");
    bills = (data && data.bills) || [];
  } catch (err) {
    setMsg(PaymentsMsg, err.message || t("payments.connectBillFailed"), true);
    return;
  }
  // The list may have been redrawn while the bills were loading.
  if (cell.isConnected === false) return;

  cell.innerHTML = "";
  const wrap = document.createElement("span");
  wrap.className = "bill-picker";

  const select = document.createElement("select");
  select.className = "bill-picker-select";
  select.setAttribute("aria-label", t("payments.col.bill"));
  const none = document.createElement("option");
  none.value = "";
  none.textContent = t("payments.connectBillNone");
  select.appendChild(none);
  for (const bill of bills) {
    const opt = document.createElement("option");
    opt.value = String(bill.id);
    opt.textContent = paymentBillOptionLabel(bill);
    select.appendChild(opt);
  }
  const current = Number(payment.BillId) || 0;
  select.value =
    current && bills.some((b) => Number(b.id) === current)
      ? String(current)
      : "";

  const save = document.createElement("button");
  save.type = "button";
  save.className = "bill-picker-btn";
  save.textContent = t("pricing.save");

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "bill-picker-btn";
  cancel.textContent = t("close");

  cancel.addEventListener("click", () => paintPaymentBillCell(cell, id, payment));
  save.addEventListener("click", async () => {
    const chosen = String(select.value || "").trim();
    save.disabled = true;
    cancel.disabled = true;
    try {
      await api("/brokers/" + id + "/payments/" + paymentId + "/bill", {
        method: "PUT",
        body: JSON.stringify({ billId: chosen ? Number(chosen) : null }),
      });
      // The money now counts for a different bill: re-read the broker's
      // payments (cache first), its bills and its state, then the banner.
      paymentsCache.delete(id);
      await loadBrokerBills(id);
      await refreshBrokerSummaries();
      const broker = brokers.find((x) => Number(x.id) === id) || null;
      if (broker) {
        renderBalanceStat(broker);
        renderBanner(broker);
      }
      await loadPayments();
      setMsg(
        PaymentsMsg,
        t(chosen ? "payments.connectBillSaved" : "payments.connectBillCleared"),
        false
      );
    } catch (err) {
      save.disabled = false;
      cancel.disabled = false;
      setMsg(PaymentsMsg, err.message || t("payments.connectBillFailed"), true);
    }
  });

  wrap.appendChild(select);
  wrap.appendChild(save);
  wrap.appendChild(cancel);
  cell.appendChild(wrap);
  select.focus();
}

function renderPayments(rows, brokerId) {
  PaymentsPanel.classList.remove("is-loading");
  PaymentRows.innerHTML = "";

  let total = 0;
  for (const m of rows) {
    const amount = Number(m.Amount) || 0;
    total += amount;
    const row = document.createElement("tr");
    row.innerHTML =
      "<td>" + escapeHtml(formatDotDate(m.CreatedAt)) + "</td>" +
      '<td class="num">' + formatMoney(amount) + "</td>" +
      '<td class="payment-bill"></td>';
    paintPaymentBillCell(row.lastElementChild, brokerId, m);
    PaymentRows.appendChild(row);
  }

  if (rows.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML =
      '<td colspan="3" class="policies-empty">' +
      escapeHtml(t("payments.empty")) +
      "</td>";
    PaymentRows.appendChild(row);
  }

  PaymentsCount.textContent = t("payments.count", { n: rows.length });
  PaymentsTotal.textContent = formatMoney(total);
}

async function loadPayments() {
  if (!selectedId) return;
  // Only the latest request may update the panel (selecting brokers quickly).
  const requestId = ++paymentsRequestId;
  const brokerId = selectedId;
  if (PaymentsMsg) setMsg(PaymentsMsg, "", false);
  PaymentsPanel.classList.add("is-loading");
  try {
    let rows = paymentsCache.get(brokerId);
    if (!rows) {
      rows = await ensureBrokerPayments(brokerId);
      if (requestId !== paymentsRequestId) return;
    }
    renderPayments(rows, brokerId);
  } catch (err) {
    if (requestId !== paymentsRequestId) return;
    PaymentsPanel.classList.remove("is-loading");
    PaymentRows.innerHTML = "";
    const row = document.createElement("tr");
    row.innerHTML =
      '<td colspan="3" class="policies-empty">' +
      escapeHtml(err.message || t("payments.loadFailed")) +
      "</td>";
    PaymentRows.appendChild(row);
    PaymentsCount.textContent = "";
    PaymentsTotal.textContent = "";
  }
}

async function loadPolicies() {
  if (!selectedId) return;
  // Only the latest request may update the panel: changing the dates (or the
  // broker) quickly must not let an older, slower response overwrite it.
  const requestId = ++policiesRequestId;
  PoliciesPanel.classList.add("is-loading");
  try {
    const data = await api(
      "/brokers/" + selectedId + "/policies" + policiesRangeParams()
    );
    if (requestId !== policiesRequestId) return;
    PoliciesPanel.classList.remove("is-loading");
    renderPolicies(data);
    PoliciesPanel.classList.remove("hidden");
    InactivePoliciesPanel.classList.add("hidden");
  } catch (err) {
    if (requestId !== policiesRequestId) return;
    PoliciesPanel.classList.remove("is-loading");
    policiesData = [];
    policiesPage = 1;
    renderPoliciesPager(1);
    renderPoliciesSince();
    PoliciesRows.innerHTML = "";
    const row = document.createElement("tr");
    row.innerHTML =
      '<td colspan="5" class="policies-empty">' +
      escapeHtml(err.message || t("policies.loadFailed")) +
      "</td>";
    PoliciesRows.appendChild(row);
    PoliciesTotalBalance.textContent = "";
    renderPoliciesBreakdown();
    PoliciesPanel.classList.remove("hidden");
    InactivePoliciesPanel.classList.add("hidden");
  }
}

PoliciesBtn.addEventListener("click", async () => {
  if (!selectedId) return;
  if (!PoliciesPanel.classList.contains("hidden")) {
    PoliciesPanel.classList.add("hidden");
    InactivePoliciesPanel.classList.add("hidden");
    return;
  }
  await loadPolicies();
});

InactivePoliciesBtn.addEventListener("click", async () => {
  if (!selectedId) return;
  if (!InactivePoliciesPanel.classList.contains("hidden")) {
    InactivePoliciesPanel.classList.add("hidden");
    return;
  }
  try {
    const data = await api("/brokers/" + selectedId + "/inactive-policies");
    renderInactivePolicies(data);
    InactivePoliciesPanel.classList.remove("hidden");
    PoliciesPanel.classList.add("hidden");
  } catch (err) {
    InactivePoliciesRows.innerHTML = "";
    const row = document.createElement("tr");
    row.innerHTML =
      '<td class="policies-empty">' +
      escapeHtml(err.message || t("inactive.loadFailed")) +
      "</td>";
    InactivePoliciesRows.appendChild(row);
    InactivePoliciesCount.textContent = "";
    InactivePoliciesPanel.classList.remove("hidden");
    PoliciesPanel.classList.add("hidden");
  }
});

function inactiveBlancNumber(p) {
  return p.BlancNumber ?? p.Blanc ?? p.blancNumber ?? p.Number ?? p.number ?? p.id ?? p;
}

function renderInactivePolicies(data) {
  const list = Array.isArray(data)
    ? data
    : (data && (data.policies || data.inactivePolicies || data.blancs || data.inactiveBlancs)) || [];
  InactivePoliciesRows.innerHTML = "";

  if (list.length === 0) {
    const row = document.createElement("tr");
    row.innerHTML =
      '<td class="policies-empty">' +
      escapeHtml(t("inactive.empty")) +
      "</td>";
    InactivePoliciesRows.appendChild(row);
  } else {
    for (const p of list) {
      const row = document.createElement("tr");
      row.innerHTML = "<td>" + escapeHtml(inactiveBlancNumber(p)) + "</td>";
      InactivePoliciesRows.appendChild(row);
    }
  }
  InactivePoliciesCount.textContent = t("list.inactive", { n: list.length });
}

async function load() {
  try {
    const data = await api("/brokers/biweekly");
    brokers = data.brokers || [];
    schedule = data.schedule || null;
    // The sub-brokers report is scoped to the current payment period, which
    // is only known once the schedule above has loaded.
    if (isBroker) await loadUnderlings();
    renderBrokerList();
    loadReport();
    loadCashInflow();
    if (brokers.length > 0) await selectBroker(brokers[0].id);
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      clearSession();
      window.location.replace("index.html");
      return;
    }
    BrokerList.innerHTML = "";
    const li = document.createElement("li");
    li.className = "broker-item muted";
    li.textContent = err.message || t("list.loadFailed");
    BrokerList.appendChild(li);
  }
}

// Re-read the broker summaries after a change that can move a broker's state
// (connecting a payment to a bill also re-evaluates the automatic cut-off on
// the server - Requests/BrokerCutOff.js): the known brokers are updated in
// place, so the side list and the banner never show a stale cut-off.
async function refreshBrokerSummaries() {
  try {
    const data = await api("/brokers/biweekly");
    const list = (data && data.brokers) || [];
    for (const fresh of list) {
      const known = brokers.find((x) => Number(x.id) === Number(fresh.id));
      if (known) Object.assign(known, fresh);
    }
    renderBrokerList();
  } catch (err) {
    // A failed summary read keeps what the page already had.
  }
}

// Re-render dynamic content when the language changes.
onLangChange(() => {
  applyBrokerMode();
  renderBrokerList();
  loadCashInflow();
  if (selectedId !== null) {
    const b = brokers.find((x) => x.id === selectedId);
    if (b) selectBroker(b.id);
  }
});

load();

// --- Account settings & admin registrations --------------------------------

const SettingsOverlay = document.getElementById("SettingsOverlay");
const SettingsBtn = document.getElementById("SettingsBtn");
const SettingsCloseBtn = document.getElementById("SettingsCloseBtn");
const PasswordForm = document.getElementById("PasswordForm");
const CurrentPassInput = document.getElementById("CurrentPassInput");
const CurrentPassVis = document.getElementById("CurrentPassVis");
const NewPassInput = document.getElementById("NewPassInput");
const NewPassVis = document.getElementById("NewPassVis");
const ConfirmPassInput = document.getElementById("ConfirmPassInput");
const ConfirmPassVis = document.getElementById("ConfirmPassVis");
const PasswordMsg = document.getElementById("PasswordMsg");
const EmailSection = document.getElementById("EmailSection");
const EmailList = document.getElementById("EmailList");
const EmailInput = document.getElementById("EmailInput");
const EmailAddBtn = document.getElementById("EmailAddBtn");
const EmailSaveBtn = document.getElementById("EmailSaveBtn");
const EmailMsg = document.getElementById("EmailMsg");
const RegistrationsOverlay = document.getElementById("RegistrationsOverlay");
const RegistrationsBtn = document.getElementById("RegistrationsBtn");
const RegistrationsCloseBtn = document.getElementById("RegistrationsCloseBtn");
const PendingList = document.getElementById("PendingList");
const PendingMsg = document.getElementById("PendingMsg");

let settingsEmails = [];

// Password visibility. Each eye button is part of the settings form markup; its
// SVG comes from common.js (one icon for every password field) and
// setupPasswordToggle keeps aria-pressed, the icon and the label in agreement
// with the field.
if (CurrentPassVis) CurrentPassVis.innerHTML = PASSWORD_EYE_ICON_SVG;
if (NewPassVis) NewPassVis.innerHTML = PASSWORD_EYE_ICON_SVG;
if (ConfirmPassVis) ConfirmPassVis.innerHTML = PASSWORD_EYE_ICON_SVG;
const passwordToggles = [
  setupPasswordToggle(CurrentPassVis, CurrentPassInput),
  setupPasswordToggle(NewPassVis, NewPassInput),
  setupPasswordToggle(ConfirmPassVis, ConfirmPassInput),
].filter(Boolean);
// The eye labels follow each field's state and are not marked up with i18n, so
// a language switch re-translates them here.
onLangChange(() => {
  for (const toggle of passwordToggles) toggle.sync();
});

function setMsg(el, text, isError) {
  el.textContent = text || "";
  el.className = "msg " + (isError ? "error" : "success");
  if (!text) el.className = "msg";
}

function openOverlay(el) {
  el.classList.remove("hidden");
}
function closeOverlay(el) {
  el.classList.add("hidden");
}

// --- Settings ---------------------------------------------------------------

async function openSettings() {
  setMsg(PasswordMsg, "", false);
  setMsg(EmailMsg, "", false);
  PasswordForm.reset();
  settingsEmails = [];
  renderEmailList();
  openOverlay(SettingsOverlay);
  try {
    const account = await api("/account");
    settingsEmails = account.emails || [];
    // Sub-brokers are not shown the email settings at all.
    EmailSection.classList.toggle(
      "hidden",
      !account.canManageEmails || Boolean(account.isSubBroker)
    );
    renderEmailList();
  } catch (err) {
    settingsEmails = [];
    EmailSection.classList.add("hidden");
    setMsg(EmailMsg, err.message || t("settings.loadFailed"), true);
  }
}

function renderEmailList() {
  EmailList.innerHTML = "";
  if (settingsEmails.length === 0) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = t("settings.emails.empty");
    EmailList.appendChild(li);
    return;
  }
  for (const email of settingsEmails) {
    const li = document.createElement("li");
    li.className = "email-item";
    const span = document.createElement("span");
    span.textContent = email;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-ghost btn-small";
    btn.textContent = t("settings.emails.remove");
    btn.addEventListener("click", () => {
      settingsEmails = settingsEmails.filter((e) => e !== email);
      renderEmailList();
    });
    li.appendChild(span);
    li.appendChild(btn);
    EmailList.appendChild(li);
  }
}

function addEmail() {
  const email = EmailInput.value.trim();
  if (!email) return;
  EmailInput.value = "";
  if (settingsEmails.includes(email)) return;
  settingsEmails.push(email);
  renderEmailList();
}

SettingsBtn.addEventListener("click", openSettings);
SettingsCloseBtn.addEventListener("click", () => closeOverlay(SettingsOverlay));

EmailAddBtn.addEventListener("click", addEmail);
EmailInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    addEmail();
  }
});

EmailSaveBtn.addEventListener("click", async () => {
  try {
    const data = await api("/account/emails", {
      method: "PUT",
      body: JSON.stringify({ emails: settingsEmails }),
    });
    settingsEmails = data.emails || [];
    renderEmailList();
    setMsg(EmailMsg, t("settings.emails.saved"), false);
  } catch (err) {
    setMsg(EmailMsg, err.message || t("settings.emails.saveFailed"), true);
  }
});

PasswordForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const current = CurrentPassInput.value;
  const next = NewPassInput.value;
  const confirm = ConfirmPassInput.value;

  if (!current || !next) {
    setMsg(PasswordMsg, t("settings.password.required"), true);
    return;
  }
  if (next.length < 6) {
    setMsg(PasswordMsg, t("register.passwordTooShort"), true);
    return;
  }
  if (next !== confirm) {
    setMsg(PasswordMsg, t("register.passwordMismatch"), true);
    return;
  }

  try {
    await api("/account/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword: current, newPassword: next }),
    });
    PasswordForm.reset();
    setMsg(PasswordMsg, t("settings.password.success"), false);
  } catch (err) {
    setMsg(PasswordMsg, err.message || t("settings.password.failed"), true);
  }
});

// --- Admin pending registrations --------------------------------------------

if (role === "1" && RegistrationsBtn) {
  RegistrationsBtn.classList.remove("hidden");
}

async function openRegistrations() {
  setMsg(PendingMsg, "", false);
  openOverlay(RegistrationsOverlay);
  await loadPending();
}

async function loadPending() {
  PendingList.innerHTML = "";
  setMsg(PendingMsg, "", false);
  try {
    const data = await api("/admin/users");
    const pending = (data.users || []).filter(
      (u) => String(u.Status) === "pending"
    );
    renderPending(pending);
  } catch (err) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = err.message || t("admin.pending.loadFailed");
    PendingList.appendChild(li);
  }
}

function brokerOptions() {
  let html =
    '<option value="">' + escapeHtml(t("admin.pending.selectBroker")) + "</option>";
  for (const b of brokers) {
    html += `<option value="${b.id}">${escapeHtml(b.Name)}</option>`;
  }
  return html;
}

function renderPending(pending) {
  if (pending.length === 0) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = t("admin.pending.empty");
    PendingList.appendChild(li);
    return;
  }

  for (const u of pending) {
    const li = document.createElement("li");
    li.className = "pending-item";

    const info = document.createElement("div");
    info.className = "pending-info";
    const name = document.createElement("div");
    name.className = "pending-name";
    name.textContent = u.Username;
    const meta = document.createElement("div");
    meta.className = "pending-meta";
    meta.textContent = [
      u.Email || "",
      u.CreatedAt ? formatDate(String(u.CreatedAt).slice(0, 10)) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    info.appendChild(name);
    info.appendChild(meta);

    const controls = document.createElement("div");
    controls.className = "pending-controls";
    const select = document.createElement("select");
    select.className = "pending-select";
    select.innerHTML = brokerOptions();
    const approve = document.createElement("button");
    approve.type = "button";
    approve.className = "btn-primary btn-small";
    approve.textContent = t("admin.pending.approve");
    const reject = document.createElement("button");
    reject.type = "button";
    reject.className = "btn-ghost btn-small";
    reject.textContent = t("admin.pending.reject");

    approve.addEventListener("click", async () => {
      const brokerId = select.value;
      if (!brokerId) {
        setMsg(PendingMsg, t("admin.pending.selectBroker"), true);
        return;
      }
      try {
        await api("/admin/users/" + encodeURIComponent(u.Username) + "/approve", {
          method: "POST",
          body: JSON.stringify({ brokerId: Number(brokerId) }),
        });
        setMsg(PendingMsg, t("admin.pending.approved", { name: u.Username }), false);
        await loadPending();
      } catch (err) {
        setMsg(PendingMsg, err.message || t("admin.pending.approveFailed"), true);
      }
    });

    reject.addEventListener("click", async () => {
      try {
        await api("/admin/users/" + encodeURIComponent(u.Username) + "/delete", {
          method: "POST",
        });
        setMsg(PendingMsg, t("admin.pending.rejected", { name: u.Username }), false);
        await loadPending();
      } catch (err) {
        setMsg(PendingMsg, err.message || t("admin.pending.rejectFailed"), true);
      }
    });

    controls.appendChild(select);
    controls.appendChild(approve);
    controls.appendChild(reject);
    li.appendChild(info);
    li.appendChild(controls);
    PendingList.appendChild(li);
  }
}

RegistrationsBtn.addEventListener("click", openRegistrations);
RegistrationsCloseBtn.addEventListener("click", () =>
  closeOverlay(RegistrationsOverlay)
);

// --- Admin branches ----------------------------------------------------------

const BranchesOverlay = document.getElementById("BranchesOverlay");
const BranchesBtn = document.getElementById("BranchesBtn");
const BranchesCloseBtn = document.getElementById("BranchesCloseBtn");
const BranchList = document.getElementById("BranchList");
const NewBranchInput = document.getElementById("NewBranchInput");
const CreateBranchBtn = document.getElementById("CreateBranchBtn");
const BranchMsg = document.getElementById("BranchMsg");

if (role === "1" && BranchesBtn) {
  BranchesBtn.classList.remove("hidden");
}

async function openBranches() {
  setMsg(BranchMsg, "", false);
  openOverlay(BranchesOverlay);
  await loadBranches();
}

async function loadBranches() {
  BranchList.innerHTML = "";
  setMsg(BranchMsg, "", false);
  try {
    const data = await api("/admin/branches");
    renderBranches(data.branches || []);
  } catch (err) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = err.message || t("admin.branches.loadFailed");
    BranchList.appendChild(li);
  }
}

function renderBranches(branches) {
  if (branches.length === 0) {
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = t("admin.branches.empty");
    BranchList.appendChild(li);
    return;
  }

  for (const b of branches) {
    const li = document.createElement("li");
    li.className = "branch-item";

    const name = document.createElement("span");
    name.className = "branch-name";
    name.textContent = b.Name;

    const label = document.createElement("label");
    label.className = "switch";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = Boolean(b.Enabled);

    const track = document.createElement("span");
    track.className = "switch-track";
    const knob = document.createElement("span");
    knob.className = "switch-knob";
    track.appendChild(knob);

    const statusText = document.createElement("span");
    statusText.className = "switch-label";
    statusText.textContent = checkbox.checked
      ? t("admin.branches.on")
      : t("admin.branches.off");

    checkbox.addEventListener("change", async () => {
      const enabled = checkbox.checked;
      statusText.textContent = enabled
        ? t("admin.branches.on")
        : t("admin.branches.off");
      try {
        await api("/admin/branches/" + encodeURIComponent(b.id), {
          method: "PATCH",
          body: JSON.stringify({ enabled }),
        });
        setMsg(
          BranchMsg,
          enabled
            ? t("admin.branches.enabled", { name: b.Name })
            : t("admin.branches.disabled", { name: b.Name }),
          false
        );
      } catch (err) {
        checkbox.checked = !enabled;
        statusText.textContent = checkbox.checked
          ? t("admin.branches.on")
          : t("admin.branches.off");
        setMsg(BranchMsg, err.message || t("admin.branches.toggleFailed"), true);
      }
    });

    label.appendChild(checkbox);
    label.appendChild(track);
    label.appendChild(statusText);

    li.appendChild(name);
    li.appendChild(label);
    BranchList.appendChild(li);
  }
}

async function createBranch() {
  const name = NewBranchInput.value.trim();
  if (!name) {
    setMsg(BranchMsg, t("admin.branches.nameRequired"), true);
    return;
  }
  try {
    await api("/admin/branches", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    NewBranchInput.value = "";
    setMsg(BranchMsg, t("admin.branches.created", { name }), false);
    await loadBranches();
  } catch (err) {
    setMsg(BranchMsg, err.message || t("admin.branches.createFailed"), true);
  }
}

BranchesBtn.addEventListener("click", openBranches);
BranchesCloseBtn.addEventListener("click", () => closeOverlay(BranchesOverlay));
CreateBranchBtn.addEventListener("click", createBranch);
NewBranchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    createBranch();
  }
});

// Keep the dynamic branch list labels in sync when the language changes.
onLangChange(() => {
  if (BranchesOverlay && !BranchesOverlay.classList.contains("hidden")) {
    loadBranches();
  }
});

// --- Main broker: sub-brokers (underlings) + per-broker pricing -------------

const SubBrokersPanel = document.getElementById("SubBrokersPanel");
const UnderlingsList = document.getElementById("UnderlingsList");
const UnderlingFrom = document.getElementById("UnderlingFrom");
const UnderlingTo = document.getElementById("UnderlingTo");
const UnderlingClearBtn = document.getElementById("UnderlingClearBtn");
const UnderlingPrevCycle = document.getElementById("UnderlingPrevCycle");
const UnderlingNextCycle = document.getElementById("UnderlingNextCycle");
const UnderlingsTotals = document.getElementById("UnderlingsTotals");
const TotalsShowOnly = document.getElementById("TotalsShowOnly");
const TotalsMainPrice = document.getElementById("TotalsMainPrice");
const TotalsProfit = document.getElementById("TotalsProfit");
const TotalsTotalOwed = document.getElementById("TotalsTotalOwed");
const TotalsTotalOwedLabel = document.getElementById("TotalsTotalOwedLabel");
const PricingOverlay = document.getElementById("PricingOverlay");
const PricingTitle = document.getElementById("PricingTitle");
const PricingMeta = document.getElementById("PricingMeta");
const PricingTable = document.getElementById("PricingTable");
const PricingSaveBtn = document.getElementById("PricingSaveBtn");
const PricingMsg = document.getElementById("PricingMsg");
const PricingCloseBtn = document.getElementById("PricingCloseBtn");

const myBrokerId = getBrokerId() ? Number(getBrokerId()) : null;
let pricingTarget = null; // { id, name }
let pricingData = null;   // { vehicleType: { duration: price } }

// The date inputs default to the payment period that is running now. Once the
// user picks dates this is set, so later reloads (language change, pricing
// save) keep their range instead of snapping back to the period.
let underlingsRangeTouched = false;
// Only the latest sub-broker load may update the panel: changing the dates
// quickly must not let a slower, older response overwrite it.
let underlingsRequestId = 0;

// The current payment period (1..14 or 15..month end). Until the server's
// schedule has loaded, it is worked out from today's date.
function defaultUnderlingRange() {
  if (schedule && schedule.periodStart && schedule.periodEnd) {
    return { from: schedule.periodStart, to: schedule.periodEnd };
  }
  const p = currentPeriod();
  return { from: p.start, to: p.end };
}

// Length of the period the page is showing, as reported by the server. Kept for
// callers that still ask for a number; a period is 14 to 17 days long now.
function underlingCycleDays() {
  const days = Number(schedule && schedule.periodLengthDays);
  return Number.isFinite(days) && days > 0 ? days : 14;
}

// The next-cycle arrow stops at the cycle that ends the current period, since
// there are no newer insurances to report yet.
function updateUnderlingCycleButtons() {
  if (!UnderlingNextCycle) return;
  const latestEnd = toDate(defaultUnderlingRange().to);
  const selectedEnd = toDate(UnderlingTo ? UnderlingTo.value : "");
  UnderlingNextCycle.disabled = Boolean(
    latestEnd && selectedEnd && selectedEnd.getTime() >= latestEnd.getTime()
  );
}

// Write the cycle default into the From/To inputs. A range the user picked is
// left alone unless `force` is set (the Clear button).
function applyUnderlingDefaultRange(force) {
  if (!UnderlingFrom || !UnderlingTo) return false;
  if (!force && underlingsRangeTouched) return false;
  const range = defaultUnderlingRange();
  const changed =
    UnderlingFrom.value !== range.from || UnderlingTo.value !== range.to;
  UnderlingFrom.value = range.from;
  UnderlingTo.value = range.to;
  updateUnderlingCycleButtons();
  return changed;
}

// Keep the cycle-arrow tooltips in the active language.
function localizeUnderlingCycleArrows() {
  const prev = t("underlings.prevCycle");
  const next = t("underlings.nextCycle");
  if (UnderlingPrevCycle) {
    UnderlingPrevCycle.title = prev;
    UnderlingPrevCycle.setAttribute("aria-label", prev);
  }
  if (UnderlingNextCycle) {
    UnderlingNextCycle.title = next;
    UnderlingNextCycle.setAttribute("aria-label", next);
  }
}

// Move the whole From/To range exactly one payment period back (-1) or forward
// (+1). Periods are calendar halves of a month, so their lengths differ (14 to
// 17 days): the next period is not "the same dates plus two weeks".
function shiftUnderlingsCycle(direction) {
  if (!UnderlingFrom || !UnderlingTo) return;
  const fallback = defaultUnderlingRange();
  const from = UnderlingFrom.value || fallback.from;
  if (!toDate(from)) return;
  const start =
    direction > 0 ? nextPeriodStartOf(from) : previousPeriodStartOf(from);
  const p = periodFor(start);
  if (!p) return;
  UnderlingFrom.value = p.start;
  UnderlingTo.value = p.end;
  underlingsRangeTouched = true;
  updateUnderlingCycleButtons();
  loadUnderlings();
}

function underlingDateParams() {
  const from = UnderlingFrom ? UnderlingFrom.value.trim() : "";
  const to = UnderlingTo ? UnderlingTo.value.trim() : "";
  const qs = [];
  if (from) qs.push("from=" + encodeURIComponent(from));
  if (to) qs.push("to=" + encodeURIComponent(to));
  return qs.length ? "?" + qs.join("&") : "";
}

// The balance the panel shows for a broker: the balance at the END of the
// picked day, which the server works out exactly like the broker history's
// "Balance at the end of the day". An older server does not send `balanceAt`,
// so the stored current balance is shown instead of nothing.
function underlingBalanceOf(entry) {
  if (!entry) return null;
  const raw =
    entry.balanceAt !== undefined && entry.balanceAt !== null
      ? entry.balanceAt
      : entry.CashBalance;
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

// A negative balance is money still owed ("Total owed"), a positive one is
// leftover credit carried into the next cycle ("Leftover balance").
function underlingBalanceLabel(balance) {
  return balance !== null && balance >= 0
    ? t("underlings.leftoverBalance")
    : t("underlings.totalOwed");
}

function underlingBalanceClass(balance) {
  return balance !== null && balance >= 0 ? "leftover" : "owed";
}

async function loadUnderlings() {
  if (!isBroker || !myBrokerId || !SubBrokersPanel) return;
  // Ensure the report is always scoped to a range (the current cycle by
  // default) instead of falling back to the broker's whole history.
  applyUnderlingDefaultRange(false);
  const requestId = ++underlingsRequestId;
  const dateParams = underlingDateParams();
  try {
    const data = await api(
      "/brokers/" + myBrokerId + "/underlings" + dateParams
    );
    if (requestId !== underlingsRequestId) return;
    const list = data.underlings || [];
    if (list.length === 0) {
      SubBrokersPanel.classList.add("hidden");
      return;
    }
    SubBrokersPanel.classList.remove("hidden");
    renderUnderlings(list, data);
  } catch (err) {
    if (requestId !== underlingsRequestId) return;
    if (err.status === 403) {
      SubBrokersPanel.classList.add("hidden");
      return;
    }
    if (UnderlingsTotals) {
      UnderlingsTotals.classList.add("hidden");
    }
    UnderlingsList.innerHTML = "";
    const li = document.createElement("li");
    li.className = "muted";
    li.textContent = err.message || t("underlings.loadFailed");
    UnderlingsList.appendChild(li);
    SubBrokersPanel.classList.remove("hidden");
  }
}

function underlingExcelName(name) {
  return String(name || "sub-broker")
    .replace(/[\\/:*?"<>|]+/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

async function exportUnderlingExcel(u, btn) {
  const original = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "…";
  }
  try {
    const data = await api(
      "/brokers/" + u.id + "/policies" + underlingDateParams()
    );
    const policies = data.policies || [];
    const hidePricing =
      data.hidePricing !== undefined
        ? Boolean(data.hidePricing)
        : isPricingHidden(u);
    downloadSpreadsheet(
      policiesExportSheet(policies, hidePricing),
      "policies-" + (underlingExcelName(u.Name) || u.id) + ".xlsx"
    );
  } catch (err) {
    alert(err.message || t("policies.loadFailed"));
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = original;
    }
  }
}

function buildBalanceChip(label, value, cls) {
  const chip = document.createElement("span");
  chip.className = "balance-chip " + cls;
  const lab = document.createElement("span");
  lab.className = "balance-label";
  lab.textContent = label;
  const val = document.createElement("span");
  val.className = "balance-value";
  val.textContent = value;
  chip.appendChild(lab);
  chip.appendChild(val);
  return chip;
}

function renderUnderlings(list, data) {
  UnderlingsList.innerHTML = "";
  let anyVisible = false;
  // Sum of every visible sub-broker's balance at the end of the picked day.
  // The main broker's own balance at the same day is added in the totals row.
  let subBrokersBalance = 0;
  for (const u of list) {
    const li = document.createElement("li");
    li.className = "underling-item";

    const name = document.createElement("button");
    name.type = "button";
    name.className = "underling-name";
    name.textContent = u.Name;
    name.title = t("pricing.title");
    name.addEventListener("click", () => openPricing(u.id, u.Name));

    const hidden = isPricingHidden(u);
    if (!hidden) anyVisible = true;

    const meta = document.createElement("span");
    meta.className = "underling-meta";
    meta.textContent = t("underlings.policiesCount", { n: u.policyCount });

    const exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.className = "btn-ghost btn-small underling-export";
    exportBtn.textContent = t("policies.export");
    exportBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      exportUnderlingExcel(u, exportBtn);
    });

    const actions = document.createElement("div");
    actions.className = "underling-actions";
    actions.appendChild(meta);

    if (!hidden) {
      const showOnly = Number(u.showOnlyTotal ?? u.totalPrice ?? u.totalBalance ?? 0);
      const mainPrice = Number(u.mainPriceTotal ?? 0);
      const profit =
        u.profit !== undefined && u.profit !== null
          ? Number(u.profit)
          : showOnly - mainPrice;
      actions.appendChild(
        buildBalanceChip(t("underlings.showOnly"), formatMoney(showOnly), "show")
      );
      actions.appendChild(
        buildBalanceChip(t("underlings.mainPrice"), formatMoney(mainPrice), "main")
      );
      actions.appendChild(
        buildBalanceChip(
          t("underlings.profit"),
          formatSignedMoney(profit),
          "profit" + (profit < 0 ? " negative" : "")
        )
      );
      // Balance at the end of the picked day - the same figure the broker
      // history shows as "Balance at the end of the day": negative = money
      // still owed ("Total owed"), positive = leftover credit.
      const balance = underlingBalanceOf(u);
      if (balance !== null) subBrokersBalance += balance;
      const balanceChip = buildBalanceChip(
        underlingBalanceLabel(balance),
        balance === null ? "—" : formatMoney(Math.abs(balance)),
        underlingBalanceClass(balance)
      );
      balanceChip.title = t("underlings.totalOwed.hint");
      actions.appendChild(balanceChip);
    }

    actions.appendChild(exportBtn);

    li.appendChild(name);
    li.appendChild(actions);
    UnderlingsList.appendChild(li);
  }

  renderUnderlingsTotals(data, anyVisible, subBrokersBalance);
}

function renderUnderlingsTotals(data, anyVisible, subBrokersBalance) {
  if (!UnderlingsTotals) return;
  const totals = data && data.totals;
  if (!anyVisible || !totals) {
    UnderlingsTotals.classList.add("hidden");
    return;
  }
  UnderlingsTotals.classList.remove("hidden");
  const showOnly = Number(totals.showOnly ?? 0);
  const mainPrice = Number(totals.mainPrice ?? 0);
  const profit =
    totals.profit !== undefined && totals.profit !== null
      ? Number(totals.profit)
      : showOnly - mainPrice;
  TotalsShowOnly.textContent = formatMoney(showOnly);
  TotalsMainPrice.textContent = formatMoney(mainPrice);
  TotalsProfit.textContent = formatSignedMoney(profit);
  const profitChip = TotalsProfit.closest(".balance-chip");
  if (profitChip) profitChip.classList.toggle("negative", profit < 0);

  // Combined balance at the end of the picked day: the main broker's own
  // balance at that day plus every sub-broker's. Negative = money still owed
  // ("Total owed"), positive = leftover credit ("Leftover balance").
  const ownBroker = brokers.find((b) => Number(b.id) === Number(myBrokerId));
  const serverOwn = data && data.broker ? data.broker.balanceAt : null;
  const ownBalance =
    serverOwn !== undefined && serverOwn !== null
      ? Number(serverOwn) || 0
      : underlingBalanceOf(ownBroker);
  const totalBalance =
    ownBalance === null ? null : ownBalance + Number(subBrokersBalance || 0);
  if (TotalsTotalOwed) {
    TotalsTotalOwed.textContent =
      totalBalance === null ? "—" : formatMoney(Math.abs(totalBalance));
  }
  if (TotalsTotalOwedLabel) {
    TotalsTotalOwedLabel.textContent = underlingBalanceLabel(totalBalance);
  }
  const totalChip = TotalsTotalOwed
    ? TotalsTotalOwed.closest(".balance-chip")
    : null;
  if (totalChip) {
    const cls = underlingBalanceClass(totalBalance);
    totalChip.classList.toggle("owed", cls === "owed");
    totalChip.classList.toggle("leftover", cls === "leftover");
    totalChip.title = t("underlings.totalOwed.hint");
  }
}

UnderlingFrom.addEventListener("change", () => {
  underlingsRangeTouched = true;
  updateUnderlingCycleButtons();
  loadUnderlings();
});
UnderlingTo.addEventListener("change", () => {
  underlingsRangeTouched = true;
  updateUnderlingCycleButtons();
  loadUnderlings();
});
// Clearing the filters goes back to the cycle default (not "all time").
UnderlingClearBtn.addEventListener("click", () => {
  underlingsRangeTouched = false;
  applyUnderlingDefaultRange(true);
  loadUnderlings();
});
UnderlingPrevCycle.addEventListener("click", () => shiftUnderlingsCycle(-1));
UnderlingNextCycle.addEventListener("click", () => shiftUnderlingsCycle(1));
localizeUnderlingCycleArrows();

// Open a date input's calendar from anywhere inside the field (not only the
// small calendar glyph on the right). showPicker() is preferred; when it is
// unavailable the field is focused so the user can type a date.
function openDatePicker(input) {
  if (!input) return;
  try {
    if (typeof input.showPicker === "function") input.showPicker();
    else input.focus();
  } catch {
    input.focus();
  }
}

// Wire every native date input (report, policies range + sub-broker filters).
document.querySelectorAll('input[type="date"]').forEach((input) => {
  input.addEventListener("click", () => openDatePicker(input));
});

// --- Per-broker pricing modal ---------------------------------------------

function buildPricingGrid(pricing) {
  const types = Object.keys(pricing || {}).sort();
  const durations = new Set();
  for (const t of types) {
    for (const d of Object.keys(pricing[t] || {})) durations.add(Number(d));
  }
  return { types, durations: Array.from(durations).sort((a, b) => a - b) };
}

function renderPricingGrid() {
  const pricing = pricingData || {};
  const { types, durations } = buildPricingGrid(pricing);

  PricingTable.innerHTML = "";

  const thead = document.createElement("thead");
  const hr = document.createElement("tr");
  const thType = document.createElement("th");
  thType.textContent = t("pricing.vehicleType");
  hr.appendChild(thType);
  for (const d of durations) {
    const th = document.createElement("th");
    th.className = "num";
    th.textContent = d;
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  PricingTable.appendChild(thead);

  const tbody = document.createElement("tbody");
  for (const typeName of types) {
    const tr = document.createElement("tr");
    const tdType = document.createElement("td");
    tdType.textContent = typeName;
    tr.appendChild(tdType);
    for (const d of durations) {
      const td = document.createElement("td");
      td.className = "num";
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.step = "0.01";
      input.className = "pricing-input";
      input.dataset.type = typeName;
      input.dataset.duration = String(d);
      const val = pricing[typeName] && pricing[typeName][String(d)];
      if (val !== undefined && val !== null && val !== "")
        input.value = String(roundMoney(val));
      td.appendChild(input);
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  PricingTable.appendChild(tbody);
}

async function openPricing(brokerId, brokerName) {
  pricingTarget = { id: brokerId, name: brokerName };
  PricingTitle.textContent = t("pricing.title") + ": " + brokerName;
  PricingMeta.textContent = "";
  PricingMsg.textContent = "";
  PricingMsg.className = "msg";
  openOverlay(PricingOverlay);
  try {
    const data = await api("/brokers/" + brokerId + "/pricing");
    pricingData = data.pricing || {};
    if (data.inherited && data.sourceBrokerName) {
      PricingMeta.textContent = t("pricing.inherited", {
        name: data.sourceBrokerName,
      });
    }
    renderPricingGrid();
  } catch (err) {
    PricingTable.innerHTML = "";
    PricingMeta.textContent = "";
    setMsg(PricingMsg, err.message || t("pricing.loadFailed"), true);
  }
}

function collectPricing() {
  const pricing = {};
  PricingTable.querySelectorAll("input.pricing-input").forEach((input) => {
    const typeName = input.dataset.type;
    const duration = input.dataset.duration;
    const raw = input.value.trim();
    if (raw === "") return;
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0) return;
    if (!pricing[typeName]) pricing[typeName] = {};
    pricing[typeName][duration] = num;
  });
  return pricing;
}

PricingSaveBtn.addEventListener("click", async () => {
  if (!pricingTarget) return;
  try {
    const data = await api("/brokers/" + pricingTarget.id + "/pricing", {
      method: "PUT",
      body: JSON.stringify({ pricing: collectPricing() }),
    });
    pricingData = data.pricing || {};
    PricingMeta.textContent = "";
    setMsg(PricingMsg, t("pricing.saved"), false);
    renderPricingGrid();
    await load();
  } catch (err) {
    setMsg(PricingMsg, err.message || t("pricing.saveFailed"), true);
  }
});

PricingCloseBtn.addEventListener("click", () => closeOverlay(PricingOverlay));

onLangChange(() => {
  localizeUnderlingCycleArrows();
  if (isBroker) loadUnderlings();
});
