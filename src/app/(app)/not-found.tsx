import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-lg border border-border bg-surface p-6 text-center">
      <h1 className="text-base font-semibold">Nothing here</h1>
      <p className="mt-1 text-sm text-muted">That page doesn&apos;t exist, or the run belongs to a sandbox that has expired.</p>
      <Link href="/" className="mt-4 inline-flex h-8 items-center rounded-md bg-accent px-3 text-sm font-medium text-white">
        Back to the live view
      </Link>
    </div>
  );
}
