# Five-minute VendorFlow demo script

## Happy path (about 2 minutes)

1. Show the dashboard and explain the goal: turn a vendor's application and evidence into an explainable onboarding case.
2. Create the synthetic Aster Technologies case using the sample registration number and GSTIN from the README.
3. Upload the incorporation certificate, tax certificate and bank proof PDFs.
4. Start the assessment. Point to the queued/running state and the workflow activity timeline as persisted events appear.
5. Show extracted fields alongside the document ID and evidence snippet.
6. Explain that the GSTIN check validates format and document consistency only; external verification is not connected.
7. Show the `MANUAL_REVIEW` recommendation and record an approval with a reviewer reason.

## Edge case (about 2 minutes)

1. Create a second synthetic case and upload the mismatch bank-proof PDF in place of the matching bank proof.
2. Run the assessment.
3. Show the `NAME-001` review outcome and explain why it is not an automatic rejection: a parent-company or authorized account arrangement might exist, but needs evidence.
4. Generate a vendor follow-up draft and show that it is a draft only; no email was sent.

## Close (about 1 minute)

Explain the design boundary: AI assists with unstructured extraction, deterministic code enforces rules, and a human makes the final approval decision. Mention that real integrations, authentication, durable worker orchestration and production data controls are next steps—not capabilities being claimed in this demo.
