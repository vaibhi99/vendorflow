"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { IconArrowRight, IconFlask, IconLoader, IconPlay, IconTrash } from "@/components/icons";
import { Card, ErrorBanner, LoadingBlock, PageHeader, RecommendationBadge, useToast } from "@/components/ui";
import { api, type NewCase } from "@/lib/api";
import { caseRef } from "@/lib/domain";
import { useResource } from "@/lib/hooks";

const EMPTY: NewCase = { vendor_name: "", country: "IN", registration_number: "", gstin: "", bank_account_holder: "", contact_email: "" };
const SAMPLE: NewCase = {
  vendor_name: "Aster Technologies Private Limited",
  country: "IN",
  registration_number: "U72200HR2020PTC085412",
  gstin: "06AAKCA4821M1ZI",
  bank_account_holder: "Aster Technologies Pvt Ltd",
  contact_email: "accounts@aster-tech.example",
};

const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const CIN_SHAPE = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;

export function NewCaseView({ initialTab }: { initialTab: "manual" | "demo" }) {
  const [tab, setTab] = useState(initialTab);
  return (
    <div className="page narrow">
      <PageHeader
        back={{ href: "/cases", label: "Vendor cases" }}
        title="New submission"
        description="Enter a vendor's application, then attach documents and run the assessment. Or launch a prepared scenario to watch the whole workflow end to end."
      />
      <div className="segmented" role="tablist" aria-label="Submission type">
        <button role="tab" aria-selected={tab === "manual"} className={tab === "manual" ? "on" : ""} onClick={() => setTab("manual")}>Manual entry</button>
        <button role="tab" aria-selected={tab === "demo"} className={tab === "demo" ? "on" : ""} onClick={() => setTab("demo")}><IconFlask size={14} />Demo scenarios</button>
      </div>
      {tab === "manual" ? <ManualForm /> : <ScenarioLauncher />}
    </div>
  );
}

function ManualForm() {
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<NewCase>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof NewCase) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const gstin = form.gstin.replaceAll(" ", "").toUpperCase();
  const cin = form.registration_number.replaceAll(" ", "").toUpperCase();
  const gstinHint = gstin && !GSTIN_SHAPE.test(gstin) ? "Doesn't look like a 15-character GSTIN. You can still submit; the check will flag it." : null;
  const cinHint = cin && !CIN_SHAPE.test(cin) ? "Doesn't look like a 21-character CIN. You can still submit; the check will flag it." : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const created = await api.createCase(form);
      toast("good", `Created ${caseRef(created.id)}. Attach documents next.`);
      router.push(`/cases/${created.id}?tab=documents`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the case");
      setBusy(false);
    }
  }

  return (
    <Card title="Vendor application" subtitle="What the vendor declared on the onboarding form. Documents are checked against these values."
      actions={<button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm(SAMPLE)}>Fill sample data</button>}>
      <form className="form" onSubmit={submit}>
        {error && <ErrorBanner message={error} />}
        <div className="formGrid">
          <label className="field span-2">
            <span>Legal company name <em>*</em></span>
            <input value={form.vendor_name} onChange={set("vendor_name")} required minLength={2} placeholder="e.g. Aster Technologies Private Limited" />
          </label>
          <label className="field">
            <span>Country</span>
            <select value={form.country} onChange={set("country")}>
              <option value="IN">India</option>
            </select>
            <small>Only the India policy pack is configured in this prototype.</small>
          </label>
          <label className="field">
            <span>Contact email</span>
            <input type="email" value={form.contact_email} onChange={set("contact_email")} placeholder="accounts@vendor.example" />
          </label>
          <label className="field">
            <span>Company registration number (CIN)</span>
            <input className="mono" value={form.registration_number} onChange={set("registration_number")} placeholder="U72200HR2020PTC085412" />
            {cinHint ? <small className="hintWarn">{cinHint}</small> : <small>21 characters, printed on the incorporation certificate.</small>}
          </label>
          <label className="field">
            <span>GSTIN</span>
            <input className="mono" value={form.gstin} onChange={set("gstin")} placeholder="06AAKCA4821M1ZI" />
            {gstinHint ? <small className="hintWarn">{gstinHint}</small> : <small>15 characters, printed on the GST certificate.</small>}
          </label>
          <label className="field span-2">
            <span>Bank account holder name</span>
            <input value={form.bank_account_holder} onChange={set("bank_account_holder")} placeholder="As printed on the bank letter or cancelled cheque" />
          </label>
        </div>
        <div className="formFooter">
          <p className="muted small">Nothing is approved automatically. A reviewer signs off every case.</p>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? <IconLoader size={15} /> : null}Create case <IconArrowRight size={15} />
          </button>
        </div>
      </form>
    </Card>
  );
}

function ScenarioLauncher() {
  const router = useRouter();
  const toast = useToast();
  const scenarios = useResource("scenarios", api.scenarios);
  const [launching, setLaunching] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  async function launch(key: string) {
    setLaunching(key);
    try {
      const created = await api.launchScenario(key);
      router.push(`/cases/${created.id}`);
    } catch (e) {
      toast("critical", e instanceof Error ? e.message : "Could not launch scenario");
      setLaunching(null);
    }
  }

  async function reset() {
    try {
      await api.resetDemo();
      toast("good", "Demo data cleared.");
      setConfirmReset(false);
    } catch (e) {
      toast("critical", e instanceof Error ? e.message : "Reset failed");
    }
  }

  return (
    <>
      <p className="lead">
        Each scenario creates a fictional company, renders its documents as real PDFs and pushes them through the same upload,
        extraction and rule pipeline as a manual submission. You land on the live run view.
      </p>
      {scenarios.error && <ErrorBanner message={scenarios.error} onRetry={scenarios.reload} />}
      {!scenarios.data && !scenarios.error && <Card><LoadingBlock /></Card>}
      <div className="scenarioGrid">
        {scenarios.data?.map((s, i) => (
          <article key={s.key} className="scenario">
            <header>
              <span className="scenarioNum">{i === 0 ? "Happy path" : `Edge case ${i}`}</span>
              <RecommendationBadge value={s.expected} />
            </header>
            <h3>{s.title}</h3>
            <p className="scenarioVendor">{s.vendor_name}</p>
            <p>{s.summary}</p>
            <p className="scenarioTests"><strong>Shows:</strong> {s.tests}</p>
            <button className="btn btn-secondary" disabled={launching !== null} onClick={() => void launch(s.key)}>
              {launching === s.key ? <><IconLoader size={14} />Launching…</> : <><IconPlay size={13} />Run scenario</>}
            </button>
          </article>
        ))}
      </div>
      {scenarios.data && (
        <div className="dangerZone">
          <div>
            <strong>Reset demo data</strong>
            <p className="muted small">Deletes every case and uploaded file so you can start the walkthrough from a clean slate.</p>
          </div>
          {confirmReset ? (
            <div className="row gap-sm">
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmReset(false)}>Cancel</button>
              <button className="btn btn-danger btn-sm" onClick={() => void reset()}><IconTrash size={14} />Delete everything</button>
            </div>
          ) : (
            <button className="btn btn-secondary btn-sm" onClick={() => setConfirmReset(true)}>Reset…</button>
          )}
        </div>
      )}
    </>
  );
}
