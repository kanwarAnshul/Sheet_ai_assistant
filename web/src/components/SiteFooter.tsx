import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-[#dbeae3] bg-[#f2f8f5]">
      <div className="container-page py-14">
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-5">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f8f6a] text-white shadow-[0_4px_12px_rgba(31,143,106,0.25)]">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
                  <path d="M3.5 9.5h17M9.5 9.5V20M15 9.5V20" />
                </svg>
              </span>
              <span className="text-lg font-bold tracking-tight text-[#16322a]">
                Sheet<span className="text-[#1f8f6a]">Agent</span>
              </span>
            </Link>
            <p className="mt-4 max-w-sm text-sm leading-7 text-[#567268]">
              Clean, transform, and analyze spreadsheets with an AI assistant that shows every change before it touches your data.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <span className="rounded-full border border-[#cfe6da] bg-white px-3 py-1 text-xs font-medium text-[#2f7b60]">XLSX &amp; CSV</span>
              <span className="rounded-full border border-[#cfe6da] bg-white px-3 py-1 text-xs font-medium text-[#2f7b60]">Human approval</span>
              <span className="rounded-full border border-[#cfe6da] bg-white px-3 py-1 text-xs font-medium text-[#2f7b60]">Version history</span>
            </div>
          </div>

          <div className="md:col-span-2">
            <p className="text-sm font-semibold text-[#16322a]">Product</p>
            <ul className="mt-4 space-y-3 text-sm text-[#567268]">
              <li><a href="#features" className="hover:text-[#1f8f6a]">Features</a></li>
              <li><a href="#how-it-works" className="hover:text-[#1f8f6a]">How it works</a></li>
              <li><a href="#examples" className="hover:text-[#1f8f6a]">Example tasks</a></li>
              <li><a href="#security" className="hover:text-[#1f8f6a]">Security</a></li>
            </ul>
          </div>

          <div className="md:col-span-2">
            <p className="text-sm font-semibold text-[#16322a]">Account</p>
            <ul className="mt-4 space-y-3 text-sm text-[#567268]">
              <li><Link href="/login" className="hover:text-[#1f8f6a]">Log in</Link></li>
              <li><Link href="/signup" className="hover:text-[#1f8f6a]">Create account</Link></li>
              <li><Link href="/files" className="hover:text-[#1f8f6a]">Open workspace</Link></li>
            </ul>
          </div>

          <div className="md:col-span-3">
            <p className="text-sm font-semibold text-[#16322a]">Why SheetAgent</p>
            <p className="mt-4 text-sm leading-7 text-[#567268]">
              Built for teams that want the speed of AI without giving up accuracy, visibility, or control over their spreadsheets.
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-3 border-t border-[#dceae3] pt-6 text-xs text-[#7a948b] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} SheetAgent. All rights reserved.</p>
          <p>Private by default · Human-in-the-loop AI</p>
        </div>
      </div>
    </footer>
  );
}
