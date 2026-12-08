"use client";

import { useMemo, useState } from "react";
import {
  COHORTS,
  DEFAULTS,
  SOURCES,
  TIERS,
  compute,
  constraint,
  funnel,
  paidCac,
  sample,
  type Assumptions,
  type FunnelRow,
  type Model,
} from "./model";

// ---------------------------------------------------------------- formatting
const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;
const num = (x: number, d = 0) => x.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const usd = (x: number) =>
  Math.abs(x) >= 1e6 ? `$${(x / 1e6).toFixed(1)}M` : Math.abs(x) >= 1e4 ? `$${Math.round(x / 1e3)}K` : `$${num(x)}`;
const LABEL: Record<string, string> = {
  organic: "Organic",
  direct: "Direct",
  referral: "Referral",
  partner_perks: "Partner perks",
  paid_search_google: "Google",
  paid_social_meta: "Meta",
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const cohortLabel = (c: string) => MONTHS[Number(c.slice(5, 7)) - 1] ?? c;

// ---------------------------------------------------------------- primitives
function Section({ id, n, title, children, lede }: { id: string; n: string; title: string; lede?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6 border-t border-line pt-10 pb-14">
      <p className="text-xs font-semibold uppercase tracking-widest text-muted">{n}</p>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">{title}</h2>
      {lede && <div className="mt-2 max-w-3xl text-[15px] leading-6 text-muted">{lede}</div>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

function Bar({ v, max = 1, color = "bg-accent", label }: { v: number; max?: number; color?: string; label?: string }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-2.5 w-full min-w-16 rounded-sm bg-line/70">
        <div className={`h-2.5 rounded-sm ${color}`} style={{ width: `${Math.min(100, (v / (max || 1)) * 100)}%` }} />
      </div>
      {label && <span className="w-14 shrink-0 text-right text-xs tabular-nums">{label}</span>}
    </div>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-lg border border-line bg-white p-4">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "bad" ? "text-bad" : tone === "good" ? "text-good" : ""}`}>{value}</p>
      {sub && <p className="mt-1 text-xs leading-4 text-muted">{sub}</p>}
    </div>
  );
}

function Table({ head, children, className = "" }: { head: React.ReactNode[]; children: React.ReactNode; className?: string }) {
  return (
    <div className={`overflow-x-auto rounded-lg border border-line bg-white ${className}`}>
      <table className="w-full text-sm tabular-nums">
        <thead>
          <tr className="border-b border-line bg-paper text-left text-xs text-muted">
            {head.map((h, i) => (
              <th key={i} className={`px-3 py-2 font-medium ${i ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="[&_td]:px-3 [&_td]:py-2 [&_td:not(:first-child)]:text-right [&_tr]:border-b [&_tr]:border-line/60 [&_tr:last-child]:border-0">
          {children}
        </tbody>
      </table>
    </div>
  );
}

const inputCls = "w-20 rounded border border-line bg-white px-2 py-1 text-right text-sm tabular-nums text-accent focus:outline-accent";

function PctIn({ v, set, step = 1 }: { v: number; set: (x: number) => void; step?: number }) {
  return (
    <input type="number" step={step} className={inputCls} value={+(v * 100).toFixed(2)} onChange={(e) => set(Number(e.target.value) / 100)} />
  );
}

function NumIn({ v, set, step = 1 }: { v: number; set: (x: number) => void; step?: number }) {
  return <input type="number" step={step} className={inputCls} value={v} onChange={(e) => set(Number(e.target.value))} />;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex items-start justify-between gap-3 py-1.5">
      <span className="text-[13px] leading-5">
        {label}
        {hint && <span className="block text-[11px] leading-4 text-muted">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function Toggle({ v, set }: { v: boolean; set: (x: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => set(!v)}
      className={`mt-0.5 h-5 w-9 shrink-0 rounded-full p-0.5 transition ${v ? "bg-accent" : "bg-line"}`}
      aria-pressed={v}
    >
      <span className={`block h-4 w-4 rounded-full bg-white shadow transition ${v ? "translate-x-4" : ""}`} />
    </button>
  );
}

// ---------------------------------------------------------------- assumptions panel
function Panel({ a, set, m }: { a: Assumptions; set: (p: Partial<Assumptions>) => void; m: Model }) {
  return (
    <aside className="lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto rounded-lg border border-line bg-white p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Assumptions</p>
        <button className="text-xs text-accent hover:underline" onClick={() => set(DEFAULTS)}>
          Reset
        </button>
      </div>

      <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-muted">Data cleaning</p>
      <Field label="Dedupe repeat signups">
        <Toggle v={a.dedupe} set={(dedupe) => set({ dedupe })} />
      </Field>
      <Field label="Re-attribute /lp/ 'direct' → Google" hint={`${m.reattributed} leads, pre-fix tracking`}>
        <Toggle v={a.reattr} set={(reattr) => set({ reattr })} />
      </Field>

      <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-muted">Economics</p>
      <Field label="Advisory fee">
        <PctIn v={a.fee} set={(fee) => set({ fee })} step={0.05} />
      </Field>
      <Field label="12-mo retention">
        <PctIn v={a.retention} set={(retention) => set({ retention })} />
      </Field>
      <Field label="LTV horizon (yrs)" hint={`= ${a.ltvYears ? m.ltvMult.toFixed(2) : 0}× yr-1 revenue`}>
        <NumIn v={a.ltvYears} set={(ltvYears) => set({ ltvYears })} />
      </Field>
      <Field label="Retainer in paid CAC">
        <Toggle v={a.retainerInCac} set={(retainerInCac) => set({ retainerInCac })} />
      </Field>

      <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-muted">Projection of open leads</p>
      <Field label="Held → funded rate" hint={`Derived: ${m.matureFunded} of ${m.matureN} intros held before ${cohortLabel(m.matureCut)} ${Number(m.matureCut.slice(8))} funded = ${pct(m.pFundDerived)} (95% CI ${pct(m.pFundCI[0])}–${pct(m.pFundCI[1])}). Cutoff = earliest intro still open, so every intro in the base has resolved.`}>
        <PctIn v={m.pFund} set={(pFundOverride) => set({ pFundOverride })} />
      </Field>
      <Field
        label="Use rate by asset tier"
        hint={
          a.pFundOverride != null
            ? "Off while a flat rate is typed above (Reset to clear)"
            : TIERS.filter((t) => t !== "Unknown")
                .map((t) => `${t} ${pct(m.tierRate[t].rate)} (${m.tierRate[t].k}/${m.tierRate[t].n})`)
                .join(" · ") + " · Unknown = overall"
        }
      >
        <Toggle v={a.tierRates && a.pFundOverride == null} set={(tierRates) => set({ tierRates, pFundOverride: null })} />
      </Field>

      <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-muted">Constraint benchmarks</p>
      <Field label="Signup → booked">
        <PctIn v={a.benchBook} set={(benchBook) => set({ benchBook })} />
      </Field>
      <Field label="Show rate">
        <PctIn v={a.benchShow} set={(benchShow) => set({ benchShow })} />
      </Field>
      <Field label="Held → funded">
        <PctIn v={a.benchFund} set={(benchFund) => set({ benchFund })} />
      </Field>
      <Field label="Intro capacity / week">
        <NumIn v={a.capacity} set={(capacity) => set({ capacity })} />
      </Field>
      <Field label="Next-qtr signups" hint="Default = Aug–Oct actual">
        <NumIn v={a.qSignupsOverride ?? constraint(m).qDefault} set={(qSignupsOverride) => set({ qSignupsOverride })} />
      </Field>

      <p className="mt-4 text-[11px] font-semibold uppercase tracking-wider text-muted">Experiment sample</p>
      <Field label="Min. detectable lift (pp)">
        <PctIn v={a.mde} set={(mde) => set({ mde })} />
      </Field>
      <Field label="Alpha (two-sided)">
        <PctIn v={a.alpha} set={(alpha) => set({ alpha })} />
      </Field>
      <Field label="Power">
        <PctIn v={a.power} set={(power) => set({ power })} />
      </Field>
    </aside>
  );
}

// ---------------------------------------------------------------- funnel table
function FunnelTable({ rows, total, first = "Source" }: { rows: FunnelRow[]; total: FunnelRow; first?: string }) {
  const maxProj = Math.max(...rows.map((r) => r.projRate), 0.0001);
  const row = (r: FunnelRow, bold?: boolean) => (
    <tr key={bold ? "__total" : r.key} className={bold ? "bg-paper font-semibold" : ""}>
      <td className="whitespace-nowrap">{LABEL[r.key] ?? r.key}</td>
      <td>{num(r.signups)}</td>
      <td>{pct(r.hiPct)}</td>
      <td className="w-36">
        <Bar v={r.bookRate} label={pct(r.bookRate)} />
      </td>
      <td>{pct(r.showRate)}</td>
      <td>{num(r.funded)}</td>
      <td>{num(r.proj, 1)}</td>
      <td className="w-36">
        <Bar v={r.projRate} max={maxProj} color="bg-good" label={pct(r.projRate, 1)} />
      </td>
      <td>{usd(r.projAum)}</td>
      <td>{usd(r.yr1)}</td>
    </tr>
  );
  return (
    <Table
      head={[first, "Signups", "% $1M+", "Signup→booked", "Show rate", "Funded", "Funded (proj.)", "Signup→funded (proj.)", "AUM (proj.)", "Yr-1 fees (proj.)"]}
    >
      {rows.map((r) => (
        row(r)
      ))}
      {row(total, true)}
    </Table>
  );
}

// ---------------------------------------------------------------- page
export function Dashboard() {
  const [a, setA] = useState<Assumptions>(DEFAULTS);
  const set = (p: Partial<Assumptions>) => setA((x) => ({ ...x, ...p }));
  const [from, setFrom] = useState(COHORTS[0]);
  const [to, setTo] = useState(COHORTS[COHORTS.length - 1]);
  const [tier, setTier] = useState<string>("All");
  const [cohortSrc, setCohortSrc] = useState<string>("All");

  const m = useMemo(() => compute(a), [a]);
  const paid = useMemo(() => paidCac(m), [m]);
  const con = useMemo(() => constraint(m), [m]);
  const smp = useMemo(() => sample(m), [m]);

  const srcLeads = m.leads.filter((l) => l.cohort >= from && l.cohort <= to && (tier === "All" || l.tier === tier));
  const srcRows = SOURCES.map((s) => funnel(m, s, srcLeads.filter((l) => l.src === s)));
  const srcTotal = funnel(m, "Total", srcLeads);

  const cohLeads = m.leads.filter((l) => cohortSrc === "All" || l.src === cohortSrc);
  const cohRows = COHORTS.map((c) => funnel(m, c, cohLeads.filter((l) => l.cohort === c)));
  const cohTotal = funnel(m, "Total", cohLeads);
  const fundDays = cohLeads
    .filter((l) => l.funded && l.funded_date)
    .map((l) => (Date.parse(l.funded_date!) - Date.parse(l.signup_date)) / 864e5)
    .sort((x, y) => x - y);
  const avgFundDays = fundDays.length ? fundDays.reduce((x, y) => x + y, 0) / fundDays.length : 0;
  const medFundDays = fundDays.length ? fundDays[Math.floor((fundDays.length - 1) / 2)] : 0;
  const maxCohProj = Math.max(...cohRows.map((r) => r.proj), 1);

  const tierRows = TIERS.map((t) => funnel(m, t, m.leads.filter((l) => l.tier === t)));
  const pages = [...new Set(srcLeads.map((l) => l.landing_page))];
  const pageRows = pages
    .map((pg) => funnel(m, pg, srcLeads.filter((l) => l.landing_page === pg)))
    .sort((x, y) => y.signups - x.signups);
  const tierTotal = funnel(m, "Total", m.leads);

  const g = paid.google;
  const me = paid.meta;
  const maxLever = Math.max(...con.levers.map((l) => l.inc), 0.01);
  const leakMax = Math.max(...con.leak.map((x) => x.n));
  const heat = Math.max(...SOURCES.flatMap((s) => COHORTS.map((c) => m.leads.filter((l) => l.src === s && l.cohort === c).length)));

  const select = "rounded border border-line bg-white px-2 py-1 text-sm text-accent";

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-10 md:px-8">
      <header className="max-w-4xl">
        <p className="text-sm text-muted">Nick Barth · Compound take-home · December 2026</p>
      </header>

      <div className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Signups (cleaned)" value={num(m.leads.length)} sub={`${num(m.rawCount)} raw rows, ${m.repeats} repeat emails`} />
        <Kpi
          label="Funded clients"
          value={`${tierTotal.funded} → ${num(tierTotal.proj, 0)}`}
          sub={`actual → projected incl. open pipeline · ${usd(tierTotal.projAum)} AUM`}
        />
        <Kpi
          label={`Biggest lever: ${con.best.label}`}
          value={`+${num(con.best.inc, 1)} / qtr`}
          sub={`funded clients at benchmark · ${usd(con.best.yr1)} yr-1 fees · ${usd(con.best.yr1 * m.ltvMult)} LTV`}
          tone="good"
        />
        <Kpi
          label="Cost per funded client: Google vs Meta"
          value={`${usd(g.cac)} vs ${usd(me.cac)}`}
          sub={`Projected. On funded so far: ${usd(g.cacActual)} vs ${me.funded ? usd(me.cacActual) : "n/a"}. Meta has ${me.funded} funded client.`}
        />
      </div>

      <div className="mt-10 grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <main className="min-w-0">
          {/* 1 ------------------------------------------------------------ */}
          <Section
            id="source"
            n="1"
            title="Funnel by first-touch source"
            lede={
              <>
                Projected funded = funded so far + open leads × the held→funded rate{" "}
                {a.tierRates && a.pFundOverride == null ? "for their asset tier" : `(${pct(m.pFund)})`}. Median signup→funded is about 70 days, so
                Aug–Oct cohorts are mostly still open. Set the cohort range to May–Jul for a mature-only view.
              </>
            }
          >
            <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
              <span className="text-muted">Cohorts</span>
              <select className={select} value={from} onChange={(e) => setFrom(e.target.value)}>
                {COHORTS.map((c) => (
                  <option key={c} value={c}>
                    {cohortLabel(c)}
                  </option>
                ))}
              </select>
              <span className="text-muted">to</span>
              <select className={select} value={to} onChange={(e) => setTo(e.target.value)}>
                {COHORTS.map((c) => (
                  <option key={c} value={c}>
                    {cohortLabel(c)}
                  </option>
                ))}
              </select>
              <span className="ml-4 text-muted">Self-reported assets</span>
              <select className={select} value={tier} onChange={(e) => setTier(e.target.value)}>
                {["All", ...TIERS].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <FunnelTable rows={srcRows} total={srcTotal} />

            <h3 className="mt-10 text-base font-semibold">By self-reported assets (all cohorts)</h3>
            <div className="mt-3">
              <FunnelTable rows={tierRows} total={tierTotal} first="Assets" />
            </div>

            <h3 className="mt-10 text-base font-semibold">By landing page</h3>
            <p className="mt-1 text-sm text-muted">Follows the cohort and asset filters above.</p>
            <div className="mt-3">
              <FunnelTable rows={pageRows} total={srcTotal} first="Landing page" />
            </div>
          </Section>

          {/* 2 ------------------------------------------------------------ */}
          <Section id="cohort" n="2" title="Funnel by signup cohort">
            <div className="mb-3 flex items-center gap-3 text-sm">
              <span className="text-muted">Source</span>
              <select className={select} value={cohortSrc} onChange={(e) => setCohortSrc(e.target.value)}>
                {["All", ...SOURCES].map((s) => (
                  <option key={s} value={s}>
                    {LABEL[s] ?? s}
                  </option>
                ))}
              </select>
              <span className="ml-auto rounded-lg border border-line bg-white px-3 py-1.5">
                Avg signup → funded: <b>{fundDays.length ? `${num(avgFundDays)} days` : "–"}</b>
                {fundDays.length > 0 && (
                  <span className="text-muted">
                    {" "}
                    (median {num(medFundDays)}, {fundDays.length} funded)
                  </span>
                )}
              </span>
            </div>
            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <FunnelTable rows={cohRows.map((r) => ({ ...r, key: cohortLabel(r.key) }))} total={cohTotal} first="Cohort" />
              <div className="rounded-lg border border-line bg-white p-4">
                <p className="text-sm font-semibold">Funded: actual vs. projected</p>
                <div className="mt-4 flex h-44 items-end gap-3">
                  {cohRows.map((r) => (
                    <div key={r.key} className="flex flex-1 flex-col items-center gap-1">
                      <span className="text-[11px] tabular-nums text-muted">{num(r.proj, 1)}</span>
                      <div className="flex w-full flex-col justify-end rounded-sm bg-good/25" style={{ height: `${(r.proj / maxCohProj) * 130}px` }}>
                        <div className="rounded-sm bg-good" style={{ height: `${r.proj ? (r.funded / r.proj) * 100 : 0}%` }} />
                      </div>
                      <span className="text-[11px] text-muted">{cohortLabel(r.key)}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[11px] leading-4 text-muted">
                  <span className="inline-block h-2 w-2 bg-good" /> funded so far · <span className="inline-block h-2 w-2 bg-good/25" /> open
                  pipeline × held→funded rate. From Aug on, most of each bar is projection, not funded clients.
                </p>
              </div>
            </div>

            <h3 className="mt-10 text-base font-semibold">Signups by source × cohort</h3>
            <Table className="mt-3" head={["Source", ...COHORTS.map(cohortLabel), "Book rate"]}>
              {SOURCES.map((s) => {
                const ls = m.leads.filter((l) => l.src === s);
                return (
                  <tr key={s}>
                    <td>{LABEL[s]}</td>
                    {COHORTS.map((c) => {
                      const n = ls.filter((l) => l.cohort === c).length;
                      return (
                        <td key={c} style={{ background: n ? `rgba(47,91,234,${(n / heat) * 0.45})` : undefined }}>
                          {n || "–"}
                        </td>
                      );
                    })}
                    <td>{pct(ls.filter((l) => l.booked).length / (ls.length || 1))}</td>
                  </tr>
                );
              })}
            </Table>
          </Section>

          {/* 3 ------------------------------------------------------------ */}
          <Section
            id="paid"
            n="3"
            title="What each paid source costs per funded client"
            lede={a.retainerInCac ? "All-in cost = media + agency retainer, split by each month's media mix." : "All-in cost = media only (retainer excluded)."}
          >
            <div className="grid gap-6 xl:grid-cols-2">
              <div className="rounded-lg border border-line bg-white p-4">
                {[
                  { t: "Cost per signup (agency's metric)", gv: g.cpl, mv: me.cpl },
                  { t: "Cost per held intro", gv: g.costPerHeld, mv: me.costPerHeld },
                  { t: "Cost per funded client (projected)", gv: g.cac, mv: me.cac },
                ].map((row) => {
                  const mx = Math.max(row.gv, row.mv);
                  return (
                    <div key={row.t} className="mb-5 last:mb-0">
                      <p className="mb-2 text-sm font-medium">{row.t}</p>
                      <div className="grid grid-cols-[56px_1fr] items-center gap-y-1.5 text-xs">
                        <span>Google</span>
                        <Bar v={row.gv} max={mx} label={usd(row.gv)} />
                        <span>Meta</span>
                        <Bar v={row.mv} max={mx} color="bg-bad" label={usd(row.mv)} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <Table head={["Metric", "Google", "Meta"]}>
                {(
                  [
                    ["All-in cost (May–Oct)", usd(g.cost), usd(me.cost)],
                    ["Signups", num(g.signups), num(me.signups)],
                    ["% self-reporting $1M+", pct(g.hiPct), pct(me.hiPct)],
                    ["Signup → booked", pct(g.bookRate), pct(me.bookRate)],
                    ["Show rate", pct(g.showRate), pct(me.showRate)],
                    ["Funded (actual)", num(g.funded), num(me.funded)],
                    ["CAC on actual funded", usd(g.cacActual), me.funded ? usd(me.cacActual) : "–"],
                    ["Funded (projected)", num(g.proj, 1), num(me.proj, 1)],
                    ["CAC (projected)", usd(g.cac), usd(me.cac)],
                    ["Yr-1 fees per client", usd(g.yr1Per), usd(me.yr1Per)],
                    ["LTV ÷ CAC", `${g.ltvCac.toFixed(1)}×`, `${me.ltvCac.toFixed(1)}×`],
                    ["Payback (months)", num(g.paybackMo, 0), num(me.paybackMo, 0)],
                  ] as const
                ).map(([k, x, y]) => (
                  <tr key={k}>
                    <td>{k}</td>
                    <td>{x}</td>
                    <td>{y}</td>
                  </tr>
                ))}
              </Table>
            </div>
            <Table className="mt-6" head={["Month", "Google media", "Meta media", "Retainer", "Google all-in", "Meta all-in"]}>
              {paid.monthly.map((x) => (
                <tr key={x.month}>
                  <td>{cohortLabel(x.month)}</td>
                  <td>{usd(x.google)}</td>
                  <td>{usd(x.meta)}</td>
                  <td>{usd(x.retainer)}</td>
                  <td>{usd(x.gAll)}</td>
                  <td>{usd(x.mAll)}</td>
                </tr>
              ))}
            </Table>
            <p className="mt-3 text-xs text-muted">
              Small samples: Google has {g.signups} signups, and Meta has {me.funded} funded client. Read these as ranges. Partner perks has no cost line in the
              spend file, so its CAC can't be computed.
            </p>
          </Section>

          {/* 4 ------------------------------------------------------------ */}
          <Section
            id="constraint"
            n="4"
            title="The biggest constraint: signups who never book an intro"
          >
            <div className="grid gap-6 xl:grid-cols-2">
              <div className="rounded-lg border border-line bg-white p-4">
                <p className="text-sm font-semibold">Incremental funded clients per quarter, by lever</p>
                {con.levers.map((l) => (
                  <div key={l.label} className="mt-4">
                    <div className="flex justify-between text-sm">
                      <span>{l.label}</span>
                      <span className="tabular-nums text-muted">
                        {pct(l.cur)} → {pct(l.bench)}
                      </span>
                    </div>
                    <div className="mt-1.5">
                      <Bar v={Math.max(0, l.inc)} max={maxLever} color={l === con.best ? "bg-good" : "bg-muted/50"} label={`+${num(l.inc, 1)}`} />
                    </div>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-line bg-white p-4">
                <p className="text-sm font-semibold">Where {num(con.n)} signups ended up (as of Oct 31)</p>
                {con.leak.map((x) => (
                  <div key={x.stage} className="mt-3 grid grid-cols-[150px_1fr] items-center gap-2 text-sm">
                    <span>{x.stage}</span>
                    <Bar v={x.n} max={leakMax} color={x.stage === "Funded" ? "bg-good" : x.stage.startsWith("Never") ? "bg-bad" : "bg-muted/50"} label={`${num(x.n)} · ${pct(x.n / con.n)}`} />
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-6 grid gap-6 xl:grid-cols-2">
              <div className="rounded-lg border border-line bg-white p-4">
                <p className="text-sm font-semibold">Signup → booked by self-reported assets (excl. referral)</p>
                {con.tierBook.map((t) => (
                  <div key={t.tier} className="mt-3 grid grid-cols-[110px_1fr] items-center gap-2 text-sm">
                    <span>{t.tier}</span>
                    <Bar v={t.rate} max={0.6} label={pct(t.rate)} />
                  </div>
                ))}
                <p className="mt-4 text-sm leading-6">
                  <b>{num(con.hiMissed)}</b> $1M+ signups never booked. At a {pct(a.benchBook)} booking rate, that's{" "}
                  <b>+{num(con.hiExtra, 1)} funded clients</b>, <b>{usd(con.hiAum)}</b> AUM, <b>{usd(con.hiYr1)}</b> yr-1 fees and{" "}
                  <b>{usd(con.hiLtv)}</b> LTV over six months of signups.
                </p>
              </div>
              <div className="rounded-lg border border-line bg-white p-4">
                <p className="text-sm font-semibold">Capacity check: one person runs every intro</p>
                <div className="mt-3 space-y-1 text-sm">
                  <div className="flex justify-between">
                    <span>Intros held / week (last 8 wks)</span>
                    <span className="tabular-nums">{num(con.recentIntros, 1)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Extra intros / week at booking benchmark</span>
                    <span className="tabular-nums">+{num(con.extraIntros, 1)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Capacity / week (assumption)</span>
                    <span className="tabular-nums">{num(a.capacity)}</span>
                  </div>
                </div>
                <div className="mt-3">
                  <Bar v={con.utilization} max={1.2} color={con.utilization > 1 ? "bg-bad" : con.utilization > 0.85 ? "bg-warn" : "bg-good"} label={pct(con.utilization)} />
                </div>
                <p className="mt-2 text-xs text-muted">
                  {con.utilization > 1
                    ? "Over capacity: triage intros by assets or add a second caller before scaling the fix."
                    : "Fits today's intro capacity, but $1M+ leads should get priority slots."}
                </p>
              </div>
            </div>
          </Section>

          {/* 5 ------------------------------------------------------------ */}
          <Section id="data" n="5" title="What I corrected, and what I don't trust">
            <Table head={["Issue", "Evidence", "Action"]}>
              {DATA_NOTES.map(([i, e, act]) => (
                <tr key={i} className="align-top">
                  <td className="w-56 font-medium">{i}</td>
                  <td className="!text-left text-muted">{e}</td>
                  <td className="w-44 !text-left">{act}</td>
                </tr>
              ))}
            </Table>
          </Section>

          {/* 6 ------------------------------------------------------------ */}
          <Section
            id="experiment"
            n="6"
            title="Experiment: same-day intro booking for ≥$250K signups"
            lede="Hypothesis: signups who report ≥$250K and get a personal invitation to book from the intro lead on the same business day will book intros at a higher rate than those on today's default path."
          >
            <Table head={["", "Spec"]}>
              {experimentSpec(smp, a).map(([k, v]) => (
                <tr key={k} className="align-top">
                  <td className="w-48 font-medium">{k}</td>
                  <td className="!text-left whitespace-pre-line leading-6">{v}</td>
                </tr>
              ))}
            </Table>
            <p className="mt-8 text-sm font-semibold">Other experiments</p>
            <div className="mt-3 flex flex-wrap gap-3">
              {["Referral program", "Signup flow by asset tier", "Landing pages & content", "AEO", "Pricing"].map((t) => (
                <div key={t} className="rounded-lg border border-line bg-white px-4 py-3 text-sm font-medium shadow-sm">
                  {t}
                </div>
              ))}
            </div>
          </Section>

          <p className="border-t border-line py-20 text-center text-5xl font-semibold tracking-tight md:text-6xl">Thanks for reading :)</p>
        </main>

        <Panel a={a} set={set} m={m} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- copy
const DATA_NOTES: [string, string, string][] = [
  ["Repeat signups (same email)", "20 emails signed up twice (715 rows → 695 people). The repeat is almost always a /dashboard re-entry with a blank UTM and no intro.", "Deduped; keep the first touch (toggle)"],
  ["Broken Google attribution before the mid-Aug fix", "9 'direct' leads landed on Google-only pages (/lp/equity-comp-planning, /lp/wealth-advisor), almost all before the mid-Aug fix. Google logged only 4 signups in May and 2 in Jun on $10K/mo.", "Re-attributed to Google (toggle)"],
  ["Meta leads with no UTM", "6 'Meta' leads on /dashboard with no campaign are re-signups of people first seen in other channels.", "Removed by dedupe"],
  ["'Direct' is a catch-all", "Direct has the 2nd-highest funded AUM. It's probably word of mouth, brand, or untracked partner/referral traffic.", "Flagged: treat as unattributable"],
  ["'Lost' is recorded late", "No held intro under 90 days old is marked lost; deals are only closed out later. So 'open' leads in Aug–Oct cohorts include many that will be lost. That's why the projection uses the mature held→funded rate, not open counts.", "Projection, with an editable rate"],
  ["Self-reported assets", "68 blanks, but funded AUM tracks the tiers ($1M+ funded ≈ $2–5M).", "Used as a routing signal; blanks = Unknown"],
  ["Partner perks has no cost", "82 signups and 1 funded, but no perk or partner cost in the spend file.", "CAC not computable: ask finance"],
];

function experimentSpec(s: ReturnType<typeof sample>, a: Assumptions): [string, string][] {
  return [
    [
      "Why this one",
      "Signup→booked is the largest leak, and $1M+ leads book no more often than small ones. The test uses existing people and systems at ~$0 media, so the $75K stays free for Google and referral. It reads out on booking (~5 days after signup), not funding (~70 days), so it can be called within the quarter.",
    ],
    [
      "Audience rule",
      "Enter at signup + 2 business hours when ALL are true:\n  self_reported_assets IN ('$250K-$1M', '$1M-$3M', '$3M+')\n  AND intro_booked_date IS NULL\n  AND source <> 'referral'   (already books at 84%)\n  AND email_hash not on any earlier lead   (first signup only)\n  AND not an existing client or advisor-recruit lead\nStratum A: new signups from launch. Stratum B (backlog): May 1–Oct 31 leads matching the rule with status = 'no_intro'.\nAssignment: 50/50 on a hash of lead_id, written once to the CRM at entry and never re-assigned.",
    ],
    [
      "Steps & triggers",
      "T0 enters audience → CRM task for the intro lead + auto email [EMAIL_1] with a personal calendar link.\nT+1 business day, not booked → intro lead calls or texts once [CALL_SCRIPT]; outcome logged.\nT+3 business days, not booked → email [EMAIL_2].\nT+7 days, not booked → final email [EMAIL_3], then exit to standard nurture.\nExit immediately on intro_booked. $1M+ leads get held-back priority calendar slots.\nControl: today's path, unchanged. Backlog is released in batches of 40/week to protect intro capacity. All templates and the script go through compliance in week 0.",
    ],
    [
      "Fields (CRM lead record)",
      "exp_id = EXP01_speed_to_book · exp_arm (treatment | control) · exp_stratum (new | backlog) · exp_entered_at · asset_tier · first_signup_flag · first_touch_at · touch_count · call_outcome (connected | voicemail | no answer | bad number) · intro_booked_at · intro_held · funded_at · funded_aum. exp_* fields are read-only after entry.",
    ],
    [
      "Events (automation → CRM)",
      "exp_entered · exp_email_sent{n} · exp_email_clicked{n} · exp_call_attempted · exp_call_connected · intro_booked · intro_held · intro_no_show · exp_exited{booked | sequence_end | unsubscribed} · unsubscribed",
    ],
    [
      "UTMs",
      "utm_source=lifecycle · utm_medium=email | call · utm_campaign=exp01_speed_to_book · utm_content=email1 | email2 | email3 | call. Stored on the booking record; first-touch source is never overwritten.",
    ],
    [
      "Stage & metric definitions",
      "Booked (primary) = intro_booked_at ≤ 14 days after exp_entered_at.\nHeld (secondary) = intro_held = 'Y' ≤ 21 days after entry.\nFunded (long-run, reported, not used to call the test) = funded_at ≤ 120 days after entry.\nLift = booked rate (treatment) − booked rate (control) within each stratum, pooled with stratum weights (CMH).",
    ],
    [
      "Weekly readout (Mon, RevOps)",
      "Per arm × stratum: entered · contacted · connected % · booked (14-day) % · held % · no-show % · unsubscribe % · intros/week vs capacity · intro-lead hours. Cumulative lift with 95% CI. Funded and open pipeline for cohorts ≥ 8 weeks old. One CRM report.",
    ],
    [
      "Sample",
      `Baseline booking ${pct(s.p1)}, minimum detectable lift +${pct(a.mde)} (α ${a.alpha}, power ${pct(a.power)}) → ${num(s.perArm)} per arm, ${num(2 * s.perArm)} total. Inflow ≈ ${num(s.inflow, 0)}/week new + ${num(s.backlog)} backlog released at ${s.backlogPerWk}/week → about ${num(s.weeks, 1)} weeks.`,
    ],
    [
      "Kill criterion (committed now)",
      `At ${num(s.perArm)} per arm or the end of week 10, whichever comes first: if the pooled 14-day booking lift is < +${pct(a.mde / 2)}, or its 95% CI upper bound is < +${pct(a.mde)}, stop and give the intro lead's hours back.\nStop early at any point if: unsubscribes > 2% of entrants, any compliance flag, or median intro wait > 7 days.`,
    ],
    ["Ship criterion", `Lift ≥ +${pct(a.mde)} with a CI that excludes 0 → make it the default path for all ≥$250K signups, then test dropping the call step.`],
    ["Owners", "GTM engineer: triggers, assignment, fields (week 0) · Intro lead: calls · RevOps: report & readout · Content: templates from brief · Compliance: approval"],
  ];
}
