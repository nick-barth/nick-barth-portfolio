import rawLeads from "./data/leads.json";
import rawSpend from "./data/spend.json";

export type RawLead = {
  lead_id: string;
  email_hash: string;
  signup_date: string;
  source: string;
  utm_campaign: string | null;
  landing_page: string;
  self_reported_assets: string | null;
  intro_booked_date: string | null;
  intro_date: string | null;
  intro_held: "Y" | "N" | null;
  status: "funded" | "open" | "lost" | "no_intro";
  funded_date: string | null;
  funded_aum: number | null;
};

export type Tier = "$1M+" | "$250K-$1M" | "Under $250K" | "Unknown";
export const TIERS: Tier[] = ["$1M+", "$250K-$1M", "Under $250K", "Unknown"];
export const SOURCES = ["organic", "direct", "referral", "partner_perks", "paid_search_google", "paid_social_meta"] as const;
export const COHORTS = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
export const AS_OF = "2026-10-31";

export const LEADS = rawLeads as RawLead[];
export const SPEND = rawSpend as { month: string; line_item: string; amount_usd: number }[];

export type Assumptions = {
  dedupe: boolean;
  reattr: boolean;
  fee: number;
  retention: number;
  ltvYears: number;
  pFundOverride: number | null;
  tierRates: boolean;
  retainerInCac: boolean;
  benchBook: number;
  benchShow: number;
  benchFund: number;
  capacity: number;
  qSignupsOverride: number | null;
  mde: number;
  alpha: number;
  power: number;
};

export const DEFAULTS: Assumptions = {
  dedupe: true,
  reattr: true,
  fee: 0.0085,
  retention: 0.95,
  ltvYears: 5,
  pFundOverride: null,
  tierRates: true,
  retainerInCac: false,
  benchBook: 0.5,
  benchShow: 0.85,
  benchFund: 0.5,
  capacity: 25,
  qSignupsOverride: null,
  mde: 0.12,
  alpha: 0.05,
  power: 0.8,
};

export type Lead = RawLead & {
  isRepeat: boolean;
  src: string;
  cohort: string;
  tier: Tier;
  booked: boolean;
  held: boolean;
  noShow: boolean;
  funded: boolean;
  openHeld: boolean;
  openPending: boolean;
  proj: number;
  aum: number;
  projAum: number;
};

const tierOf = (a: string | null): Tier =>
  a === "$1M-$3M" || a === "$3M+" ? "$1M+" : a === "$250K-$1M" ? "$250K-$1M" : a === "Under $250K" ? "Under $250K" : "Unknown";

// 95% Wilson score interval for a proportion
function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const den = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const div = (a: number, b: number) => (b ? a / b : 0);

export function compute(a: Assumptions) {
  // --- Cleaning -----------------------------------------------------------
  const firstSeen = new Map<string, string>();
  for (const l of [...LEADS].sort((x, y) => x.signup_date.localeCompare(y.signup_date))) {
    if (!firstSeen.has(l.email_hash)) firstSeen.set(l.email_hash, l.lead_id);
  }
  const base = LEADS.map((l) => {
    const isRepeat = firstSeen.get(l.email_hash) !== l.lead_id;
    const src = a.reattr && l.source === "direct" && l.landing_page.startsWith("/lp/") ? "paid_search_google" : l.source;
    return {
      ...l,
      isRepeat,
      src,
      cohort: l.signup_date.slice(0, 7),
      tier: tierOf(l.self_reported_assets),
      booked: !!l.intro_booked_date,
      held: l.intro_held === "Y",
      noShow: l.intro_held === "N",
      funded: l.status === "funded",
      openHeld: l.status === "open" && l.intro_held === "Y",
      openPending: l.status === "open" && !!l.intro_booked_date && !l.intro_held,
    };
  });
  const included = base.filter((l) => !(a.dedupe && l.isRepeat));

  // --- Projection assumptions ---------------------------------------------
  // Cutoff = the earliest intro still open. Every intro held before it has resolved
  // (funded or lost), so this is the largest base with no pending outcomes.
  const openIntroDates = included.filter((l) => l.openHeld).map((l) => l.intro_date!).sort();
  const matureCut = openIntroDates[0] ?? AS_OF;
  const mature = included.filter((l) => l.held && l.intro_date! < matureCut);
  const matureFunded = mature.filter((l) => l.funded).length;
  const pFundDerived = div(matureFunded, mature.length);
  const pFundCI = wilson(matureFunded, mature.length);
  const pFund = a.pFundOverride ?? pFundDerived;
  // Held→funded by asset tier, from the same resolved base. Unknown tier uses the
  // overall rate. A typed override replaces all of them with one flat rate.
  const tierRate = Object.fromEntries(
    TIERS.map((t) => {
      const x = mature.filter((l) => l.tier === t);
      const k = x.filter((l) => l.funded).length;
      return [t, { n: x.length, k, rate: t === "Unknown" || !x.length ? pFundDerived : k / x.length }];
    }),
  ) as Record<Tier, { n: number; k: number; rate: number }>;
  const rateFor = (t: Tier) => (a.pFundOverride != null || !a.tierRates ? pFund : tierRate[t].rate);
  const heldN = included.filter((l) => l.held).length;
  const showRate = div(heldN, heldN + included.filter((l) => l.noShow).length);

  const fundedAll = included.filter((l) => l.funded);
  const avgAum = avg(fundedAll.map((l) => l.funded_aum!));
  const tierAum = Object.fromEntries(
    TIERS.map((t) => {
      const xs = fundedAll.filter((l) => l.tier === t).map((l) => l.funded_aum!);
      return [t, t === "Unknown" || !xs.length ? avgAum : avg(xs)];
    }),
  ) as Record<Tier, number>;
  const tierFundedN = Object.fromEntries(TIERS.map((t) => [t, fundedAll.filter((l) => l.tier === t).length])) as Record<Tier, number>;

  const leads: Lead[] = included.map((l) => {
    const proj = (l.funded ? 1 : 0) + ((l.openHeld ? 1 : 0) + (l.openPending ? showRate : 0)) * rateFor(l.tier);
    const aum = l.funded ? l.funded_aum! : 0;
    return { ...l, proj, aum, projAum: aum + (proj - (l.funded ? 1 : 0)) * tierAum[l.tier] };
  });

  const ltvMult = (1 - Math.pow(a.retention, a.ltvYears)) / (1 - a.retention);

  return {
    leads,
    rawCount: LEADS.length,
    repeats: base.filter((l) => l.isRepeat).length,
    reattributed: base.filter((l) => l.src !== l.source).length,
    pFundDerived,
    pFund,
    tierRate,
    matureN: mature.length,
    matureFunded,
    matureCut,
    pFundCI,
    showRate,
    avgAum,
    tierAum,
    tierFundedN,
    ltvMult,
    a,
  };
}

