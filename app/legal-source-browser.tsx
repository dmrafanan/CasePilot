'use client';

import {Fragment, useEffect, useId, useState} from 'react';
import {BookOpen, ExternalLink} from 'lucide-react';
import type {Authority, LegalPassage} from '../lib/casepilot/legal';

type BrowseProps = {
  authorities: Authority[] | undefined;
  api: (path: string, method?: string, body?: unknown) => Promise<unknown>;
};

type PassageRequest = {passages: LegalPassage[]} | {failed: true};

const sourceTypes: Record<Authority['type'], string> = {
  statute: 'Code provision',
  case: 'Court opinion',
  act: 'Enacted amendment',
};

function IndexedPassages({authority, api}: {authority: Authority; api: BrowseProps['api']}) {
  const [request, setRequest] = useState<PassageRequest | null>(null);

  useEffect(() => {
    let active = true;
    api('/legal/sources/' + encodeURIComponent(authority.id)).then(
      result => { if (active) setRequest(result as {passages: LegalPassage[]}); },
      () => { if (active) setRequest({failed: true}); },
    );
    return () => { active = false; };
  }, [api, authority.id]);

  if (!request) return <p role="status">Loading indexed passages…</p>;
  if ('failed' in request) return <p role="alert">Couldn’t load the indexed passages. Close and reopen this source to retry.</p>;
  if (!request.passages.length) return <p>No indexed passages available.</p>;

  return (
    <div className="legal-indexed-passages">
      <p className="muted">Snapshot captured {authority.capturedOn}. {authority.coverage}.</p>
      {request.passages.map(passage => (
        <article key={passage.id}>
          <h4>{passage.locator}</h4>
          <p className="muted">{passage.opinionPart}</p>
          <blockquote>{passage.text}</blockquote>
          {passage.page !== null && (
            <a href={authority.url + '#page=' + passage.page} target="_blank" rel="noreferrer" className="text-button">
              Open official source, page {passage.page} <ExternalLink size={13} aria-hidden="true"/>
            </a>
          )}
        </article>
      ))}
    </div>
  );
}

export default function LegalSourceBrowser({authorities, api}: BrowseProps) {
  const [openSource, setOpenSource] = useState<string | null>(null);
  const headingId = useId();

  return (
    <section className="card legal-source-browser" aria-labelledby={headingId}>
      <div className="section-title">
        <BookOpen size={18} aria-hidden="true"/>
        <h3 id={headingId}>Browse sources</h3>
      </div>
      {authorities && (
        <>
          <p className="muted">Open a source to read the passages CasePilot can retrieve.</p>
          {!authorities.length ? <p>No indexed legal sources available.</p> : (
            <table className="legal-source-table" aria-labelledby={headingId}>
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Jurisdiction and type</th>
                  <th scope="col">Dates</th>
                </tr>
              </thead>
              <tbody>
                {authorities.map(authority => {
                  const expanded = openSource === authority.id;
                  const detailsId = headingId + '-' + authority.id;
                  return (
                    <Fragment key={authority.id}>
                      <tr>
                        <th scope="row">
                          <a className="legal-source-link" href={authority.url} target="_blank" rel="noreferrer">
                            {authority.title} <ExternalLink size={13} aria-hidden="true"/>
                          </a>
                          <button
                            type="button"
                            className="text-button legal-passage-toggle"
                            aria-label={`${expanded ? 'Hide' : 'View'} indexed passages for ${authority.title}`}
                            aria-expanded={expanded}
                            aria-controls={expanded ? detailsId : undefined}
                            onClick={() => setOpenSource(expanded ? null : authority.id)}
                          >
                            {expanded ? 'Hide' : 'View'} {authority.passageCount} {authority.passageCount === 1 ? 'passage' : 'passages'}
                          </button>
                        </th>
                        <td>{authority.jurisdiction === 'federal' ? 'Federal' : 'Louisiana'}<br/>{sourceTypes[authority.type]}</td>
                        <td>
                          {authority.decisionDate && <div>Decided {authority.decisionDate}</div>}
                          {!authority.decisionDate && (
                            <div>{authority.effectiveFrom ? 'Effective ' + authority.effectiveFrom : 'Effective date unverified'}</div>
                          )}
                          {authority.effectiveTo && <div>Through {authority.effectiveTo}</div>}
                        </td>
                      </tr>
                      {expanded && (
                        <tr id={detailsId} className="legal-passage-row">
                          <td colSpan={3}><IndexedPassages authority={authority} api={api}/></td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}
