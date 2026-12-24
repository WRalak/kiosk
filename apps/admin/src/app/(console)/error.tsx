'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="card mx-auto mt-16 max-w-md text-center" role="alert">
      <h1>This page didn’t load</h1>
      <p className="mt-2 mb-5 text-muted">KIOSK may be unreachable for a moment. Nothing was changed.</p>
      <button className="btn btn-navy" onClick={reset}>
        Try again
      </button>
    </div>
  );
}
