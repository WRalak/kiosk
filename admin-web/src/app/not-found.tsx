export default function NotFound() {
  return (
    <main className="mx-auto max-w-md px-6 py-24 text-center">
      <h1>We can’t find that</h1>
      <p className="mt-2 mb-6 text-muted">It may have been removed, or the address is wrong.</p>
      <a className="btn btn-navy" href="/">
        Back to the start
      </a>
    </main>
  );
}
