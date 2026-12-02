import type { Metadata } from "next";
import { RulesView } from "./RulesView";

export const metadata: Metadata = { title: "Rules & policy" };

export default function RulesPage() {
  return <RulesView />;
}
