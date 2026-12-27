import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="border-t border-[#dbeae3] bg-white">
      <div className="container-page py-12">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="md:col-span-2">
            <div className="flex items-center gap-2.5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f8f6a] text-sm font-bold text-white">SA</span>
              <span className="text-lg font-semibold text-[#16322a]">Sheet<span className="text-[#1f8f6a]">Agent</span></span>
            </div>
            <p className="mt-4 max-w-md text-sm leading-6 text-[#567268]">
              An AI spreadsheet assistant that cleans, transforms, and analyzes your data — while keeping every change reviewable and under your control.
            </p>
            <p className="mt-4 text-xs text-[#7a948b]">Built for teams that care about accuracy and data safety.</p>
          </div>

          <div>
            <p className="text-sm font-semibold text-[#16322a]">Product</p>
            <ul className="mt-4 space-y-2.5 text-sm text-[#567268]">
              <li><a href="#features" className="hover:text-[#1f8f6a]">Features</a></li>
              <li><a href="#how-it-works" className="hover:text-[#1f8f6a]">How it works</a></li>
              <li><a href="#examples" className="hover:text-[#1f8f6a]">Example tasks</a></li>
              <li><a href="#security" className="hover:text-[#1f8f6a]">Security</a></li>
            </ul>
          </div>

          <div>
            <p className="text-sm font-semibold text-[#16322a]">Account</p>
            <ul className="mt-4 space-y-2.5 text-sm text-[#567268]">
              <li><Link href="/login" className="hover:text-[#1f8f6a]">Log in</Link></li>
              <li><Link href="/signup" className="hover:text-[#1f8f6a]">Create account</Link></li>
              <li><Link href="/files" className="hover:text-[#1f8f6a]">Open workspace</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-[#e3ece8] pt-6 text-xs text-[#7a948b] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} SheetAgent. All rights reserved.</p>
          <p>Private by default · Human-in-the-loop AI</p>
        </div>
      </div>
    </footer>
  );
}