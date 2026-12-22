/**
 * 🗺️ China map in a call (中国地图) — docs/VIDEO_CALLS.md "In-call activities → China map", docs/GEOGRAPHY.md "In a
 * lesson". Rules: shared/call-activities/geography.ts.
 *
 * - Each round starts with a pick (either of them): the provinces, a national-dots stage (the major cities, the second
 *   tier, the other capitals: one map, a dot per city), a province's cities, or a place's basics.
 * - Map rounds: one map for both; either types or says names (VoiceTextInput) and they fill in on both screens.
 *   The GUIDE (the tutor) highlights a place (💡, ↻ another, or a tap on the map) — it shakes on both screens, no
 *   character shown — and sees its name and pinyin with a clue picker; a clue she picks shows on both screens as a chip
 *   until the place is named. The NAMER only ever gets the place's outline and the clues shown (the room filters his
 *   socket: `geoCallViewFor`), and his map carries no id for a place not named yet (`anonymous`). "I give up" shows
 *   the missed ones to both; tap a place then to look it up.
 * - The basics: he says what he knows; his device checks it (POST /api/geography/fact-check, as on the solo screen) and
 *   the claims show to both; the guide sees the place's fact list and can mark a claim right / wrong by hand.
 *
 * The view sits in its own error boundary, so a bad session can only blank this part of the tile, never the call.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GEO_RECALL_TARGET,
  CHINA_MAP,
  geoFactsOf,
  geoMatchLine,
  geoPlace,
  geoRegion,
  geoNationalStage,
  geoRoundSummary,
  geoStageDots,
  geoStageFrame,
} from '@shared/geography';
import {
  geoCallCityScopes,
  geoCallFactScopes,
  geoCallFactsTally,
  geoCallNationalScopes,
  geoCallTitle,
  geoClaimVerdict,
  geoClueOptions,
  geoHintedPlace,
  type ActivityAction,
  type GeoCallData,
  type GeoCallMode,
  type GeographySpec,
} from '@shared/call-activities';
import { itemForText } from '@shared/explorer';
import { track } from '../../../services/analytics';
import { FactCheckError, checkFacts } from '../../../services/geography';
import { useExplorer } from '../../explorer/ExplorerContext';
import { ChinaMapView, type GeoLabel, type GeoMark } from '../../geography/ChinaMapView';
import { VoiceTextInput, type DictatedAnswer } from '../../voice/VoiceTextInput';
import { TileErrorBoundary } from '../TileErrorBoundary';
import type { BodyProps } from './ActivityViews';
import './GeographyView.css';

type Props = BodyProps & { spec: GeographySpec };

export function GeographyView(p: Props) {
  return (
    <TileErrorBoundary name="China map">
      <GeographyInner {...p} />
    </TileErrorBoundary>
  );
}

function GeographyInner(p: Props) {
  const { session: s, me } = p;
  const geo = s.data.geo ?? null;
  const guide = s.roles.b === me;
  const solo = s.roles.a === s.roles.b;
  const role = solo ? 'solo' : guide ? 'guide' : 'namer';

  // Analytics: once a round ends, from the device whose action ended it.
  const ending = useRef<string | null>(null);
  useEffect(() => {
    const key = `${s.session_id}:${s.round}`;
    if (s.phase !== 'reveal' || !geo || ending.current !== key) return;
    ending.current = null;
    const r = s.results.find((x) => x.round === s.round);
    if (!r) return;
    track('call.geography_end', {
      mode: geo.mode, right: r.items_right ?? 0, total: r.items_total ?? 0, hints: geo.round?.hints ?? 0,
      gave_up: geo.round?.gaveUp === true, role,
    });
  }, [s, geo, role]);
  const send = (a: ActivityAction) => {
    if (a.type === 'geo_end' || a.type === 'geo_answer') ending.current = `${s.session_id}:${s.round}`;
    if (a.type === 'geo_clue') {
      const kind = geoClueOptions(geo).find((o) => o.key === a.key)?.kind;
      if (kind) track('call.geography_clue', { kind, mode: geo?.mode ?? 'provinces' });
    }
    p.act(a);
  };

  if (s.phase === 'ready' || !geo) return <Pick {...p} />;
  if (geo.mode === 'facts') return <Facts {...p} geo={geo} guide={guide} send={send} />;
  return <MapRound {...p} geo={geo} guide={guide} send={send} />;
}

// ------------------------------------------------------------------------------------------- the pick

function Pick({ session: s, can, act, spec }: Props) {
  const cityScopes = useMemo(() => geoCallCityScopes(), []);
  const factScopes = useMemo(() => geoCallFactScopes(), []);
  const nationalScopes = geoCallNationalScopes();
  const [stage, setStage] = useState<string>(nationalScopes[0] ?? 'major');
  const [city, setCity] = useState(cityScopes[0]?.id ?? '');
  const [place, setPlace] = useState(factScopes[0]?.id ?? '');
  const pick = (mode: GeoCallMode, scope: string) => act({ type: 'geo_pick', mode, scope });
  const may = can({ type: 'geo_pick', mode: 'provinces', scope: 'china' });
  const played = s.results.filter((r) => !r.skipped).length;
  return (
    <div className="gc-pick" data-testid="geo-call-pick">
      <p className="gc-pick-title">{played === 0 ? 'What shall we play?' : 'What next?'}</p>
      {!may && <p className="act-muted">Waiting for a pick…</p>}
      <button type="button" className="gc-pick-card" disabled={!may} onClick={() => pick('provinces', 'china')} data-testid="geo-call-pick-provinces">
        <span className="gc-pick-emoji" aria-hidden="true">🗺️</span>
        <span><strong>The provinces</strong><br /><span className="act-muted">Name all 34 together</span></span>
      </button>
      <div className="gc-pick-card gc-pick-row">
        <span className="gc-pick-emoji" aria-hidden="true">📍</span>
        <label className="gc-pick-label">
          <strong>Cities of China · one map, a dot each</strong>
          <select value={stage} onChange={(e) => setStage(e.target.value)} disabled={!may} data-testid="geo-call-national-scope">
            {nationalScopes.map((id) => {
              const st = geoNationalStage(id)!;
              return <option key={id} value={id}>{st.title} · {st.places.length}</option>;
            })}
          </select>
        </label>
        <button type="button" className="act-primary" disabled={!may || !stage} onClick={() => pick('national', stage)} data-testid="geo-call-pick-national">Go</button>
      </div>
      <div className="gc-pick-card gc-pick-row">
        <span className="gc-pick-emoji" aria-hidden="true">🏙️</span>
        <label className="gc-pick-label">
          <strong>A province’s cities</strong>
          <select value={city} onChange={(e) => setCity(e.target.value)} disabled={!may} data-testid="geo-call-city-scope">
            {cityScopes.map((r) => <option key={r.id} value={r.id}>{r.hanzi} {r.english}</option>)}
          </select>
        </label>
        <button type="button" className="act-primary" disabled={!may || !city} onClick={() => pick('cities', city)} data-testid="geo-call-pick-cities">Go</button>
      </div>
      <div className="gc-pick-card gc-pick-row">
        <span className="gc-pick-emoji" aria-hidden="true">💡</span>
        <label className="gc-pick-label">
          <strong>A place’s basics</strong>
          <select value={place} onChange={(e) => setPlace(e.target.value)} disabled={!may} data-testid="geo-call-fact-scope">
            {factScopes.map((r) => <option key={r.id} value={r.id}>{r.hanzi} {r.english}</option>)}
          </select>
        </label>
        <button type="button" className="act-primary" disabled={!may || !place} onClick={() => pick('facts', place)} data-testid="geo-call-pick-facts">Go</button>
      </div>
      <p className="act-muted gc-note">{spec.role_names.b}: you highlight places and pick the clues — only you see their names.</p>
    </div>
  );
}

// ------------------------------------------------------------------------------------------- a map round

type RoundProps = Props & { geo: GeoCallData; guide: boolean; send: (a: ActivityAction) => void };

function MapRound({ session: s, can, geo, guide, send, act }: RoundProps) {
  const round = geo.round!;
  const reveal = s.phase === 'reveal';
  const sum = geoRoundSummary(round);
  const [draft, setDraft] = useState('');
  const explorer = useExplorer();
  const hinted = guide ? geoHintedPlace(geo) : null;
  const options = guide && !reveal ? geoClueOptions(geo) : [];

  const marks: Record<string, GeoMark> = {};
  const labels: Record<string, GeoLabel> = {};
  for (const id of round.named) {
    marks[id] = round.hinted.includes(id) ? 'hinted' : 'unaided';
    const pl = geoPlace(id);
    if (pl) labels[id] = { text: pl.hanzi };
  }
  if (reveal) {
    for (const id of sum.missed) {
      marks[id] = 'missed';
      const pl = geoPlace(id);
      if (pl) labels[id] = { text: pl.hanzi, sub: pl.pinyin };
    }
  }
  const nearClue = geo.clues.find((c) => c.kind === 'neighbours');

  const lookUp = (id: string) => {
    const pl = geoPlace(id);
    if (!pl) return;
    const english = geoRegion(id)?.english ?? CHINA_MAP.regions.flatMap((r) => r.cities).find((c) => c.id === id)?.english;
    const item = itemForText(pl.hanzi, { pinyin: pl.pinyin, gloss: english });
    if (item) explorer.open(item, { source: 'geography' });
  };
  const onTap = reveal ? lookUp : guide && can({ type: 'geo_hint' }) ? (id: string) => { if (!round.named.includes(id)) send({ type: 'geo_hint', id }); } : undefined;

  const submit = (a: DictatedAnswer) => {
    const text = a.text.trim();
    if (!text) return;
    send({ type: 'geo_answer', text });
    setDraft('');
  };
  const lastBy = geo.last ? (s.names[geo.last.by] ?? 'Someone') : null;
  const missedNames = sum.missed.map((id) => geoPlace(id)).filter((x) => x !== null);

  return (
    <div className="gc-round" data-testid="geo-call-round" data-mode={geo.mode}>
      <div className="gc-head">
        <span className="gc-title">{geoCallTitle(geo.mode, geo.scope)}</span>
        <span className="gc-count" data-testid="geo-call-count">{sum.unaided.length + sum.hinted.length} / {sum.total}</span>
      </div>
      <ChinaMapView
        focus={round.kind === 'cities' ? round.scope : null}
        dots={round.kind === 'national' ? geoStageDots(round.scope) : undefined}
        frame={round.kind === 'national' ? geoStageFrame(round.scope) : undefined}
        marks={marks}
        labels={labels}
        hintId={guide && !reveal ? round.hint?.id ?? null : null}
        spot={!guide && !reveal ? geo.spot ?? null : null}
        shakeKey={round.hints}
        near={nearClue?.ids}
        nearSpots={guide ? undefined : nearClue?.spots}
        anonymous={!guide && !reveal}
        onPlaceTap={onTap}
        testId="geo-call-map"
      />
      {geo.clues.length > 0 && !reveal && (
        <div className="gc-clues" data-testid="geo-call-clues">
          <span className="gc-clues-label">💡 Clues</span>
          {geo.clues.map((c) => <span key={c.key} className="gc-clue" data-testid="geo-call-clue" data-kind={c.kind}>{c.text}</span>)}
        </div>
      )}
      {!guide && !reveal && geo.spot && geo.clues.length === 0 && <p className="gc-note" data-testid="geo-call-look">💡 Look at the highlighted place — what is it?</p>}
      {geo.last && !reveal && (
        <p className="gc-last" data-testid="geo-call-last" aria-live="polite">
          <span className="gc-last-by">{lastBy}:</span>{' '}
          {geo.last.matches.map((m, i) => (
            <span key={i} className={`gc-match is-${m.kind}`}>{i > 0 ? ' · ' : ''}{geoMatchLine(round, m)}</span>
          ))}
        </p>
      )}

      {guide && !reveal && (
        <div className="gc-guide" data-testid="geo-call-guide">
          {hinted ? (
            <>
              <div className="gc-secret" data-testid="geo-call-secret">
                <span className="gc-secret-tag">Only you see this</span>
                <span className="gc-secret-name">{hinted.hanzi}</span>
                <span className="gc-secret-sub">{hinted.pinyin} · {hinted.english}</span>
              </div>
              <p className="gc-picker-title">Give a clue</p>
              <div className="gc-picker" role="group" aria-label="Clues">
                {options.map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    className={`gc-option${o.shown ? ' is-shown' : ''}`}
                    disabled={o.shown || !can({ type: 'geo_clue', key: o.key })}
                    onClick={() => send({ type: 'geo_clue', key: o.key })}
                    data-testid={`geo-call-clue-${o.key}`}
                  >
                    <span className="gc-option-label">{o.shown ? '✓ ' : ''}{o.label}</span>
                    <span className="gc-option-text">{o.text}</span>
                  </button>
                ))}
              </div>
              <div className="gc-actions">
                <button type="button" className="act-secondary" onClick={() => send({ type: 'geo_hint' })} data-testid="geo-call-shake">〰️ Shake it again</button>
                {can({ type: 'geo_hint', another: true }) && (
                  <button type="button" className="act-secondary" onClick={() => send({ type: 'geo_hint', another: true })} data-testid="geo-call-another">↻ Another place</button>
                )}
              </div>
            </>
          ) : (
            <div className="gc-actions">
              <button type="button" className="act-primary" disabled={!can({ type: 'geo_hint' })} onClick={() => send({ type: 'geo_hint' })} data-testid="geo-call-hint">💡 Highlight a place</button>
              <span className="act-muted">…or tap one on the map. Only you see its name.</span>
            </div>
          )}
        </div>
      )}

      {!reveal && (
        <>
          <div className="gc-input">
            <VoiceTextInput
              surface="geography"
              value={draft}
              onChange={setDraft}
              onSubmit={submit}
              submitLabel="Check"
              placeholder={round.kind === 'provinces' ? '广东 广西 湖南…' : '城市的名字…'}
              listeningPlaceholder="Listening… say the names"
              defaultMode="type"
              autoSubmit
              compact
              testId="geo-call-input"
            />
          </div>
          {can({ type: 'geo_end' }) && (
            <button type="button" className="act-secondary gc-giveup" onClick={() => send({ type: 'geo_end' })} data-testid="geo-call-give-up">I give up — show the rest</button>
          )}
        </>
      )}

      {reveal && (
        <div className="gc-end" data-testid="geo-call-end">
          <p className="gc-end-line">
            {sum.complete ? (sum.hinted.length === 0 ? 'Every one, no hints! 🎉' : 'All named — some after a hint') : `${sum.missed.length} to learn`}
          </p>
          {missedNames.length > 0 && (
            <div className="gc-missed" data-testid="geo-call-missed">
              {missedNames.map((pl) => (
                <button key={pl!.id} type="button" className="gc-missed-item" onClick={() => lookUp(pl!.id)} data-testid={`geo-call-missed-${pl!.id}`}>
                  <span className="gc-missed-hanzi">{pl!.hanzi}</span>
                  <span className="gc-missed-pinyin">{pl!.pinyin}</span>
                </button>
              ))}
            </div>
          )}
          <p className="act-muted gc-note">Tap a place to look at its characters.</p>
          {can({ type: 'next' }) && <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">Next ▸</button>}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------- the basics

function Facts({ session: s, can, geo, guide, send, act }: RoundProps) {
  const reveal = s.phase === 'reveal';
  const region = geoRegion(geo.scope);
  const facts = geoFactsOf(geo.scope);
  const tally = geoCallFactsTally(geo);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFacts, setShowFacts] = useState(true);

  const submit = async (a: DictatedAnswer) => {
    const text = a.text.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    try {
      const out = await checkFacts(geo.scope, text);
      track('geography.fact_check', {
        claims: out.summary.claims, accurate: out.summary.accurate, inaccurate: out.summary.inaccurate, unsure: out.summary.unsure,
        facts: out.summary.facts.length, lang: /\p{Script=Han}/u.test(text) ? 'zh' : 'en',
      });
      send({ type: 'geo_check', text, claims: out.claims });
      setDraft('');
    } catch (e) {
      setError(e instanceof FactCheckError ? e.message : 'Couldn’t check that right now — try again in a moment.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gc-round" data-testid="geo-call-facts">
      <div className="gc-head">
        <span className="gc-title">{geoCallTitle('facts', geo.scope)}</span>
        <span className="gc-count" data-testid="geo-call-count">{Math.min(tally.accurate, GEO_RECALL_TARGET)} / {GEO_RECALL_TARGET}</span>
      </div>
      <ChinaMapView focus={null} marks={{ [geo.scope]: 'unaided' }} labels={region ? { [geo.scope]: { text: region.hanzi } } : {}} testId="geo-call-facts-map" className="gc-small-map" />
      <p className="gc-note">Say {GEO_RECALL_TARGET} things about {region?.hanzi ?? 'it'} — the language, the people, the food, the economy, its history…</p>

      {guide && (
        <div className="gc-guide" data-testid="geo-call-fact-list">
          <button type="button" className="gc-facts-toggle" onClick={() => setShowFacts((v) => !v)} aria-expanded={showFacts}>
            {showFacts ? '▾' : '▸'} The basics — only you see these
          </button>
          {showFacts && (
            <ul className="gc-facts">
              {facts.map((f) => (
                <li key={f.id} className={tally.facts.includes(f.id) ? 'is-said' : ''}>
                  <span className="gc-fact-zh">{tally.facts.includes(f.id) ? '✓ ' : ''}{f.zh}</span>
                  <span className="gc-fact-sub">{f.pinyin} · {f.en}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {geo.checks.length > 0 && (
        <ol className="gc-checks" data-testid="geo-call-checks">
          {geo.checks.map((c, ci) => (
            <li key={ci} className="gc-check">
              <p className="gc-check-said">{s.names[c.by] ?? 'Someone'}: “{c.text}”</p>
              <ul className="gc-claims">
                {c.claims.map((cl, k) => {
                  const v = geoClaimVerdict(cl);
                  return (
                    <li key={k} className={`gc-claim is-${v}`} data-testid="geo-call-claim" data-verdict={v}>
                      <span className="gc-claim-mark" aria-hidden="true">{v === 'accurate' ? '✓' : v === 'inaccurate' ? '✗' : '?'}</span>
                      <span className="gc-claim-text">
                        {cl.claim}
                        {v === 'inaccurate' && cl.correction && <span className="gc-claim-fix"> — {cl.correction}</span>}
                        {cl.mark && <span className="gc-claim-tutor"> (tutor’s mark)</span>}
                      </span>
                      {guide && !reveal && (
                        <span className="gc-claim-btns">
                          <button type="button" className={cl.mark === 'accurate' ? 'is-on' : ''} aria-label="Mark right" onClick={() => send({ type: 'geo_mark', check: ci, claim: k, mark: cl.mark === 'accurate' ? null : 'accurate' })} data-testid={`geo-call-mark-right-${ci}-${k}`}>✓</button>
                          <button type="button" className={cl.mark === 'inaccurate' ? 'is-on' : ''} aria-label="Mark wrong" onClick={() => send({ type: 'geo_mark', check: ci, claim: k, mark: cl.mark === 'inaccurate' ? null : 'inaccurate' })} data-testid={`geo-call-mark-wrong-${ci}-${k}`}>✗</button>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}

      {!reveal && (
        <>
          {error && <p className="gc-error" role="alert" data-testid="geo-call-check-error">{error}</p>}
          {can({ type: 'geo_check', text: 'x', claims: [] }) && (
            <div className="gc-input">
              <VoiceTextInput
                surface="geography_recall"
                value={draft}
                onChange={setDraft}
                onSubmit={(a) => void submit(a)}
                submitLabel={busy ? 'Checking…' : 'Check'}
                placeholder={`${region?.hanzi ?? ''}的省会是…`}
                listeningPlaceholder="Listening… say what you know"
                multiline
                disabled={busy}
                testId="geo-call-fact-input"
              />
            </div>
          )}
          {can({ type: 'geo_end' }) && (
            <button type="button" className="act-secondary gc-giveup" onClick={() => send({ type: 'geo_end' })} data-testid="geo-call-facts-done">✓ Done</button>
          )}
        </>
      )}
      {reveal && (
        <div className="gc-end" data-testid="geo-call-end">
          <p className="gc-end-line">{tally.accurate >= GEO_RECALL_TARGET ? `${tally.accurate} accurate — well done! 🎉` : `${tally.accurate} accurate of ${GEO_RECALL_TARGET}`}</p>
          {can({ type: 'next' }) && <button type="button" className="act-primary" onClick={() => act({ type: 'next' })} data-testid="activity-next">Next ▸</button>}
        </div>
      )}
    </div>
  );
}
