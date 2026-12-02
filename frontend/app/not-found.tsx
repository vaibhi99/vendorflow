import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page">
      <section className="card">
        <div className="emptyState">
          <p className="emptyTitle">Page not found</p>
          <p className="emptyText">The page you are looking for does not exist.</p>
          <div className="emptyAction"><Link href="/" className="btn btn-primary btn-sm">Go to dashboard</Link></div>
        </div>
      </section>
    </div>
  );
}
