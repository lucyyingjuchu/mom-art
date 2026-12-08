# xiaoranart.com — notes for Claude

- The artist's official English name (passport) is **Yuan Chih-Jin**. Never write
  "Yuan Chi-Jing" or any other spelling. Chinese: 袁之靜, art name 曉然 (Xiaoran).
- `/` is the English page (index.html); `/zh/` is generated from it on deploy by
  `scripts/build-zh.js`. Chinese title/description live in that script.
- `scripts/build-static.js` runs after it on every deploy and makes what search engines and AI
  tools read without JavaScript: `/art/<code>/` and `/zh/art/<code>/` for every public artwork
  (code = js/short-code.js, same as `/w/<code>`), the Exhibitions & News, About and CV text written
  into both home pages, `sitemap.xml` and `llms.txt`. All of it is generated, not in git. Locally it
  skips the home pages unless you pass `--home`; if you do, don't commit the filled index.html.
- Which artworks are public and the price of an original are in `js/shared-rules.js`, used by the
  site and the deploy script alike. Change prices there (`ORIGINAL_PRICING`).
- `/w/<code>` (functions/short-link.js) keeps sending people to the lightbox; leave it that way.
- Wording: say 水墨畫 (ink painting), not 國畫, in anything the site writes itself. Official names of
  past exhibitions, courses and societies (data/exhibitions.json, data/cv.json) stay as they were.
- Colours: use only the variables in `css/palette.css` (paper, ink, seal red, Radix Bronze scale). Do not add new hex values.
- After any styling change, check hover, focus and selected states, not only the resting page.
- After adding artworks, run `python3 scripts/build-placeholders.py` to refresh the blurred previews.
- After adding artwork text, run `python3 scripts/normalize-punctuation.py` so Chinese descriptions use full-width punctuation.
- After adding artwork text, also run `python3 scripts/break-verses.py` to give regular verse its line breaks.
- Dates on news and exhibitions use one format, in `data/*.json` text as well as on the page. Chinese: `2026.11.01`, `11.01` when the year is clear, `2026.11` for a month, `2026.11.01 – 11.25` or `08.27 – 11.01` for a range. English: `Nov 1, 2026`, `Nov 1` when the year is clear, `Nov 2026` for a month. Press headlines stay as published.