export type Model = ReturnType<typeof compute>;

export type FunnelRow = {
  key: string;
  signups: number;
  hiPct: number;
  booked: number;
  bookRate: number;
  held: number;
  showRate: number;
  funded: number;
  heldToFund: number;
  openHeld: number;
  proj: number;
  projRate: number;
  aum: number;
  projAum: number;
  yr1: number;
  ltv: number;
};

export function funnel(m: Model, key: string, ls: Lead[]): FunnelRow {
  const signups = ls.length;
  const booked = ls.filter((l) => l.booked).length;
  const held = ls.filter((l) => l.held).length;
  const funded = ls.filter((l) => l.funded).length;
  const proj = sum(ls.map((l) => l.proj));
  const projAum = sum(ls.map((l) => l.projAum));
  return {
    key,
    signups,
    hiPct: div(ls.filter((l) => l.tier === "$1M+").length, signups),
    booked,
    bookRate: div(booked, signups),
    held,
    showRate: div(held, booked),
    funded,
    heldToFund: div(funded, held),
    openHeld: ls.filter((l) => l.openHeld).length,
    proj,
    projRate: div(proj, signups),
    aum: sum(ls.map((l) => l.aum)),
    projAum,
    yr1: projAum * m.a.fee,
    ltv: projAum * m.a.fee * m.ltvMult,
  };
}

// --- Paid CAC -------------------------------------------------------------
export function paidCac(m: Model) {
  const months = [...new Set(SPEND.map((s) => s.month))].sort();
  const get = (mo: string, item: string) => sum(SPEND.filter((s) => s.month === mo && s.line_item === item).map((s) => s.amount_usd));
  const monthly = months.map((mo) => {
    const g = get(mo, "paid_search_google_media");
    const me = get(mo, "paid_social_meta_media");
    const ret = get(mo, "agency_retainer");
    const share = (x: number) => (m.a.retainerInCac && g + me ? (ret * x) / (g + me) : 0);
    return { month: mo, google: g, meta: me, retainer: ret, gAll: g + share(g), mAll: me + share(me) };
  });
  const channel = (src: string, cost: number) => {
    const ls = m.leads.filter((l) => l.src === src);
    const f = funnel(m, src, ls);
    const aumPer = div(f.projAum, f.proj);
    const yr1Per = aumPer * m.a.fee;
    const cac = div(cost, f.proj);
    return {
      src,
      cost,
      ...f,
      cpl: div(cost, f.signups),
      costPerHeld: div(cost, f.held),
      cacActual: div(cost, f.funded),
      cac,
      aumPer,
      yr1Per,
      ltvPer: yr1Per * m.ltvMult,
      ltvCac: div(yr1Per * m.ltvMult, cac),
      paybackMo: div(cac, yr1Per / 12),
    };
  };
  return {
    monthly,
    totals: {
      google: sum(monthly.map((x) => x.google)),
      meta: sum(monthly.map((x) => x.meta)),
      retainer: sum(monthly.map((x) => x.retainer)),
    },
    google: channel("paid_search_google", sum(monthly.map((x) => x.gAll))),
    meta: channel("paid_social_meta", sum(monthly.map((x) => x.mAll))),
  };
}

