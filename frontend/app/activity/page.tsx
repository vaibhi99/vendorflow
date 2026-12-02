import type { Metadata } from "next";
import { ActivityView } from "./ActivityView";

export const metadata: Metadata = { title: "Audit trail" };

export default function ActivityPage() {
  return <ActivityView />;
}
