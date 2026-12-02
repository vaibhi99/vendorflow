# Forward-deployed discovery notes

These are the questions to ask a procurement customer before configuring VendorFlow. The demo defaults are assumptions, not facts about Zamp or any real customer.

## Process and scope

1. Which vendor types are in scope: companies, sole proprietors, contractors, marketplaces, or all of them?
2. Which countries and legal entity types are in the first rollout?
3. What event starts onboarding, and which system owns the vendor record?
4. What are the current steps, queues, owners, SLAs and handoffs?
5. What constitutes a completed onboarding case?

## Policy and evidence

6. Which documents are mandatory for each country and entity type?
7. Which documents expire, and what validity window is required?
8. Which fields must agree across the form, incorporation proof, tax certificate and bank proof?
9. Which legal suffixes, trading names, subsidiaries and parent-company arrangements are accepted?
10. Which checks are authoritative (tax authority, company registry, bank verification, sanctions provider), and who owns those integrations?
11. What should happen when a provider is unavailable or returns an ambiguous match?

## Risk and decisions

12. Which discrepancies are blocking, review-only, or informational?
13. Who is allowed to approve, reject, or override a recommendation?
14. What evidence and reason are mandatory for an override?
15. How are suspected duplicate vendors, reused bank accounts and related entities investigated?
16. Are there segregation-of-duties requirements or dual approvals?

## Communication and operating model

17. Which channels are approved for vendor follow-up (portal, email, procurement platform)?
18. What tone, languages, templates and response SLAs are required?
19. Who owns a pending case while waiting for vendor information?
20. Should reminders be automatic, and what limits prevent excessive contact?

## Security and measurement

21. What data residency, retention, deletion, encryption, audit and access policies apply?
22. Which systems may receive sensitive fields, and which fields must be masked?
23. What are the baseline manual handling time, rework rate, exception rate and approval error cost?
24. What quality thresholds are required before a step can be automated?
25. What is the rollback/manual fallback process when the workflow is unavailable?

## Initial demo assumptions

- Country: India.
- Required document types: incorporation certificate, tax certificate and bank proof.
- Optional document: address proof.
- External registry, tax, sanctions and bank-ownership providers are not configured.
- All processed cases remain pending until a reviewer acts.
- Local demo extraction uses labeled text fixtures; OpenAI extraction and Azure OCR are optional provider adapters.
- Synthetic data only. No real vendor or bank documents should be uploaded to this prototype.
