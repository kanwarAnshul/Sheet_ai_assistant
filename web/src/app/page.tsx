import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

const features = [
  {
    title: "Clean messy data",
    desc: "Fix blanks, trim spaces, standardize formats, and remove duplicates with one plain-English instruction.",
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 7h16M7 12h10M10 17h4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: "Transform columns",
    desc: "Split, merge, compute, and reformat columns without writing formulas or scripts yourself.",
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M7 7h10v10H7z" /><path d="M12 4v3m0 10v3M4 12h3m10 0h3" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: "Analyze & summarize",
    desc: "Ask questions about your sheet and get clear answers, totals, and insights in seconds.",
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M5 19V9m7 10V5m7 14v-7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: "Review before apply",
    desc: "Every AI action is shown as a clear diff. Nothing touches your file until you approve it.",
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M9 12l2 2 4-5" strokeLinecap="round" strokeLinejoin="round" /><path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
      </svg>
    ),
  },
  {
    title: "Version history",
    desc: "Every save creates a new version. Restore any earlier state without losing your work.",
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 7v5h5" strokeLinecap="round" /><path d="M20 12a8 8 0 10-2.3 5.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: "Built for real files",
    desc: "Paste a Google Sheet link or upload XLSX/CSV files, preview sheets, run tasks, and export results your team can use.",
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M9 13h6M9 17h6" strokeLinecap="round" />
      </svg>
    ),
  },
];

const examples = [
  {
    tag: "Data cleaning",
    title: "Remove duplicates and fix missing values",
    prompt: "Remove duplicate rows, fill missing City with Unknown, and trim extra spaces.",
    image: "/images/example-cleaning.svg",
    alt: "SheetKrova review screen showing duplicate rows removed, missing cities filled with Unknown, and 18 cells changed",
  },
  {
    tag: "Transformation",
    title: "Split names and standardize phone numbers",
    prompt: "Split Full Name into First and Last name, and format Phone as +91-XXXXX-XXXXX.",
    image: "/images/example-transform.svg",
    alt: "SheetKrova workspace showing Full Name split into First and Last name and phone numbers formatted in +91 format",
  },
  {
    tag: "Analysis",
    title: "Summarize sales by region and month",
    prompt: "Show total sales by Region for each Month and highlight the top region.",
    image: "/images/example-analysis.svg",
    alt: "SheetKrova analysis view showing total sales by region bar chart, monthly summary table, and top region insight",
  },
];

const demoRows = [
  ["Asha Patel", "West", "₹24,500", "Paid"],
  ["Rohan Mehta", "North", "₹18,200", "Pending"],
  ["Sara Khan", "South", "₹31,000", "Paid"],
  ["Vikram Rao", "East", "₹12,750", "Paid"],
  ["Neha Singh", "West", "₹27,400", "Pending"],
];

