import type { Metadata } from "next";
import { CasesView } from "./CasesView";

export const metadata: Metadata = { title: "Vendor cases" };

export default async function CasesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { queue } = await searchParams;
  return <CasesView initialQueue={typeof queue === "string" ? queue : "all"} />;
}