// --- Constraint -----------------------------------------------------------
export function constraint(m: Model) {
  const ls = m.leads;
  const n = ls.length;
  const booked = ls.filter((l) => l.booked).length;
  const held = ls.filter((l) => l.held).length;
  const noShow = ls.filter((l) => l.noShow).length;
  const rBook = div(booked, n);
  const rShow = div(held, held + noShow);
  const rFund = m.pFund;
  const qDefault = ls.filter((l) => l.cohort >= "2026-08").length;
  const q = m.a.qSignupsOverride ?? qDefault;
  const now = q * rBook * rShow * rFund;
  const lever = (label: string, cur: number, bench: number, at: number, why: string) => ({
    label,
    cur,
    bench,
    now,
    at,
    inc: at - now,
    yr1: (at - now) * m.avgAum * m.a.fee,
    why,
  });
  const levers = [
    lever("Signup → intro booked", rBook, m.a.benchBook, q * m.a.benchBook * rShow * rFund,
      "Google signups book at ~50%, referrals at 84%. A same-day human follow-up should reach the Google rate."),
    lever("Booked → held (show rate)", rShow, m.a.benchShow, q * rBook * m.a.benchShow * rFund,
      "Google and referral show at 85–88%. Meta drags the average down (46%)."),
    lever("Held → funded", rFund, m.a.benchFund, q * rBook * rShow * m.a.benchFund,
      `The resolved-intro rate is ${Math.round(m.pFundDerived * 100)}%. Referral-quality leads convert higher.`),
  ];
  const best = levers.reduce((x, y) => (y.inc > x.inc ? y : x));

  const leak = [
    { stage: "Never booked an intro", n: n - booked },
    { stage: "Booked, no-show", n: noShow },
    { stage: "Held intro, then lost", n: ls.filter((l) => l.held && l.status === "lost").length },
    { stage: "Still open", n: ls.filter((l) => l.status === "open").length },
    { stage: "Funded", n: ls.filter((l) => l.funded).length },
  ];

  const nonRef = ls.filter((l) => l.src !== "referral");
  const tierBook = TIERS.map((t) => {
    const x = nonRef.filter((l) => l.tier === t);
    return { tier: t, n: x.length, rate: div(x.filter((l) => l.booked).length, x.length) };
  });
  const hi = nonRef.filter((l) => l.tier === "$1M+");
  const hiMissed = hi.filter((l) => !l.booked).length;
  const hiRate = div(hi.length - hiMissed, hi.length);
  const hiExtra = hiMissed * div(Math.max(0, m.a.benchBook - hiRate), 1 - hiRate) * rShow * rFund;
  const hiAum = hiExtra * m.tierAum["$1M+"];

  const recentIntros = ls.filter((l) => l.intro_date && l.intro_date > "2026-09-05").length / 8;
  const extraIntros = (q / 13) * Math.max(0, m.a.benchBook - rBook) * rShow;

  return {
    n, q, qDefault, rBook, rShow, rFund, levers, best, leak, tierBook,
    hiMissed, hiRate, hiExtra, hiAum, hiYr1: hiAum * m.a.fee, hiLtv: hiAum * m.a.fee * m.ltvMult,
    recentIntros, extraIntros, utilization: div(recentIntros + extraIntros, m.a.capacity),
  };
}

// --- Experiment sample size ----------------------------------------------
function normInv(p: number): number {
  // Acklam's rational approximation
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924];
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857];
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146437, 2.93816398269878];
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742];
  const pl = 0.02425;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - pl) return -normInv(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export function sample(m: Model) {
  const p1 = constraint(m).rBook;
  const { mde, alpha, power } = m.a;
  const p2 = p1 + mde;
  const pb = (p1 + p2) / 2;
  const perArm = Math.ceil(
    Math.pow(normInv(1 - alpha / 2) * Math.sqrt(2 * pb * (1 - pb)) + normInv(power) * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)), 2) / (mde * mde),
  );
  const aud = (l: Lead) => l.src !== "referral" && (l.tier === "$1M+" || l.tier === "$250K-$1M");
  const inflow = m.leads.filter((l) => aud(l) && l.cohort >= "2026-08").length / 13;
  const backlog = m.leads.filter((l) => aud(l) && l.status === "no_intro").length;
  const backlogPerWk = 40;
  return { p1, perArm, inflow, backlog, backlogPerWk, weeks: (2 * perArm) / (inflow + Math.min(backlogPerWk, backlog)) };
}
