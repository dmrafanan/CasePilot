'use client';

import { useState, type ChangeEvent } from 'react';
import { Download, Upload } from 'lucide-react';
import baselines from '../evals/baselines.json';
import baselineReviewNotes from '../evals/baseline-review.json';
import { areas, reportSchema, type EvalCase, type EvalReport } from '../evals/report';
import './evals.css';

const labels = { pass: 'Passed', fail: 'Failed', blocked: 'Blocked', error: 'Runner error', skipped: 'Skipped' };
const builtInRuns = baselines.map(report => reportSchema.parse(report));
const reviewNotes: Record<string, Record<string, string>> = baselineReviewNotes;
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });
const timestamp = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });
const runName = (run: EvalReport) => (run.mode === 'live' ? run.model : 'Offline') + ' · ' + timestamp.format(new Date(run.at)) + ' UTC';
const display = (value: unknown) => value === undefined ? 'Unavailable' : typeof value === 'string' ? value : JSON.stringify(value, null, 2);

function object(value: unknown): Record<string, unknown> {
 return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

function answerLines(value: unknown) {
 const output = object(value);
 const reportCollections = ['points', 'summary', 'missing', 'nextSteps', 'sections', 'gapDetails', 'events', 'bills'];
 return reportCollections.flatMap(key => {
  const entries = output[key];
  if (!Array.isArray(entries)) return [];
  return entries.flatMap(entry => {
   const row = object(entry);
   const text = row.text ?? row.summary ?? (typeof row.invoice === 'string' ? 'Invoice ' + row.invoice + ' · ' + display(row.amountCents) + ' cents' : null);
   if (typeof text !== 'string') return [];
   const refs = Array.isArray(row.citations) ? row.citations.map(object) : row.citation ? [object(row.citation)] : [];
   return [{ text, refs }];
  });
 });
}

function EvalOutput({ entry }: { entry: EvalCase }) {
 const lines = answerLines(entry.output);
 if (!lines.length) return <pre>{display(entry.output)}</pre>;
 return <>
  <ul className="eval-answer">{lines.map((line, index) => <li key={index}>
   <p>{line.text}</p>
   {line.refs.map((ref, refIndex) => <blockquote key={refIndex}>
    <span>{display(ref.quote)}</span>
    <cite>{display(ref.sourceId)}</cite>
   </blockquote>)}
  </li>)}</ul>
  <details><summary>Full output JSON</summary><pre>{display(entry.output)}</pre></details>
 </>;
}

function count(cases: EvalCase[], status: EvalCase['status']) {
 return cases.filter(entry => entry.status === status).length;
}

type Verdict = 'supported' | 'issue';
type Reviews = Record<string, Verdict>;
const reviewKey = (id: string) => 'casepilot-eval-review:' + id;
function readReviews(id: string): Reviews {
 try { return JSON.parse(localStorage.getItem(reviewKey(id)) ?? '{}'); } catch { return {}; }
}

function scoreSummary(entries: EvalCase[]) {
 const metrics = new Map<string, number[]>();
 for (const entry of entries) {
  for (const [name, value] of Object.entries(entry.metrics ?? {})) {
   const existing = metrics.get(name) ?? [];
   existing.push(value);
   metrics.set(name, existing);
  }
 }
 return [...metrics].map(([name, values]) => ({
  name, count: values.length, value: values.reduce((sum, value) => sum + value, 0) / values.length,
 }));
}

function Scorecard({ entries }: { entries: EvalCase[] }) {
 const metrics = scoreSummary(entries);
 return <dl className="eval-metrics">{metrics.map(metric =>
  <div key={metric.name}><dt>{metric.name}</dt><dd>{percent.format(metric.value)} <small>· {metric.count} scenarios</small></dd></div>
 )}</dl>;
}

export default function EvalsDashboard({ onBack }: { onBack?: () => void }) {
 const [runs, setRuns] = useState(builtInRuns);
 const [runId, setRunId] = useState(builtInRuns.find(run => run.mode === 'offline')?.id ?? '');
 const [area, setArea] = useState('all');
 const [status, setStatus] = useState('all');
 const [error, setError] = useState('');
 const active = runs.find(run => run.id === runId);
 function download() {
  if (!active) return;
  const href = URL.createObjectURL(new Blob([JSON.stringify(active, null, 2) + '\n'], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = href;
  link.download = 'casepilot-eval-' + active.at.slice(0, 10) + '-' + active.mode + '.json';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
 }
 async function openReport(event: ChangeEvent<HTMLInputElement>) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  setError('');
  try {
   if (file.size > 2_000_000) throw new Error();
   const imported = reportSchema.parse(JSON.parse(await file.text()));
   setRuns(previous => [imported, ...previous.filter(run => run.id !== imported.id)]);
   setRunId(imported.id);
  } catch {
   setError('Choose a valid CasePilot eval report under 2 MB.');
  }
 }
 return <div className="eval-dashboard">
  {onBack && <button type="button" className="back-link" onClick={onBack}>Operations</button>}
  <div className="page-heading">
   <div><h1>AI evaluations</h1><p>Inspect retrieval, extraction, answers and safeguards on fictional matters.</p></div>
   <div className="button-row">
    <label className="secondary eval-upload"><Upload size={16}/> Open report<input type="file" accept=".json,application/json" onChange={openReport}/></label>
    {active && <button className="secondary" type="button" onClick={download}><Download size={16}/> Download JSON</button>}
   </div>
  </div>
  {error && <p className="error" role="alert">{error}</p>}
  {active ? <>
   <section className="card eval-toolbar" aria-label="Evaluation filters">
    <label>Run<select value={runId} onChange={event => setRunId(event.target.value)}>{runs.map(run => <option key={run.id} value={run.id}>{runName(run)}</option>)}</select></label>
    <label>Workflow<select value={area} onChange={event => setArea(event.target.value)}><option value="all">All workflows</option>{areas.map(name => <option key={name}>{name}</option>)}</select></label>
    <label>Result<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All results</option>{Object.entries(labels).map(([key, name]) => <option value={key} key={key}>{name}</option>)}</select></label>
   </section>
   <RunDetails key={active.id} run={active} area={area} status={status}/>
  </> : <section className="card"><p>Open an eval report to see its results.</p></section>}
 </div>;
}

function RunDetails({ run, area, status }: { run: EvalReport; area: string; status: string }) {
 const [reviews, setReviews] = useState<Reviews>(() => readReviews(run.id));
 const [reviewError, setReviewError] = useState(false);
 const inArea = run.cases.filter(entry => area === 'all' || entry.area === area);
 const visible = inArea.filter(entry => status === 'all' || entry.status === status);
 const reviewed = inArea.flatMap(entry => entry.output === undefined || entry.status === 'blocked' ? [] : (entry.rubric ?? []).map((_, index) => reviews[entry.id + ':' + index]));
 function mark(key: string, value: string) {
  const next = { ...reviews };
  if (value === 'supported' || value === 'issue') next[key] = value;
  else delete next[key];
  setReviews(next);
  try { localStorage.setItem(reviewKey(run.id), JSON.stringify(next)); setReviewError(false); }
  catch { setReviewError(true); }
 }
 return <>
  <section className="card" aria-label="Run summary">
   <div className="section-title"><h2>Run summary</h2></div>
   <p className="muted">{run.model} · Dataset {run.dataset} · Legal corpus {run.corpus} · Source {run.sourceDigest.slice(0, 12)}</p>
   <dl className="eval-totals">{Object.entries(labels).map(([key, name]) =>
    <div className={'eval-' + key} key={key}><dt>{name}</dt><dd>{count(inArea, key as EvalCase['status'])}</dd></div>
   )}</dl>
   <p className="muted">{run.mode === 'offline' ? 'Offline results measure deterministic app behavior. Live answer scenarios are skipped.' : 'Live results include provider availability. Blocked scenarios received no score.'} Automatic passes cover the listed checks. Human review assesses whether the evidence supports each answer.</p>
  </section>
  <section className="card" aria-label="Performance metrics">
   <div className="section-title"><h2>Metrics and review</h2></div>
   <Scorecard entries={inArea}/>
   <p>{reviewed.filter(Boolean).length} of {reviewed.length} rubric items reviewed · {reviewed.filter(value => value === 'issue').length} marked with issues</p>
   <p className="muted">Rubric marks are saved in this browser.</p>
   {reviewError && <p role="alert">Browser storage is unavailable. Review marks will last until this page closes.</p>}
  </section>
  <section className="card" aria-label="Scenario results">
   <div className="section-title"><h2>Scenarios <span className="muted">({visible.length})</span></h2></div>
   {!visible.length && <p>No results match the selected filters.</p>}
   {visible.map(entry => <details className="eval-scenario" key={entry.id}>
    <summary><span><strong>{entry.title}</strong><small>{entry.area}</small></span><span className={'eval-status eval-' + entry.status}>{labels[entry.status]}</span></summary>
    <div className="eval-detail">
     {entry.error && <p>{entry.error}</p>}
     {entry.checks.length > 0 && <><h3>Automatic checks</h3><ul className="eval-checks">{entry.checks.map(check =>
      <li key={check.name}><strong>{check.pass ? 'Pass' : 'Fail'} · {check.name}</strong>
       <div><span>Expected</span><pre>{display(check.expected)}</pre></div>
       <div><span>Observed</span><pre>{display(check.observed)}</pre></div>
      </li>
     )}</ul></>}
     <div className="eval-evidence">
      <div><h3>Input and evidence</h3><pre>{display(entry.input)}</pre></div>
      <div><h3>Output and citations</h3><EvalOutput entry={entry}/></div>
     </div>
     {reviewNotes[run.id]?.[entry.id] && <div className="eval-review-note">
      <h3>Baseline source review</h3>
      <p>{reviewNotes[run.id][entry.id]}</p>
      <small>Codex compared the output with the fictional fixture and its citations.</small>
     </div>}
     {entry.rubric && entry.output !== undefined && entry.status !== 'blocked' && <>
      <h3>Human review rubric</h3>
      {entry.rubric.map((criterion, index) => {
       const key = entry.id + ':' + index;
       return <label className="eval-review" key={key}><span>{criterion}</span><select value={reviews[key] ?? ''} onChange={event => mark(key, event.target.value)}>
        <option value="">Unreviewed</option><option value="supported">Meets criterion</option><option value="issue">Has an issue</option>
       </select></label>;
      })}
     </>}
    </div>
   </details>)}
  </section>
 </>;
}
