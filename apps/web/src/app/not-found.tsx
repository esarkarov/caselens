import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-16">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-sm text-slate-700">There is nothing at this address.</p>
      <p>
        <Link className="text-sm font-medium underline" href="/">
          Go to the home page
        </Link>
      </p>
    </main>
  );
}
