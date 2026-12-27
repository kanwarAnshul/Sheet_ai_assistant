import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

const features = [
  {
    title: "Clean messy data",
    desc: "Fix blanks, trim spaces, standardize formats, and remove duplicates with a plain-English instruction.",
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
    desc: "Every AI action is shown as a diff. Nothing touches your real file until you approve it.",
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M9 12l2 2 4-5" strokeLinecap="round" strokeLinejoin="round" /><path d="M12 3l7 3v5c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" />
      </svg>
    ),
  },
  {
    title: "Version history",
    desc: "Every save creates a new version. Go back to any previous state whenever you need.",
    icon: (
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 7v5h5" strokeLinecap="round" /><path d="M20 12a8 8 0 10-2.3 5.7" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: "Built for real files",
    desc: "Upload XLSX/CSV files, preview sheets, run tasks, and export results your team can use.",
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
    prompt: '"Remove duplicate rows, fill missing City with Unknown, and trim extra spaces."',
    image: "https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80",
    alt: "Clean data dashboard on screen",
  },
  {
    tag: "Transformation",
    title: "Split names and standardize phone numbers",
    prompt: '"Split Full Name into First and Last name, and format Phone as +91-XXXXX-XXXXX."',
    image: "https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=1200&q=80",
    alt: "Analytics and spreadsheet workflow",
  },
  {
    tag: "Analysis",
    title: "Summarize sales by region and month",
    prompt: '"Show total sales by Region for each Month and highlight the top region."',
    image: "https://images.unsplash.com/photo-1520607162513-77705c0f0d4a?auto=format&fit=crop&w=1200&q=80",
    alt: "Team reviewing business data",
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#f6fbf8]">
      <SiteHeader />

      {/* Hero */}
      <section className="soft-grid relative overflow-hidden border-b border-[#dbeae3]">
        <div className="absolute -top-24 right-0 h-72 w-72 rounded-full bg-[#dcede4] blur-3xl" />
        <div className="absolute bottom-0 left-10 h-56 w-56 rounded-full bg-[#e7f3ee] blur-3xl" />
        <div className="container-page relative grid items-center gap-12 py-16 lg:grid-cols-2 lg:py-24">
          <div>
            <span className="badge">AI spreadsheet assistant for real work</span>
            <h1 className="mt-6 max-w-xl text-4xl font-semibold leading-tight tracking-tight text-[#16322a] sm:text-5xl">
              Make spreadsheets work for you,
              <span className="text-[#1f8f6a]"> not the other way around.</span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-7 text-[#567268] sm:text-lg">
              SheetAgent cleans, transforms, and analyzes your Excel and CSV files from simple instructions.
              Every change is previewed first, so you stay in control of your data.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/signup" className="btn-primary">
                Get started free
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 12h14m-6-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </Link>
              <a href="#how-it-works" className="btn-secondary">See how it works</a>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#5f7b72]">
              <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-[#1f8f6a]" />No formulas required</span>
              <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-[#1f8f6a]" />Review before apply</span>
              <span className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-[#1f8f6a]" />XLSX & CSV support</span>
            </div>
          </div>

          {/* Product mock */}
          <div className="relative">
            <div className="card overflow-hidden p-2 sm:p-3">
              <div className="rounded-xl border border-[#dbe8e2] bg-[#fbfefd]">
                <div className="flex items-center justify-between border-b border-[#e3ece8] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#f2b6b6]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#f2d7a6]" />
                    <span className="h-2.5 w-2.5 rounded-full bg-[#b9dfc9]" />
                    <span className="ml-3 text-xs font-medium text-[#6a857c]">sales_report.xlsx</span>
                  </div>
                  <span className="rounded-full bg-[#edf8f3] px-2.5 py-1 text-[11px] font-semibold text-[#2b7f64]">Preview ready</span>
                </div>
                <div className="grid gap-0 lg:grid-cols-5">
                  <div className="overflow-hidden border-b border-[#e6eeea] lg:col-span-3 lg:border-b-0 lg:border-r">
                    <table className="w-full text-left text-[11px] sm:text-xs">
                      <thead className="bg-[#f3f8f6] text-[#5c766d]">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Name</th>
                          <th className="px-3 py-2 font-semibold">Region</th>
                          <th className="px-3 py-2 font-semibold">Sales</th>
                          <th className="px-3 py-2 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="text-[#2f4a42]">
                        {[
                          ["Asha Patel", "West", "₹24,500", "Paid"],
                          ["Rohan Mehta", "North", "₹18,200", "Pending"],
                          ["Sara Khan", "South", "₹31,000", "Paid"],
                          ["Vikram Rao", "East", "₹12,750", "Paid"],
                          ["Neha Singh", "West", "₹27,400", "Pending"],
                        ].map((r, i) => (
                          <tr key={i} className="border-t border-[#edf2ef]">
                            <td className="px-3 py-2">{r[0]}</td>
                            <td className="px-3 py-2">{r[1]}</td>
                            <td className="px-3 py-2 font-medium text-[#1f6f56]">{r[2]}</td>
                            <td className="px-3 py-2">
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${r[3] === "Paid" ? "bg-[#eaf7f1] text-[#248060]" : "bg-[#fff6e6] text-[#a0681f]"}`}>{r[3]}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="p-4 lg:col-span-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#6b877d]">AI task</p>
                    <div className="mt-2 rounded-xl bg-[#f3f8f6] p-3 text-xs leading-5 text-[#3f5e55]">
                      "Remove duplicates, format Sales as currency, and highlight pending payments."
                    </div>
                    <div className="mt-4 space-y-2">
                      {["Removed 3 duplicate rows", "Formatted Sales column", "Flagged 2 pending payments"].map((t) => (
                        <div key={t} className="flex items-start gap-2 text-[11px] text-[#446258]">
                          <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#dff1e9] text-[#1f8f6a]">
                            <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12l4 4 10-9" strokeLinecap="round" strokeLinejoin="round"/></svg>
                          </span>
                          <span>{t}</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4 rounded-lg bg-[#1f8f6a] px-3 py-2 text-center text-[11px] font-semibold text-white">Review &amp; apply changes</div>
                  </div>
                </div>
              </div>
            </div>
            <p className="mt-3 text-center text-xs text-[#7a948b]">A clear preview of what the AI will change — before it changes anything.</p>
          </div>
        </div>
      </section>
      {/* Trust strip */}
      <section className="border-b border-[#dbeae3] bg-white">
        <div className="container-page grid gap-6 py-8 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { k: "10x faster", v: "than manual spreadsheet cleanup" },
            { k: "Human-in-the-loop", v: "you approve every change" },
            { k: "XLSX & CSV", v: "works with the files you already use" },
            { k: "Private by design", v: "your data stays in your workspace" },
          ].map((s) => (
            <div key={s.k} className="flex items-start gap-3">
              <span className="mt-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#e9f6f1] text-[#1f8f6a]">
                <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12l4 4 10-9" strokeLinecap="round" strokeLinejoin="round"/></svg>
              </span>
              <div>
                <p className="text-sm font-semibold text-[#16322a]">{s.k}</p>
                <p className="text-sm text-[#678278]">{s.v}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="container-page py-20">
        <div className="mx-auto max-w-2xl text-center">
          <p className="section-label">Features</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#16322a] sm:text-4xl">Everything you need to handle spreadsheets</h2>
          <p className="mt-4 text-base leading-7 text-[#567268]">From quick cleanup to real analysis, SheetAgent handles the tedious work so you can focus on decisions.</p>
        </div>
        <div className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div key={f.title} className="card p-6">
              <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#ebf7f2] text-[#1f8f6a]">{f.icon}</div>
              <h3 className="mt-4 text-lg font-semibold text-[#16322a]">{f.title}</h3>
              <p className="mt-2 text-sm leading-6 text-[#5f7b72]">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="border-y border-[#dbeae3] bg-white py-20">
        <div className="container-page">
          <div className="grid gap-12 lg:grid-cols-2 lg:items-center">
            <div>
              <p className="section-label">How it works</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#16322a] sm:text-4xl">Three steps. Zero guesswork.</h2>
              <p className="mt-4 text-base leading-7 text-[#567268]">Upload a file, describe what you need, and review the result before it’s saved.</p>
              <div className="mt-8 space-y-5">
                {[
                  { n: "01", t: "Upload your spreadsheet", d: "Drop in an XLSX or CSV file. SheetAgent previews your data instantly." },
                  { n: "02", t: "Describe the task", d: "Tell the AI what to do in plain English — clean, transform, or analyze." },
                  { n: "03", t: "Review and apply", d: "See exactly what changed, then approve to save a new version safely." },
                ].map((s) => (
                  <div key={s.n} className="flex gap-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eaf6f1] text-sm font-bold text-[#1f8f6a]">{s.n}</span>
                    <div>
                      <p className="font-semibold text-[#16322a]">{s.t}</p>
                      <p className="mt-1 text-sm leading-6 text-[#5f7b72]">{s.d}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="card overflow-hidden p-3">
              <div className="rounded-xl bg-[#f4f9f7] p-5">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#6a857c]">Live task flow</p>
                <div className="mt-4 space-y-3">
                  <div className="rounded-xl border border-[#dce9e4] bg-white p-4">
                    <p className="text-xs font-medium text-[#6a857c]">You</p>
                    <p className="mt-1 text-sm text-[#2f4a42]">"Clean this sheet: remove duplicates, fix dates to DD/MM/YYYY, and fill empty emails with N/A."</p>
                  </div>
                  <div className="flex justify-center"><span className="rounded-full bg-[#e9f6f1] px-3 py-1 text-[11px] font-semibold text-[#2b7f64]">Agent plans &amp; runs</span></div>
                  <div className="rounded-xl border border-[#cfe5d8] bg-[#f7fcfa] p-4">
                    <p className="text-xs font-medium text-[#2b7f64]">SheetAgent</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-[#3f5e55]">
                      <li className="flex gap-2"><span className="text-[#1f8f6a]">✓</span>4 duplicate rows removed</li>
                      <li className="flex gap-2"><span className="text-[#1f8f6a]">✓</span>18 dates standardized</li>
                      <li className="flex gap-2"><span className="text-[#1f8f6a]">✓</span>7 empty emails filled with "N/A"</li>
                    </ul>
                    <div className="mt-4 flex gap-2">
                      <span className="rounded-lg bg-[#1f8f6a] px-3 py-1.5 text-xs font-semibold text-white">Apply changes</span>
                      <span className="rounded-lg border border-[#d5e5dd] px-3 py-1.5 text-xs font-semibold text-[#567268]">Review diff</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Examples */}
      <section id="examples" className="container-page py-20">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="section-label">Example tasks</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#16322a] sm:text-4xl">Built for the work you actually do</h2>
            <p className="mt-4 text-base leading-7 text-[#567268]">Real spreadsheet jobs, described in plain English. No formulas, no macros, no stress.</p>
          </div>
          <Link href="/signup" className="btn-secondary w-fit">Try with your file</Link>
        </div>
        <div className="mt-10 grid gap-6 lg:grid-cols-3">
          {examples.map((ex) => (
            <article key={ex.title} className="card overflow-hidden">
              <div className="aspect-[4/3] overflow-hidden bg-[#e9f1ed]">
                <img src={ex.image} alt={ex.alt} className="h-full w-full object-cover transition duration-300 hover:scale-[1.02]" loading="lazy" />
              </div>
              <div className="p-5">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#2f8a69]">{ex.tag}</span>
                <h3 className="mt-2 text-lg font-semibold text-[#16322a]">{ex.title}</h3>
                <p className="mt-3 rounded-xl bg-[#f4f9f7] p-3 text-sm leading-6 text-[#567268]">{ex.prompt}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Demo video */}
      <section className="border-y border-[#dbeae3] bg-[#f2f8f5] py-20">
        <div className="container-page grid gap-10 lg:grid-cols-2 lg:items-center">
          <div>
            <p className="section-label">Product demo</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#16322a] sm:text-4xl">See the workflow in action</h2>
            <p className="mt-4 text-base leading-7 text-[#567268]">
              Watch how SheetAgent turns a plain instruction into a safe, reviewable spreadsheet change. Upload, ask, review, apply — that’s it.
            </p>
            <ul className="mt-6 space-y-3 text-sm text-[#446258]">
              {["Upload your own XLSX/CSV file", "Ask for cleaning, transforms, or analysis", "Preview every change before saving", "Export the finished file when ready"].map((t) => (
                <li key={t} className="flex items-center gap-3">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#dff1e9] text-[#1f8f6a]">
                    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12l4 4 10-9" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="card overflow-hidden p-2">
            <div className="overflow-hidden rounded-xl bg-[#16322a]">
              <video className="aspect-video w-full object-cover" controls preload="metadata" poster="https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=80">
                <source src="https://videos.pexels.com/video-files/3129671/3129671-sd_960_540_30fps.mp4" type="video/mp4" />
                Your browser does not support the video tag.
              </video>
            </div>
            <div className="flex items-center justify-between gap-4 px-2 py-3">
              <p className="text-sm font-medium text-[#16322a]">SheetAgent workspace walkthrough</p>
              <span className="text-xs text-[#7a948b]">Demo preview</span>
            </div>
          </div>
        </div>
      </section>

      {/* Security */}
      <section id="security" className="container-page py-20">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
          <div className="card p-8">
            <p className="section-label">Trust &amp; safety</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-[#16322a]">Your data, your rules.</h2>
            <p className="mt-4 text-base leading-7 text-[#567268]">SheetAgent is designed for real business data. The AI suggests changes, but you decide what gets applied.</p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {[
                { t: "Approval-first", d: "No silent edits. Review the diff before saving." },
                { t: "Versioned changes", d: "Every apply creates a new version you can restore." },
                { t: "Access control", d: "Authenticated workspace with role-based admin tools." },
                { t: "Safe processing", d: "Validation, limits, and guarded execution on every run." },
              ].map((i) => (
                <div key={i.t} className="rounded-xl border border-[#e1ece7] bg-[#f8fcfa] p-4">
                  <p className="font-semibold text-[#16322a]">{i.t}</p>
                  <p className="mt-1 text-sm leading-6 text-[#5f7b72]">{i.d}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="lg:pl-6">
            <p className="section-label">Why teams choose SheetAgent</p>
            <h3 className="mt-3 text-2xl font-semibold tracking-tight text-[#16322a] sm:text-3xl">The speed of AI, with the control of a spreadsheet.</h3>
            <div className="mt-6 space-y-4">
              {[
                "Stop wasting hours on repetitive cleanup and formatting.",
                "Avoid formula errors by describing the outcome you want.",
                "Keep an auditable trail of what changed and when.",
                "Work comfortably — the interface is simple, calm, and clear.",
              ].map((t) => (
                <div key={t} className="flex gap-3 text-sm leading-6 text-[#446258]">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#1f8f6a] text-white">
                    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12l4 4 10-9" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  </span>
                  <span>{t}</span>
                </div>
              ))}
            </div>
            <div className="mt-8">
              <Link href="/signup" className="btn-primary">Create your free account</Link>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-4 pb-20 sm:px-6">
        <div className="container-page overflow-hidden rounded-3xl bg-[#1f6f56] px-6 py-12 text-center text-white shadow-[0_20px_50px_rgba(31,111,86,0.2)] sm:px-10">
          <p className="text-sm font-semibold uppercase tracking-[0.14em] text-[#cfeade]">Ready to get started?</p>
          <h2 className="mx-auto mt-3 max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">Turn messy spreadsheets into clean, useful data.</h2>
          <p className="mx-auto mt-4 max-w-xl text-base leading-7 text-[#d9eee6]">Sign up, upload a file, and let SheetAgent do the heavy lifting — with you in control.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/signup" className="inline-flex items-center rounded-xl bg-white px-5 py-3 text-sm font-semibold text-[#1a5f4a] hover:bg-[#f2faf7]">Sign up free</Link>
            <Link href="/login" className="inline-flex items-center rounded-xl border border-[#7fb8a2] px-5 py-3 text-sm font-semibold text-white hover:bg-[#2a7d63]">Log in</Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}