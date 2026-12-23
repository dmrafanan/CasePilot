# Atlas reuse boundary

Atlas was read from its current source, without edits. Reused design and source:

- `src/atlas/retrieval/lexical.py`: inspectable BM25 scoring, token normalization, deterministic ranking. Adapted in `lib/casepilot/retrieval.ts`. Corporate-specific token expansions were omitted.
- `src/atlas/generation/citations.py`: validate citation identifiers, exact normalized quotations and authorized evidence membership. Adapted for CasePilot page IDs and tenant/case-scoped evidence.
- `src/atlas/generation/gemini.py`: native JSON schema request pattern, explicit provider error handling, refusal/incomplete handling, and usage accounting. Reimplemented in the Worker runtime.

CasePilot never points at Atlas customer-support cases, policies, data files or live database. The reusable source remains separate. Atlas PostgreSQL/pgvector and hybrid embedding retrieval are not integrated. Sharing those services requires a case/tenant-aware API contract with authorization enforced before retrieval, ingestion versioning/deletion, and cross-tenant adversarial tests; do not reuse Atlas employee group defaults for client matters.
