# Five-minute VendorFlow demo script

Before recording: **New submission → Demo scenarios → Reset demo data**, so case numbers start at VF-0001.

## Happy path (about 2 minutes)

1. **Dashboard**: one sentence on the goal: turn a vendor's application and evidence into an explainable onboarding decision, with a person signing off.
2. **New submission → Demo scenarios → Clean submission → Run scenario.**
3. **Live run view**: narrate the stages as they light up: intake → read documents (native PDF text, extractor) → normalise names → validate (deterministic rules) → recommend → human decision.
4. **Overview tab**: the *form vs documents* matrix. Point out that "Private Limited" and "PVT. LTD." are normalised before they are compared.
5. **Checks tab**: open `IN-GST-003` (check digit) and `IN-PAN-001` to show that rules carry a rationale and evidence.
6. The only open item is `EXT-001`: registry/GST/bank checks aren't connected, and the system says so instead of pretending.
7. **Approve**: the button stays disabled until the reviewer names themself, gives a reason, and acknowledges the flagged item.

## Edge cases (about 2 minutes)

1. **Looks clean, identifiers don't agree**: everything passes in isolation (format, check digit, certificate match), but the GSTIN's state code and PAN initial contradict the CIN and legal name. This is the subtle cross-field case.
2. **Scanned document, wrong attachment and a GSTIN typo**: three blocking findings, approval locked. Open **Vendor follow-up → Draft follow-up**: the draft lists exactly what to resend and never sends itself.
3. Optional: **Document tries to instruct the AI**: the instruction is ignored, and its presence is flagged (`SEC-001`).

## Close (about 1 minute)

**Dashboard**: pipeline, exception frequency and median run time. Then **Rules & policy** for the design boundary: AI reads, deterministic code decides what's flagged, a person approves. Real integrations, authentication, durable workers and production data controls are next steps, not capabilities being claimed.
