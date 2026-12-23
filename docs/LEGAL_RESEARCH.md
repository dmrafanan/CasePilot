# Legal research in CasePilot 3.2

The law library is an independent public-source collection. Private medical records remain in the case-evidence collection. Legal passages enter a matter only through explicit selection and attorney review, and are combined with case evidence only during cited drafting.

## Initial coverage

Release 2026-11-13 contains **14 source snapshots and 49 passages**:

- Louisiana Civil Code articles 6, 2315, 2316, 2320, 2323 and 3493.1.
- Louisiana Revised Statutes 32:212, 32:213 and 32:214.
- 2025 Louisiana Act 15, selected enacted-amendment text on PDF page 2. Page 1's marked-up text is not flattened into an asserted current rule.
- Selected majority-opinion excerpts from Boykin v. Louisiana Transit (Louisiana Supreme Court, 1998) and Farrell v. Circle K (Louisiana Supreme Court, 2023).
- Selected majority-opinion excerpts from Erie Railroad v. Tompkins (U.S. Supreme Court, 1938) and Anderson v. Liberty Lobby (U.S. Supreme Court, 1986).

Canonical links and metadata are stored with every record. These are public legislative and judicial texts. The captures were obtained from the primary-source pages through the web retrieval interface. Direct host access from the local importer encountered DNS failures for the legislative host and HTTP 403 responses for attempted PDF downloads. **This release archives extracted text snapshots, not original PDF binaries or full case reporters.** The application links to the original source for counsel to inspect. Coverage is intentionally limited; there is no nationwide case-law coverage or live citator connection.

## Retrieval and dates

Jurisdiction, source type and date eligibility filter the corpus before Atlas-derived BM25 retrieval. Results are diversified to at most two passages per authority. Queries with multiple terms require more than a single shared term, reducing incidental matches. This is lexical retrieval, not semantic/pgvector search.

Statutory version windows use the incident date. Opinion availability uses the research-as-of date: a later opinion is not automatically excluded because the accident happened earlier. The 2026 article 2323 text and Act 15 are excluded from a 2025 incident's default results. Article 3493.1 has a documented July 1, 2024 effective date; the exact transition date is flagged instead of automatically resolving prospective-application questions. Other sources with incomplete historical metadata retain an explicit unverified-date warning.

These filters identify candidate sources, not the legally applicable rule. The corpus does not include every historical version, amendment, exception, later case, rehearing, or negative-treatment reference. Missing coverage causes abstention or a visible limitation, never an invented replacement provision.

## Selection and approval

Staff select up to six relevant passages per matter, with a relevance note. Duplicate selection is idempotent; active-source limits are enforced in the database statement, including concurrent requests. Selection increments the evidence revision and blocks drafting until an attorney records review.

For each approved legal passage, an attorney must record:

1. Comparison with the original text and correct opinion section.
2. Jurisdiction, relevance, version and applicability verification.
3. A subsequent-treatment/amendment/contrary-authority check.
4. The checking method/source, check date and a substantive review note.

This is an **attorney attestation**, not automatic certification. Demo mode explicitly labels it as simulated. Admin status alone does not grant attorney authority. An attorney can exclude a source from drafting. Any selection or review change invalidates earlier draft approval.

Changed/missing source hashes, altered passage content, source snapshots older than 30 days, and expired checks block use until refreshed and reviewed. No recurring background legal update is configured.

## Grounded generation

Draft sections have a basis: facts, law or proposed analysis. Facts cite case evidence; law cites selected, reviewed legal passages; analysis requires both. Identifiers use separate namespaces.

The live model chooses a constrained quotation ID from server-generated candidates. The backend restores the exact quotation and canonical source ID, then validates source membership and citation type. The model cannot transcribe a changed quotation or supply an unprovided source ID through this interface. Quotes retain document/section or PDF-page locators, and exports include primary-source URLs and the attorney's recorded check method.

This establishes reference integrity, not semantic entailment or legal correctness. A quote can still be misinterpreted. Attorney review must distinguish court holdings from party arguments, factual narration and citations to other decisions, and must evaluate contrary authorities and conditional statutory requirements.

## Refreshing the collection

1. Retrieve and inspect the primary source and complete document, including amendments, opinion status, rehearing and effective-date provisions. Do not ingest an introduced bill as enacted law or a dissent as the majority holding.
2. Update `data/legal/snapshots.json` with the reviewed capture, canonical URL, capture date, exact page/section boundaries and date basis. Never invent an effective date. Keep unsupported dates explicit.
3. Run `npm run legal:compile` to produce deterministic, versioned passages. Their IDs include source-version hashes. Prior selections are not silently rewritten.
4. Run `npm run legal:check`, the integration tests and type checking. Reevaluate jurisdiction/date questions and update the curated test expectations deliberately if coverage changes.
5. Build, publish the same private Site, and reverify affected matter selections. An old selected source whose version changed blocks drafting until a new selection is reviewed.

Snapshots and generated corpus files are tracked independently of runtime medical data. Git retains earlier releases, and case selections retain their captured passage and source metadata. The raw-PDF download attempt did not import any raw source files.

## Validation

`npm test` checks corpus determinism and application behavior, including jurisdiction/date filtering, unverified dates, missing-authority abstention, source selection, tenant isolation, attorney roles, exact citations, mixed evidence/law generation, stale sources, changed reviews and export gates.

`node scripts/smoke.mjs --legal` exercises the complete fictional workflow over HTTP. Add `--live` for real Gemini requests under the user's existing authorization. All demo acceptance and attorney approvals are simulated.