function CheckMark() {
  return (
    <span className="check-icon">
      <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.8">
        <path d="M5 12l4 4 10-9" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#f6fbf8]">
      <SiteHeader />

      {/* Hero */}
      <section className="soft-grid hero-glow relative overflow-hidden border-b border-[#dbeae3]">
        <div className="container-page relative grid items-center gap-12 py-16 lg:grid-cols-2 lg:gap-14 lg:py-24">
          <div>
            <span className="badge">
              <span className="h-2 w-2 rounded-full bg-[#1f8f6a]" />
              AI spreadsheet assistant for real work
            </span>
            <h1 className="mt-6 text-[2.5rem] font-bold leading-[1.12] tracking-tight text-[#16322a] sm:text-5xl lg:text-[3.35rem]">
              Make spreadsheets work for you,
              <span className="text-[#1f8f6a]"> not the other way around.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-[#567268] sm:text-lg">
              SheetKrova cleans, transforms, and analyzes your Excel and CSV files from simple instructions.
              Every change is previewed first, so you stay in control of your data.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className="btn-primary">
                Get started free
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M5 12h14m-6-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
              <a href="#how-it-works" className="btn-secondary">See how it works</a>
            </div>
            <div className="mt-9 flex flex-wrap gap-x-6 gap-y-3 border-t border-[#dceae3] pt-6 text-sm text-[#4c6a60]">
              <span className="flex items-center gap-2"><CheckMark /> No formulas required</span>
              <span className="flex items-center gap-2"><CheckMark /> Review before apply</span>
              <span className="flex items-center gap-2"><CheckMark /> XLSX &amp; CSV support</span>
            </div>
          </div>

          {/* Product preview */}
          <div className="relative">
            <div className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-linear-to-tr from-[#d8efe4]/70 via-transparent to-[#e8f6ef]/80 blur-2xl" />
            <div className="card relative overflow-hidden !rounded-2xl p-2.5 shadow-[0_24px_60px_rgba(22,50,42,0.12)] sm:p-3">
              <div className="overflow-hidden rounded-xl border border-[#dce8e2] bg-white">
                <div className="flex items-center justify-between border-b border-[#e6efea] bg-[#f9fcfb] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#f0b4b4]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#f1d5a2]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#addbc4]" />
                    <span className="ml-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#567268]">
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-[#1f8f6a]" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" />
                      </svg>
                      sales_report.xlsx
                    </span>
                  </div>
                  <span className="rounded-full bg-[#e9f6f0] px-2.5 py-1 text-[10px] font-semibold text-[#247358]">Version 4</span>
                </div>

                <div className="grid lg:grid-cols-5">
                  <div className="overflow-hidden lg:col-span-3 lg:border-r lg:border-[#e6efea]">
                    <table className="w-full text-left text-[11px] sm:text-xs">
                      <thead className="bg-[#f4f9f7] text-[#5c766d]">
                        <tr>
                          <th className="px-3 py-2.5 font-semibold">Name</th>
                          <th className="px-3 py-2.5 font-semibold">Region</th>
                          <th className="px-3 py-2.5 font-semibold">Sales</th>
                          <th className="px-3 py-2.5 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="text-[#2f4a42]">
                        {demoRows.map((r, i) => (
                          <tr key={i} className="border-t border-[#edf3f0]">
                            <td className="px-3 py-2.5 font-medium">{r[0]}</td>
                            <td className="px-3 py-2.5">{r[1]}</td>
                            <td className="px-3 py-2.5 font-semibold text-[#1f6f56]">{r[2]}</td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${r[3] === "Paid" ? "bg-[#eaf7f1] text-[#248060]" : "bg-[#fff5e5] text-[#a0681f]"}`}>
                                {r[3]}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="flex items-center justify-between border-t border-[#edf3f0] bg-[#fbfefd] px-3 py-2 text-[10px] text-[#7a948b]">
                      <span>5 rows · 4 columns</span>
                      <span>Sheet1</span>
                    </div>
                  </div>

                  <div className="border-t border-[#e6efea] bg-[#fbfefd] p-4 lg:col-span-2 lg:border-t-0">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#6b877d]">AI task</p>
                      <span className="h-1.5 w-1.5 rounded-full bg-[#1f8f6a]" />
                    </div>
                    <div className="mt-2.5 rounded-xl border border-[#e0ece6] bg-white p-3 text-[11px] leading-5 text-[#3f5e55] shadow-sm">
                      "Remove duplicates, format Sales as currency, and highlight pending payments."
                    </div>
                    <div className="mt-4 space-y-2.5">
                      {["Removed 3 duplicate rows", "Formatted Sales column", "Flagged 2 pending payments"].map((t) => (
                        <div key={t} className="flex items-start gap-2 text-[11px] font-medium text-[#446258]">
                          <CheckMark />
                          <span>{t}</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-5 rounded-xl bg-[#1f8f6a] px-3 py-2.5 text-center text-[11px] font-semibold text-white shadow-[0_4px_12px_rgba(31,143,106,0.25)]">
                      Review &amp; apply changes
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <p className="mt-4 text-center text-xs text-[#7a948b]">
              A clear preview of what the AI will change — before it changes anything.
            </p>
          </div>
        </div>
      </section>

      {/* Hero showcase banner */}
      <section className="border-b border-[#dbeae3] bg-white">
        <div className="container-page py-12 lg:py-16">
          <h2 className="sr-only">SheetKrova — Clean, Organize, Power Your Data</h2>
          <div className="relative mx-auto max-w-6xl">
            <div className="pointer-events-none absolute -inset-4 rounded-[2rem] bg-linear-to-tr from-[#d8efe4]/70 via-transparent to-[#e8f6ef]/80 blur-2xl" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/images/sheetkrova-hero-banner.jpg"
              alt="SheetKrova — Clean, Organize, Power Your Data. AI-powered data cleaning dashboard showing duplicate rows removed and a cell fixed, with a Version 4 review panel."
              className="relative w-full rounded-[2rem] border border-[#dbeae3] shadow-[0_24px_60px_rgba(22,50,42,0.12)]"
              loading="eager"
            />
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-b border-[#dbeae3] bg-white">
        <div className="container-page grid gap-6 py-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:divide-x lg:divide-[#e5eee9]">
          {[
            { k: "10x faster", v: "than manual spreadsheet cleanup" },
            { k: "Human-in-the-loop", v: "you approve every change" },
            { k: "XLSX & CSV", v: "works with the files you already use" },
            { k: "Private by design", v: "your data stays in your workspace" },
          ].map((s) => (
            <div key={s.k} className="flex items-start gap-3 lg:px-7 lg:first:pl-0 lg:last:pr-0">
              <span className="mt-0.5 icon-tile !h-8 !w-8 !rounded-lg">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M5 12l4 4 10-9" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <div>
                <p className="text-sm font-bold text-[#16322a]">{s.k}</p>
                <p className="mt-0.5 text-sm text-[#678278]">{s.v}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="container-page scroll-mt-20 py-20 sm:py-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="section-label">Features</p>
          <h2 className="section-title mt-3">Everything you need to handle spreadsheets</h2>
          <p className="section-subtitle mt-4">
            From quick cleanup to real analysis, SheetKrova handles the tedious work so you can focus on decisions.
          </p>
        </div>
        <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {features.map((f, idx) => (
            <div key={f.title} className="card card-hover relative overflow-hidden p-6">
              <span className="pointer-events-none absolute right-4 top-2 text-5xl font-bold text-[#eef6f2]">0{idx + 1}</span>
              <div className="icon-tile relative">{f.icon}</div>
              <h3 className="relative mt-5 text-lg font-bold text-[#16322a]">{f.title}</h3>
              <p className="relative mt-2 text-sm leading-6 text-[#5f7b72]">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="scroll-mt-20 border-y border-[#dbeae3] bg-white py-20 sm:py-24">
        <div className="container-page grid gap-12 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="section-label">How it works</p>
            <h2 className="section-title mt-3">Three steps. Zero guesswork.</h2>
            <p className="section-subtitle mt-4">
              Paste a Google Sheet link or upload a file, describe what you need, and review the result before it’s saved.
            </p>
            <div className="mt-9 space-y-6">
              {[
                { n: "01", t: "Bring your spreadsheet", d: "Drop in an XLSX or CSV file or paste a shared Google Sheet link. SheetKrova previews your data instantly." },
                { n: "02", t: "Describe the task", d: "Tell the AI what to do in plain English — clean, transform, or analyze." },
                { n: "03", t: "Review and apply", d: "See exactly what changed, then approve to save a new version safely." },
              ].map((s) => (
                <div key={s.n} className="flex gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eaf6f1] text-sm font-bold text-[#1f8f6a]">
                    {s.n}
                  </span>
                  <div className="pt-0.5">
                    <p className="font-bold text-[#16322a]">{s.t}</p>
                    <p className="mt-1 text-sm leading-6 text-[#5f7b72]">{s.d}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card overflow-hidden !rounded-2xl p-3 shadow-[0_20px_50px_rgba(22,50,42,0.08)]">
            <div className="rounded-xl bg-[#f4f9f7] p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider text-[#6a857c]">Live task flow</p>
                <span className="badge !py-1 !text-[10px]">Safe preview</span>
              </div>
              <div className="mt-5 space-y-3">
                <div className="rounded-xl border border-[#dce9e4] bg-white p-4 shadow-sm">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6a857c]">You</p>
                  <p className="mt-1.5 text-sm leading-6 text-[#2f4a42]">
                    "Clean this sheet: remove duplicates, fix dates to DD/MM/YYYY, and fill empty emails with N/A."
                  </p>
                </div>
                <div className="flex justify-center">
                  <span className="rounded-full bg-[#e4f4ec] px-3 py-1 text-[11px] font-semibold text-[#247358]">
                    Agent plans &amp; runs
                  </span>
                </div>
                <div className="rounded-xl border border-[#cfe5d8] bg-[#f7fcfa] p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[#2b7f64]">SheetKrova</p>
                  <ul className="mt-2.5 space-y-2 text-sm text-[#3f5e55]">
                    <li className="flex items-center gap-2.5"><CheckMark /> 4 duplicate rows removed</li>
                    <li className="flex items-center gap-2.5"><CheckMark /> 18 dates standardized</li>
                    <li className="flex items-center gap-2.5"><CheckMark /> 7 empty emails filled with "N/A"</li>
                  </ul>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <span className="rounded-lg bg-[#1f8f6a] px-3.5 py-1.5 text-xs font-semibold text-white">Apply changes</span>
                    <span className="rounded-lg border border-[#d5e5dd] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#567268]">Review diff</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Examples */}
      <section id="examples" className="container-page scroll-mt-20 py-20 sm:py-24">
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="section-label">Example tasks</p>
            <h2 className="section-title mt-3">Built for the work you actually do</h2>
            <p className="section-subtitle mt-4">
              Real spreadsheet jobs, described in plain English. No formulas, no macros, no stress.
            </p>
          </div>
          <Link href="/signup" className="btn-secondary w-fit">Try with your file</Link>
        </div>

        <div className="mt-11 grid gap-6 lg:grid-cols-3">
          {examples.map((ex) => (
            <article key={ex.title} className="card card-hover overflow-hidden">
              <div className="relative aspect-[16/10] overflow-hidden bg-linear-to-br from-[#d9efe4] via-[#eaf6f0] to-[#cfe7db]">
                <img
                  src={ex.image}
                  alt={ex.alt}
                  loading="lazy"
                  className="h-full w-full object-cover transition duration-500 hover:scale-[1.04]"
                />
                <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-[#1f7a5c] shadow-sm backdrop-blur">
                  {ex.tag}
                </span>
              </div>
              <div className="p-6">
                <h3 className="text-lg font-bold text-[#16322a]">{ex.title}</h3>
                <div className="mt-4 rounded-xl border border-[#e0ece6] bg-[#f6fbf8] p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#7a948b]">Example prompt</p>
                  <p className="mt-1.5 text-sm leading-6 text-[#3f5e55]">{ex.prompt}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Demo video */}
      <section className="border-y border-[#dbeae3] bg-[#f0f8f4] py-20 sm:py-24">
        <div className="container-page grid gap-12 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="section-label">Product demo</p>
            <h2 className="section-title mt-3">See the workflow in action</h2>
            <p className="section-subtitle mt-4">
              Watch how SheetKrova turns a plain instruction into a safe, reviewable spreadsheet change.
              Upload, ask, review, apply — that’s it.
            </p>
            <ul className="mt-7 space-y-3.5 text-sm font-medium text-[#3f5e55]">
              {[
                "Paste a Google Sheet link or upload your own XLSX/CSV file",
                "Ask for cleaning, transforms, or analysis",
                "Preview every change before saving",
                "Export the finished file when ready",
              ].map((t) => (
                <li key={t} className="flex items-center gap-3">
                  <CheckMark />
                  <span>{t}</span>
                </li>
              ))}
            </ul>
            <Link href="/signup" className="btn-primary mt-8">Try SheetKrova free</Link>
          </div>

          <div className="card overflow-hidden !rounded-2xl p-2.5 shadow-[0_20px_50px_rgba(22,50,42,0.1)]">
            <div className="overflow-hidden rounded-xl bg-[#16322a]">
              <video
                className="aspect-video w-full object-cover"
                controls
                preload="metadata"
                poster="/videos/sheetkrova-demo-poster.svg"
              >
                <source src="/videos/sheetkrova-demo.mp4" type="video/mp4" />
                Your browser does not support the video tag.
              </video>
            </div>
            <div className="flex items-center justify-between gap-4 px-2 py-3">
              <div>
                <p className="text-sm font-bold text-[#16322a]">SheetKrova product walkthrough</p>
                <p className="text-xs text-[#7a948b]">See the full experience, from landing page to approved changes</p>
              </div>
              <span className="badge !text-[10px]">Product demo</span>
            </div>
          </div>
        </div>
      </section>

      {/* Security */}
      <section id="security" className="container-page scroll-mt-20 py-20 sm:py-24">
        <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
          <div className="card overflow-hidden !rounded-2xl p-7 sm:p-9">
            <p className="section-label">Trust &amp; safety</p>
            <h2 className="section-title mt-3">Your data, your rules.</h2>
            <p className="section-subtitle mt-4">
              SheetKrova is designed for real business data. The AI suggests changes, but you decide what gets applied.
            </p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {[
                { t: "Approval-first", d: "No silent edits. Review the diff before saving." },
                { t: "Versioned changes", d: "Every apply creates a new version you can restore." },
                { t: "Access control", d: "Authenticated workspace with role-based admin tools." },
                { t: "Safe processing", d: "Validation, limits, and guarded execution on every run." },
              ].map((i) => (
                <div key={i.t} className="rounded-xl border border-[#e1ece7] bg-[#f8fcfa] p-4">
                  <div className="flex items-center gap-2">
                    <CheckMark />
                    <p className="font-bold text-[#16322a]">{i.t}</p>
                  </div>
                  <p className="mt-2 text-sm leading-6 text-[#5f7b72]">{i.d}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:pl-4">
            <p className="section-label">Why teams choose SheetKrova</p>
            <h3 className="section-title mt-3">The speed of AI, with the control of a spreadsheet.</h3>
            <div className="mt-7 space-y-4">
              {[
                "Stop wasting hours on repetitive cleanup and formatting.",
                "Avoid formula errors by describing the outcome you want.",
                "Keep an auditable trail of what changed and when.",
                "Work comfortably — the interface is simple, calm, and clear.",
              ].map((t) => (
                <div key={t} className="flex gap-3 text-sm leading-7 text-[#446258]">
                  <CheckMark />
                  <span>{t}</span>
                </div>
              ))}
            </div>
            <div className="mt-9">
              <Link href="/signup" className="btn-primary">Create your free account</Link>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-4 pb-20 sm:px-6">
        <div className="relative mx-auto max-w-7xl overflow-hidden rounded-3xl bg-linear-to-br from-[#1f7c5e] via-[#1b6e54] to-[#145944] px-6 py-14 text-center text-white shadow-[0_24px_60px_rgba(20,89,68,0.25)] sm:px-12">
          <div className="pointer-events-none absolute -right-20 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-[#8ad4b4]/20 blur-3xl" />
          <div className="relative">
            <p className="text-sm font-semibold uppercase tracking-[0.14em] text-[#cfeade]">Ready to get started?</p>
            <h2 className="mx-auto mt-4 max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
              Turn messy spreadsheets into clean, useful data.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-[#d9eee6]">
              Sign up, paste a Google Sheet link or upload a file, and let SheetKrova do the heavy lifting — with you in control.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/signup" className="inline-flex items-center rounded-xl bg-white px-6 py-3 text-sm font-bold text-[#1a5f4a] shadow-sm hover:bg-[#f2faf7] hover:-translate-y-0.5">
                Sign up free
              </Link>
              <Link href="/login" className="inline-flex items-center rounded-xl border border-[#7fb8a2] px-6 py-3 text-sm font-semibold text-white hover:bg-white/10">
                Log in
              </Link>
            </div>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
