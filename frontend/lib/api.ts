export type DocumentItem = {
  id: number;
  doc_type: string;
  original_filename: string;
  sha256: string;
  extraction_status: string;
  created_at: string;
};
export type Validation = {
  id: number;
  rule_id: string;
  severity: "INFO" | "REVIEW" | "BLOCKING" | string;
  outcome: "PASS" | "FAIL" | "REVIEW" | "NOT_CONFIGURED" | string;
  message: string;
  evidence: Record<string, unknown>;
};
export type EventItem = {
  id: number;
  stage: string;
  status: string;
  message: string;
  details: Record<string, unknown>;
  created_at: string;
};
export type ExtractedField = {
  id: number;
  document_id: number;
  field_name: string;
  value: string;
  evidence: string;
  confidence: number | null;
};
export type Communication = {
  id: number;
  channel: string;
  subject: string;
  message: string;
  delivery_status: string;
  created_at: string;
};
export type Review = { id: number; reviewer: string; decision: string; reason: string; created_at: string };
export type CaseStatus = "PENDING" | "APPROVED" | "REJECTED";
export type ProcessingState = "IDLE" | "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED";
export type Recommendation = "REQUEST_INFORMATION" | "MANUAL_REVIEW" | "APPROVE_RECOMMENDED" | "PROCESSING_FAILED";
export type CaseItem = {
  id: number;
  vendor_name: string;
  country: string;
  registration_number: string | null;
  gstin: string | null;
  bank_account_holder: string | null;
  contact_email: string | null;
  status: CaseStatus;
  processing_state: ProcessingState;
  recommendation: Recommendation | null;
  recommendation_reason: string | null;
  created_at: string;
  updated_at: string;
  documents: DocumentItem[];
  validations: Validation[];
  events: EventItem[];
  extracted_fields: ExtractedField[];
  communications: Communication[];
  reviews: Review[];
};
export type ActivityItem = EventItem & { vendor_case_id: number; vendor_name: string };
export type Rule = {
  rule_id: string;
  title: string;
  category: string;
  severity: string;
  description: string;
  rationale: string;
  vendor_facing: boolean;
};
export type Scenario = { key: string; title: string; vendor_name: string; expected: Recommendation; summary: string; tests: string };
export type Health = {
  status: string;
  environment: string;
  providers: { extraction: string; ocr: string | null; external_verification: string | null };
  demo_tools: boolean;
};
export type NewCase = {
  vendor_name: string;
  country: string;
  registration_number: string;
  gstin: string;
  bank_account_holder: string;
  contact_email: string;
};

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";
const API_ORIGIN = API_URL.replace(/\/api\/v1\/?$/, "");

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function describeError(body: unknown, status: number): string {
  const detail = (body as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string") return detail;
  // FastAPI validation errors: [{loc: [...], msg: "..."}]
  if (Array.isArray(detail)) {
    return detail
      .map((item: { loc?: unknown[]; msg?: string }) => {
        const field = item.loc?.filter((part) => part !== "body").join(".");
        return field ? `${field.replaceAll("_", " ")}: ${item.msg}` : item.msg;
      })
      .join("; ");
  }
  return `Request failed (${status})`;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new ApiError(`Cannot reach the VendorFlow API at ${API_ORIGIN}. Is the backend running?`, 0);
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(describeError(body, response.status), response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  health: () => request<Health>(`${API_ORIGIN}/health`),
  cases: () => request<CaseItem[]>(`${API_URL}/cases`),
  case: (id: number) => request<CaseItem>(`${API_URL}/cases/${id}`),
  createCase: (body: NewCase) => request<CaseItem>(`${API_URL}/cases`, json(body)),
  upload: (id: number, docType: string, file: File) => {
    const form = new FormData();
    form.append("doc_type", docType);
    form.append("file", file);
    return request<CaseItem>(`${API_URL}/cases/${id}/documents`, { method: "POST", body: form });
  },
  removeDocument: (id: number, documentId: number) =>
    request<CaseItem>(`${API_URL}/cases/${id}/documents/${documentId}`, { method: "DELETE" }),
  process: (id: number) => request<CaseItem>(`${API_URL}/cases/${id}/process`, { method: "POST" }),
  followUp: (id: number) => request<Communication>(`${API_URL}/cases/${id}/follow-up`, { method: "POST" }),
  decide: (id: number, decision: "approve" | "reject", reviewer: string, reason: string) =>
    request<CaseItem>(`${API_URL}/cases/${id}/${decision}`, json({ reviewer, reason })),
  events: (limit = 200) => request<ActivityItem[]>(`${API_URL}/events?limit=${limit}`),
  rules: () => request<Rule[]>(`${API_URL}/rules`),
  scenarios: () => request<Scenario[]>(`${API_URL}/demo/scenarios`),
  launchScenario: (key: string) => request<CaseItem>(`${API_URL}/demo/scenarios/${key}`, { method: "POST" }),
  resetDemo: () => request<void>(`${API_URL}/demo/reset`, { method: "POST" }),
};
