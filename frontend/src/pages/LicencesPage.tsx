import { Link } from 'react-router-dom';
import { GEO_PHOTOS, geoPlace } from '@shared/geography';
import './PrivacyPage.css';

/**
 * Public "About → Licences" (/about/licences; Settings → About): the open data the app is
 * built on and its licences. The character dictionary (scripts/build-char-dict.ts →
 * worker/char-dict/, served by GET /api/chars) is an adapted work of the three dictionary
 * sources below and is shared under the same terms.
 */
export function LicencesPage() {
  return (
    <main className="privacy-page">
      <article className="privacy-card">
        <header className="privacy-head">
          <span className="privacy-hanzi" aria-hidden="true">字</span>
          <h1>About &amp; licences</h1>
          <p className="privacy-sub">Open data and code this app is built on.</p>
        </header>

        <h2>Character dictionary</h2>
        <p>
          Tapping a character on a card shows dictionary data built from three open sources. The combined
          dataset is available under the same terms (CC BY-SA 4.0 for the word data, LGPL-3.0 for the
          character data); the script that builds it is <code>scripts/build-char-dict.ts</code> in the app’s source.
        </p>
        <ul>
          <li>
            <strong>CC-CEDICT</strong> — readings, words and English glosses. © MDBG and the CC-CEDICT
            contributors,{' '}
            <a href="https://www.mdbg.net/chinese/dictionary?page=cedict" target="_blank" rel="noreferrer">mdbg.net</a>,
            licensed{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
            Glosses are shortened and pinyin converted to tone marks.
          </li>
          <li>
            <strong>Make Me a Hanzi</strong> (<code>dictionary.txt</code>) — definitions, radicals,
            decompositions, etymology hints and stroke counts, derived from Unihan and CJKlib. ©
            Shaunak Kishore,{' '}
            <a href="https://github.com/skishore/makemeahanzi" target="_blank" rel="noreferrer">github.com/skishore/makemeahanzi</a>,
            licensed{' '}
            <a href="https://www.gnu.org/licenses/lgpl-3.0.html" target="_blank" rel="noreferrer">GNU LGPL 3.0</a>.
          </li>
          <li>
            <strong>wordfreq</strong> — word frequencies (word order and character frequency rank on the character sheet, and the shipped word list behind “Most common first” when ordering new cards). ©
            Robyn Speer and contributors,{' '}
            <a href="https://github.com/rspeer/wordfreq" target="_blank" rel="noreferrer">github.com/rspeer/wordfreq</a>,
            data licensed{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
          </li>
        </ul>

        <h2>Word tags</h2>
        <p>The tags under a card’s meaning (part of speech, register, measure word, HSK level) come from CC-CEDICT and:</p>
        <ul>
          <li>
            <strong>HanLP</strong> (<code>CoreNatureDictionary.txt</code>) — parts of speech. © hankcs,{' '}
            <a href="https://github.com/hankcs/HanLP" target="_blank" rel="noreferrer">github.com/hankcs/HanLP</a>, licensed{' '}
            <a href="https://www.apache.org/licenses/LICENSE-2.0" target="_blank" rel="noreferrer">Apache 2.0</a>.
          </li>
          <li>
            <strong>jieba</strong> (<code>dict.txt</code>) — parts of speech for words HanLP lacks. © Sun Junyi,{' '}
            <a href="https://github.com/fxsjy/jieba" target="_blank" rel="noreferrer">github.com/fxsjy/jieba</a>, MIT licence.
          </li>
          <li>
            <strong>Complete HSK Vocabulary</strong> — HSK 3.0 levels. © Yanis Zafirópulos,{' '}
            <a href="https://github.com/drkameleon/complete-hsk-vocabulary" target="_blank" rel="noreferrer">github.com/drkameleon/complete-hsk-vocabulary</a>, MIT licence.
          </li>
        </ul>

        <h2>Handwriting</h2>
        <ul>
          <li>
            Stroke data: <a href="https://github.com/chanind/hanzi-writer-data" target="_blank" rel="noreferrer">hanzi-writer-data</a>{' '}
            from Make Me a Hanzi, derived from fonts by Arphic Technology —{' '}
            <a href="/strokes/ARPHICPL.TXT" target="_blank" rel="noreferrer">Arphic Public License</a>.
          </li>
          <li>
            Stroke checking adapted from <a href="https://github.com/chanind/hanzi-writer" target="_blank" rel="noreferrer">Hanzi Writer</a> (MIT).
          </li>
        </ul>

        <h2>China map</h2>
        <ul>
          <li>
            Province outlines: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a> (1:10m admin-1), public domain.
          </li>
          <li>
            City points: <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">GeoNames</a>, licensed{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.
          </li>
        </ul>
        <h3>Pictures of places</h3>
        <p>
          From <a href="https://commons.wikimedia.org/" target="_blank" rel="noreferrer">Wikimedia Commons</a>, each cropped and
          made smaller for the app. A picture under a CC BY-SA licence stays under that licence here.
        </p>
        <ul data-testid="licences-photos">
          {Object.entries(GEO_PHOTOS).map(([id, p]) => (
            <li key={id}>
              <span lang="zh-CN">{geoPlace(id)?.hanzi}</span> — <a href={p.source} target="_blank" rel="noreferrer">{p.title}</a>, {p.author},{' '}
              {p.licence_url ? <a href={p.licence_url} target="_blank" rel="noreferrer">{p.licence}</a> : p.licence}
            </li>
          ))}
        </ul>

        <p className="privacy-back">
          <Link to="/privacy">Privacy policy</Link> · <Link to="/">Back to the app</Link>
        </p>
      </article>
    </main>
  );
}
