import type { Metadata } from "next";
import { NewCaseView } from "./NewCaseView";

export const metadata: Metadata = { title: "New submission" };

export default async function NewCasePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab } = await searchParams;
  return <NewCaseView initialTab={tab === "demo" ? "demo" : "manual"} />;
}
