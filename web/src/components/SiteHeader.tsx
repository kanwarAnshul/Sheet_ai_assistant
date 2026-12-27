import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-[#dbeae3] bg-white/90 backdrop-blur">
      <div className="container-page flex h-16 items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#1f8f6a] text-sm font-bold text-white shadow-sm">
            SA
          </span>
          <span className="text-lg font-semibold tracking-tight text-[#16322a]">
            Sheet<span className="text-[#1f8f6a]">Agent</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-7 text-sm font-medium text-[#567268] md:flex">
          <a href="#features" className="hover:text-[#16322a]">Features</a>
          <a href="#how-it-works" className="hover:text-[#16322a]">How it works</a>
          <a href="#examples" className="hover:text-[#16322a]">Examples</a>
          <a href="#security" className="hover:text-[#16322a]">Security</a>
        </nav>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            href="/login"
            className="rounded-xl px-3 py-2 text-sm font-semibold text-[#2f5f52] hover:bg-[#eef7f2] hover:text-[#16322a]"
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className="inline-flex items-center rounded-xl bg-[#1f8f6a] px-4 py-2 text-sm font-semibold text-white hover:bg-[#167557]"
          >
            Sign up free
          </Link>
        </div>
      </div>
    </header>
  );
}