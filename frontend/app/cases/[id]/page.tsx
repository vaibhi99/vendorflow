import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CaseDetail, type TabKey } from "./CaseDetail";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: `Case VF-${id.padStart(4, "0")}` };
}

const TABS: TabKey[] = ["overview", "checks", "documents", "communication", "audit"];

export default async function CasePage({ params, searchParams }: Props) {
  const { id } = await params;
  const { tab } = await searchParams;
  const caseId = Number(id);
  if (!Number.isInteger(caseId) || caseId <= 0) notFound();
  const initialTab = TABS.includes(tab as TabKey) ? (tab as TabKey) : "overview";
  return <CaseDetail id={caseId} initialTab={initialTab} />;
}
