"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { IconInbox, IconPlus, IconSearch } from "@/components/icons";
import { EmptyState, ErrorBanner, LoadingBlock, PageHeader, QueueBadge, RecommendationBadge, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { caseRef, formatDate, lastActivity, openFindings, QUEUE_META, queueOf, relativeTime, requiredDocsPresent, type Queue } from "@/lib/domain";
import { useNow, useResource } from "@/lib/hooks";

const FILTERS: (Queue | "all" | "open")[] = ["all", "open", "review", "ready", "blocked", "not_assessed", "approved", "rejected"];
const FILTER_LABEL: Record<string, string> = { all: "All", open: "Open" };

export function CasesView({ initialQueue }: { initialQueue: string }) {
  const router = useRouter();
  const now = useNow();
  const cases = useResource("cases", api.cases, (data) => (data?.some((c) => c.processing_state === "QUEUED" || c.processing_state === "RUNNING") ? 1500 : 10000));
  const [filter, setFilter] = useState<string>(FILTERS.includes(initialQueue as Queue) || initialQueue in QUEUE_META ? initialQueue : "all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: 0, open: 0 };
    (cases.data ?? []).forEach((c) => {
      const q = queueOf(c);
      map.all += 1;
      if (c.status === "PENDING") map.open += 1;
      map[q] = (map[q] ?? 0) + 1;
    });
    return map;
  }, [cases.data]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (cases.data ?? []).filter((c) => {
      const bucket = queueOf(c);
      const matchesFilter = filter === "all" || (filter === "open" ? c.status === "PENDING" : bucket === filter);
      const matchesQuery = !q || [c.vendor_name, caseRef(c.id), c.gstin ?? "", c.registration_number ?? "", c.contact_email ?? ""]
        .some((v) => v.toLowerCase().includes(q));
      return matchesFilter && matchesQuery;
    });
  }, [cases.data, filter, query]);

  const visibleFilters = FILTERS.filter((f) => f === "all" || f === "open" || (counts[f] ?? 0) > 0 || f === filter);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Work queue"
        title="Vendor cases"
        description="Search, filter and open any submission. Rows refresh automatically while assessments run."
        actions={<Link href="/cases/new" className="btn btn-primary"><IconPlus size={15} />New submission</Link>}
      />
      {cases.error && <ErrorBanner message={cases.error} onRetry={cases.reload} />}
      <div className="toolbar">
        <div className="chips" role="tablist" aria-label="Filter by stage">
          {visibleFilters.map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} className={`chip ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
              {FILTER_LABEL[f] ?? QUEUE_META[f as Queue].label}
              <span className="chipCount">{counts[f] ?? 0}</span>
            </button>
          ))}
        </div>
        <label className="search">
          <IconSearch size={15} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search vendor, case, GSTIN, CIN…" aria-label="Search cases" />
        </label>
      </div>

      <section className="card">
        {!cases.data ? <div className="pad"><LoadingBlock rows={6} /></div> : rows.length === 0 ? (
          <EmptyState
            icon={<IconInbox size={22} />}
            title={cases.data.length ? "No cases match" : "No submissions yet"}
            action={cases.data.length ? <button className="btn btn-secondary btn-sm" onClick={() => { setFilter("all"); setQuery(""); }}>Clear filters</button>
              : <Link href="/cases/new" className="btn btn-primary btn-sm">Create the first submission</Link>}
          >
            {cases.data.length ? "Try a different filter or search term." : "Create a submission manually or launch a demo scenario."}
          </EmptyState>
        ) : (
          <div className="tableScroll">
            <table className="dataTable">
              <thead>
                <tr>
                  <th>Vendor</th><th>Stage</th><th>Recommendation</th><th>Status</th>
                  <th className="num">Docs</th><th className="num">Open items</th><th>Submitted</th><th>Last activity</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const docs = requiredDocsPresent(c);
                  const open = openFindings(c.validations);
                  const blocking = open.filter((v) => v.outcome === "FAIL").length;
                  return (
                    <tr key={c.id} className="rowLink" onClick={() => router.push(`/cases/${c.id}`)}>
                      <td>
                        <Link href={`/cases/${c.id}`} className="cellLink" onClick={(e) => e.stopPropagation()}>
                          <strong>{c.vendor_name}</strong>
                          <span className="sub mono">{caseRef(c.id)}{c.gstin ? ` · ${c.gstin}` : ""}</span>
                        </Link>
                      </td>
                      <td><QueueBadge queue={queueOf(c)} /></td>
                      <td><RecommendationBadge value={c.recommendation} /></td>
                      <td><StatusBadge status={c.status} /></td>
                      <td className={`num ${docs.have < docs.total ? "textSerious" : ""}`}>{docs.have}/{docs.total}</td>
                      <td className="num">{c.recommendation ? <>{open.length}{blocking > 0 && <span className="sub inline"> · {blocking} blocking</span>}</> : "–"}</td>
                      <td className="nowrap muted">{formatDate(c.created_at)}</td>
                      <td className="nowrap muted">{relativeTime(lastActivity(c), now)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {cases.data && rows.length > 0 && <p className="tableFoot">Showing {rows.length} of {cases.data.length} cases</p>}
    </div>
  );
}
