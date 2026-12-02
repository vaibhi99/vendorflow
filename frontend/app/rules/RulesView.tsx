"use client";

import { IconArrowRight, IconCheck, IconShield, IconSparkle, IconUser } from "@/components/icons";
import { Card, ErrorBanner, LoadingBlock, PageHeader, SeverityTag } from "@/components/ui";
import { api, type Rule } from "@/lib/api";
import { useResource } from "@/lib/hooks";

const FLOW = [
  { icon: <IconSparkle size={18} />, title: "AI reads", text: "Extracts names and IDs from each document, with the verbatim text it relied on. It never decides." },
  { icon: <IconShield size={18} />, title: "Rules check", text: "Deterministic, versioned checks compare the form with every document and with past vendors." },
  { icon: <IconCheck size={18} />, title: "System recommends", text: "Blocking failure → ask the vendor. Any flag → manual review. Otherwise → recommend approval." },
  { icon: <IconUser size={18} />, title: "Person decides", text: "Only a named reviewer can approve or reject, always with a written reason kept in the audit trail." },
];

export function RulesView() {
  const rules = useResource("rules", api.rules);
  const grouped = new Map<string, Rule[]>();
  (rules.data ?? []).forEach((r) => grouped.set(r.category, [...(grouped.get(r.category) ?? []), r]));

  return (
    <div className="page">
      <PageHeader
        eyebrow="Policy pack · India v1"
        title="Rules & policy"
        description="How a vendor goes from submission to decision, and every check the system runs on the way."
      />
      <section className="flow" aria-label="Decision model">
        {FLOW.map((step, i) => (
          <div key={step.title} className="flowStep">
            <span className="flowIcon">{step.icon}</span>
            <div>
              <strong>{step.title}</strong>
              <p>{step.text}</p>
            </div>
            {i < FLOW.length - 1 && <IconArrowRight size={16} className="flowArrow" />}
          </div>
        ))}
      </section>

      <div className="legendRow">
        <span><SeverityTag severity="BLOCKING" /> the vendor must correct something; approval is locked</span>
        <span><SeverityTag severity="REVIEW" /> a reviewer must look before approving</span>
        <span className="pill">Internal</span><span>never disclosed in vendor follow-ups</span>
      </div>

      {rules.error && <ErrorBanner message={rules.error} onRetry={rules.reload} />}
      {!rules.data && !rules.error && <Card><LoadingBlock rows={8} /></Card>}
      {[...grouped.entries()].map(([category, items]) => (
        <Card key={category} title={category} flush>
          <table className="dataTable rulesTable">
            <thead><tr><th>Rule</th><th>What is checked</th><th>Why it matters</th><th>On failure</th></tr></thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.rule_id} id={r.rule_id}>
                  <td className="nowrap"><span className="mono ruleId">{r.rule_id}</span><strong className="block">{r.title}</strong></td>
                  <td>{r.description}</td>
                  <td className="muted">{r.rationale}</td>
                  <td className="nowrap">
                    <SeverityTag severity={r.severity} />
                    {!r.vendor_facing && <span className="pill">Internal</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ))}
      <p className="tableFoot">
        A GSTIN or CIN that passes these checks is well-formed and internally consistent. That is not proof it is registered:
        live registry, GST portal and bank-ownership lookups are not connected in this prototype, and every case says so.
      </p>
    </div>
  );
}
