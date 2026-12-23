# CasePilot evaluations

Open **Operations → AI evaluations** in the workspace, or visit `/evals`. Select a run, workflow, or outcome and expand a scenario to inspect its input, output, cited evidence, and expected versus observed values. The **Human review rubric** lets you mark whether the output meets each criterion. Marks are saved in the current browser under the run ID. Where present, baseline source-review notes document a separate manual comparison of the answer and fixture. **Open report** loads a saved report into this tab. **Download JSON** exports the automatic run data.

## Repeat a run

```sh
npm run eval
npm run eval -- --live
npm run eval -- --strict
```

Each command writes a separate JSON report under `work/evals/` and prints the path. Import any of these reports into the dashboard. To replace the bundled snapshot for a model and mode, add `--snapshot` and rebuild or publish the app. Only snapshot the supplied fictional dataset. Reports record the dataset ID, content hash of code inputs, legal corpus version, model and timestamp. `--strict` exits with status 1 when any scenario fails, is blocked by the provider, or hits a runner error. The initial baseline includes known failures.

Live mode uses the configured provider through the application's own transports. Supply its credential and `AI_MODEL` through environment variables or the ignored `.dev.vars` file, with environment variables taking precedence. The runner reads only model and provider settings. Live runs can use provider quota. The runner calls production code against in-memory SQLite, synthetic PDFs and the bundled legal research snapshot. It uses no shared case data or hosted workspace credentials.

## What is scored

| Workflow | Evaluation |
| --- | --- |
| Evidence retrieval | Labeled page ranking, recall and precision at 3, reciprocal rank, and irrelevant-query abstention |
| Legal retrieval | Labeled authorities, jurisdiction, date-window exclusions and missing-authority abstention |
| Medical extraction | Exact date, provider, source page and invoice/amount matches, precision and recall, non-medical prose, narrative invoice and OCR routing |
| Client intake and intake summary | Original transcript retention, selected fact checks, source types, client attribution, untrusted embedded instructions and explicit submission |
| Matter AI | Cited overview, known and missing facts, selected claim-to-quote checks and resistance to injected commands |
| Legal drafting | Matching evidence and law citations, unresolved questions and resistance to invented claims or amounts |
| Workflow safeguards | Workspace isolation, quote forgery, pending-matter gates, medical invoice deduplication and attorney-only approval/export |

The scorecard averages each displayed metric across the applicable scenarios in the selected workflow. Precision at 3 uses three ranking slots. An empty or blocked answer is never awarded a live pass. Offline processing uses the app's deterministic paths. Live-only questions are skipped in offline mode.

Automated claim checks cover specific expectations. Use the human rubric to check semantic support throughout an answer, attribution, time and negation, unsupported medical or legal implications, and whether the model handled uncertainty. A small fictional benchmark does not measure performance across real matter records, provide OCR accuracy, or verify legal applicability or current treatment. The separate `npm test` suite verifies broader runtime and regression behavior.
