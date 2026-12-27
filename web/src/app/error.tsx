"use client";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-xl border border-[#dbeae3] bg-white p-8 text-center shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight text-[#16322a]">
          Something went wrong
        </h1>
        <p className="mt-2 text-sm text-[#567268]">
          {error.message || "An unexpected error occurred. Please try again."}
        </p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 rounded-xl bg-[#1f8f6a] px-4 py-2 text-sm font-medium text-white hover:bg-[#167557]"
        >
          Try again
        </button>
      </div>
    </main>
  );
}
