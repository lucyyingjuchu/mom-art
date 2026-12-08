// Builds the pages that search engines and AI tools can read without running JavaScript.
// Runs on every Netlify deploy, after scripts/build-zh.js (see netlify.toml [build] command),
// so a new or edited artwork, CV line, exhibition or news item is picked up automatically.
//
//   /art/<code>/ and /zh/art/<code>/   one page per public artwork (English / Chinese)
//   index.html, zh/index.html          Exhibitions & News, About and CV written into the page;
//                                      the scripts then draw exactly the same HTML over it
//   sitemap.xml, llms.txt              generated from the same data
//   css/site-inline.css                the home page's own <style>, shared by the artwork pages
//
// <code> is the short code of js/short-code.js, the same one /w/<code> uses, so it never changes.
// Which artworks are public, and the price of an original, come from js/shared-rules.js,
// the same rules the gallery and lightbox use.
// Like build-zh.js, it stops with a message if index.html no longer has what it looks for,
// so a later change can't quietly produce broken pages (Netlify then keeps the last good deploy).

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');

const { shortCode } = require('../js/short-code.js');
const Rules = require('../js/shared-rules.js');

const root = path.join(__dirname, '..');
const SITE = 'https://xiaoranart.com';
const ARTIST_ID = `${SITE}/#artist`;
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const readJSON = (file) => JSON.parse(read(file));
const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
};
const fail = (message) => { console.error(`build-static: ${message}`); process.exit(1); };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// JSON inside <script>: "</" must not end the script early
const jsonLD = (obj) => JSON.stringify(obj, null, 1).replace(/<\//g, '<\\/');

// ---------- Data ----------
const LANG = vm.runInNewContext(read('js/languages.js') + ';LANGUAGE_DATA');
const allArtworks = readJSON('data/artworks.json');
const allIds = allArtworks.map((a) => a.id);
const artworks = allArtworks.filter(Rules.isPublicReady);
const placeholders = fs.existsSync(path.join(root, 'data/placeholders.json')) ? readJSON('data/placeholders.json') : {};
const printsData = readJSON('data/finerworks_ready_artworks.json');

function t(lang, key) {
    const value = key.split('.').reduce((obj, k) => (obj == null ? undefined : obj[k]), LANG[lang]);
    if (value === undefined) fail(`missing text ${lang}.${key} in js/languages.js`);
    return value;
}

// Same as textFor() in js/lightbox.js: a missing translation falls back to the other language
function textFor(artwork, field, lang) {
    return lang === 'zh'
        ? (artwork[field] || artwork[field + 'En'] || '')
        : (artwork[field + 'En'] || artwork[field] || '');
}
const isZhText = (artwork, field, lang) => lang === 'en' && !artwork[field + 'En'] && Boolean(artwork[field]);

// Same as fillDetails() in js/lightbox.js
function sizeText(artwork, lang) {
    const zh = lang === 'zh';
    if (artwork.heightCm && artwork.widthCm) {
        let size = `${artwork.heightCm} × ${artwork.widthCm} cm`;
        if (!zh && artwork.heightInches && artwork.widthInches) size += ` (${artwork.heightInches}″ × ${artwork.widthInches}″)`;
        if (artwork.sizeIncludesFrame) size += zh ? '（含框）' : ' (framed)';
        return size;
    }
    return artwork.sizeCm || '';
}
const yearOf = (artwork) => (/\d/.test(artwork.year || '') ? String(artwork.year) : '');
const available = (artwork) => !(artwork.available === false || artwork.available === 'false');
const sitePath = (p) => '/' + String(p || '').replace(/^\.?\//, '');
const codeOf = (artwork) => shortCode(artwork.id, allIds);
const pageURL = (artwork, lang) => `${SITE}${lang === 'zh' ? '/zh' : ''}/art/${codeOf(artwork)}/`;

// Width and height of a JPEG, read from its header, so the page reserves the right space
function jpegSize(file) {
    try {
        const buf = fs.readFileSync(file);
        let i = 2;
        while (i < buf.length) {
            if (buf[i] !== 0xff) return null;
            const marker = buf[i + 1];
            const len = buf.readUInt16BE(i + 2);
            if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
                return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
            }
            i += 2 + len;
        }
    } catch (e) { /* missing file: fall back below */ }
    return null;
}

function imageFor(artwork) {
    const src = artwork.imageHigh || artwork.image;
    const size = jpegSize(path.join(root, src.replace(/^\.?\//, '')));
    if (size) return { src: sitePath(src), ...size };
    const ratio = parseFloat(artwork.imageRatio) || 0.75;   // width / height
    return { src: sitePath(src), width: 1200, height: Math.round(1200 / ratio) };
}

// ---------- Pieces copied from index.html ----------
let indexHTML = read('index.html');

const styleMatch = indexHTML.match(/<style>([\s\S]*?)<\/style>/);
if (!styleMatch) fail('no <style> block in index.html');
write('css/site-inline.css', '/* Generated on deploy by scripts/build-static.js from the <style> block in index.html. Do not edit. */\n' + styleMatch[1]);

const fontsLink = (indexHTML.match(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/) || [])[0];
if (!fontsLink) fail('no Google Fonts link in index.html');
const logoImg = (indexHTML.match(/<img src="[^"]*logo[^"]*"[^>]*class="header-logo"[\s\S]*?>/) || [])[0];
if (!logoImg) fail('no header logo in index.html');
const navKeys = [...indexHTML.matchAll(/<button class="nav-btn[^"]*" data-nav="(\w+)"/g)].map((m) => m[1]);
if (navKeys.length < 2) fail('no nav buttons in index.html');
const NAV_TEXT = { gallery: 'nav.gallery', news: 'nav.exhibitions', about: 'nav.about', faq: 'nav.faq' };

function headerHTML(lang, otherHref) {
    const [name, studio] = t(lang, 'header.title').split(' - ');
    const home = lang === 'zh' ? '/zh/' : '/';
    return `
    <header>
        <div class="header-icons">
            <a class="header-icon language-toggle" href="${otherHref}" hreflang="${lang === 'zh' ? 'en' : 'zh-Hant'}" lang="${lang === 'zh' ? 'en' : 'zh-Hant'}"
               onclick="document.cookie='nf_lang=${lang === 'zh' ? 'en' : 'zh'}; path=/; max-age=31536000; SameSite=Lax'">${lang === 'zh' ? 'En' : '中'}</a>
        </div>
        <a class="logo-title-container" href="${home}">
            ${logoImg.replace(/src="\.\//, 'src="/')}
            <div class="title-text">
                <p class="logo"><span class="logo-name">${esc(name)}</span>${studio ? `<span class="logo-sep"> - </span><span class="logo-studio">${esc(studio)}</span>` : ''}</p>
                <div class="subtitle">${esc(t(lang, 'header.subtitle'))}</div>
            </div>
        </a>
    </header>
    <nav>
        <div class="nav-container">
            ${navKeys.map((key) => `<a class="nav-btn${key === 'gallery' ? ' active' : ''}" data-nav="${key}" href="${home}${key === 'gallery' ? '' : `?section=${key}`}">${esc(t(lang, NAV_TEXT[key] || 'nav.' + key))}</a>`).join('\n            ')}
        </div>
    </nav>`;
}

// ---------- Artwork pages ----------
function artworkJSONLD(artwork, lang) {
    const url = pageURL(artwork, lang);
    const img = imageFor(artwork);
    const title = textFor(artwork, 'title', lang);
    const other = textFor(artwork, 'title', lang === 'zh' ? 'en' : 'zh');
    const node = {
        '@context': 'https://schema.org',
        '@type': 'VisualArtwork',
        '@id': `${SITE}/art/${codeOf(artwork)}/#artwork`,
        name: title,
        url,
        inLanguage: lang === 'zh' ? 'zh-Hant' : 'en',
        image: SITE + img.src,
        creator: { '@type': 'Person', '@id': ARTIST_ID, name: '袁之靜', alternateName: ['Yuan Chih-Jin', '曉然', 'Xiaoran'] },
        isPartOf: { '@id': `${SITE}/#website` }
    };
    if (other && other !== title) node.alternateName = other;
    const description = textFor(artwork, 'description', lang).trim();
    if (description) node.description = description;
    if (yearOf(artwork)) node.dateCreated = yearOf(artwork);
    const form = textFor(artwork, 'format', lang);
    if (form) node.artform = form;
    if (parseFloat(artwork.heightCm) && parseFloat(artwork.widthCm)) {
        node.height = { '@type': 'QuantitativeValue', value: parseFloat(artwork.heightCm), unitCode: 'CMT' };
        node.width = { '@type': 'QuantitativeValue', value: parseFloat(artwork.widthCm), unitCode: 'CMT' };
    }
    // A price only where the lightbox shows one: available, prices shown, not "on request"
    const price = Rules.ORIGINAL_PRICING.showPrices && available(artwork) ? Rules.originalPrice(artwork) : null;
    if (price) {
        node.offers = {
            '@type': 'Offer',
            price: lang === 'zh' ? price.ntd : price.usd,
            priceCurrency: lang === 'zh' ? 'TWD' : 'USD',
            availability: 'https://schema.org/InStock',
            url
        };
    }
    return node;
}

function metaDescription(artwork, lang) {
    const text = textFor(artwork, 'description', lang).replace(/\s*\n\s*/g, lang === 'zh' ? '' : ' ').trim();
    if (text) return text.length > 150 ? text.slice(0, 149) + '…' : text;
    const facts = [yearOf(artwork), sizeText(artwork, lang)].filter(Boolean).join(lang === 'zh' ? '，' : ', ');
    return lang === 'zh'
        ? `袁之靜（曉然）作品《${textFor(artwork, 'title', 'zh')}》${facts ? '，' + facts : ''}。`
        : `“${textFor(artwork, 'title', 'en')}” by Yuan Chih-Jin (Xiaoran)${facts ? ', ' + facts : ''}.`;
}

function artworkPage(artwork, lang) {
    const zh = lang === 'zh';
    const code = codeOf(artwork);
    const url = pageURL(artwork, lang);
    const enURL = pageURL(artwork, 'en');
    const zhURL = pageURL(artwork, 'zh');
    const title = textFor(artwork, 'title', lang) || (zh ? '未命名' : 'Untitled');
    const docTitle = zh ? `${title}｜袁之靜（曉然）` : `${title} | Yuan Chih-Jin (Xiaoran)`;
    const img = imageFor(artwork);
    const blur = placeholders[artwork.id];
    const description = textFor(artwork, 'description', lang);
    const lines = description.split('\n').filter((line) => line.trim());
    const note = (zh ? (artwork.curatorNote || artwork.curatorNoteEn) : (artwork.curatorNoteEn || artwork.curatorNote)) || '';
    const noteZh = !zh && !artwork.curatorNoteEn && artwork.curatorNote;
    const zhAttr = (flag) => (flag ? ' lang="zh-Hant"' : '');
    const form = textFor(artwork, 'format', lang);
    const facts = [
        [t(lang, 'lightbox.yearLabel'), yearOf(artwork)],
        [t(lang, 'lightbox.dimensionsLabel'), sizeText(artwork, lang)],
        [t(lang, 'lightbox.formatLabel'), form]
    ].filter(([, value]) => value);

    // Collecting: the same words the lightbox and its inquiry form use
    let collecting;
    if (!available(artwork)) {
        collecting = `<p class="art-status art-sold">${esc(t(lang, 'lightbox.soldStatus'))}</p>`;
    } else if (Rules.ORIGINAL_PRICING.showPrices) {
        const price = Rules.originalPrice(artwork);
        const main = !price ? t(lang, 'lightbox.priceOnRequest')
            : zh ? `NT$${price.ntd.toLocaleString('en-US')}` : `US$${price.usd.toLocaleString('en-US')}`;
        collecting = `<p class="art-price"><span class="art-price-label">${esc(t(lang, 'lightbox.priceLabel'))}</span> ${esc(main)}</p>
                <p class="art-price-note">${esc(t(lang, 'lightbox.priceNote'))}</p>`;
    } else {
        collecting = '';
    }
    // Prints are sold on the English site only, for works that have print sizes (js/shopping.js)
    const hasPrints = !zh && ((printsData[artwork.id] || {}).recommended_sizes || []).length > 0;
    const gallery = `${zh ? '/zh/' : '/'}?artwork=${encodeURIComponent(artwork.id)}`;

    return `<!DOCTYPE html>
<html lang="${zh ? 'zh-Hant' : 'en'}">
<head>
    <meta charset="UTF-8">
    <!-- Generated on deploy by scripts/build-static.js from data/artworks.json. Do not edit. -->
    <script src="/js/analytics.js"></script>
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${esc(docTitle)}</title>
    <link rel="icon" type="image/x-icon" href="/images/logo/text_white/favicon.ico">
    <meta name="description" content="${esc(metaDescription(artwork, lang))}">
    <meta name="author" content="袁之靜 Yuan Chih-Jin">
    <link rel="canonical" href="${url}">
    <link rel="alternate" hreflang="en" href="${enURL}">
    <link rel="alternate" hreflang="zh" href="${zhURL}">
    <link rel="alternate" hreflang="x-default" href="${enURL}">
    <meta property="og:type" content="article">
    <meta property="og:site_name" content="${zh ? '曉然文化藝術' : 'Xiaoran Cultural Arts'}">
    <meta property="og:title" content="${esc(docTitle)}">
    <meta property="og:description" content="${esc(metaDescription(artwork, lang))}">
    <meta property="og:url" content="${url}">
    <meta property="og:image" content="${SITE}${img.src}">
    <meta property="og:locale" content="${zh ? 'zh_TW' : 'en_US'}">
    <meta name="twitter:card" content="summary_large_image">
    <script type="application/ld+json">
${jsonLD(artworkJSONLD(artwork, lang))}
    </script>
    <link rel="stylesheet" href="/css/palette.css">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    ${fontsLink}
    <link rel="stylesheet" href="/css/site-inline.css">
    <link rel="stylesheet" href="/css/lightbox.css">
    <link rel="stylesheet" href="/css/buttons.css">
    <link rel="stylesheet" href="/css/mobile.css">
    <link rel="stylesheet" href="/css/artwork-page.css">
</head>
<body class="art-page-body">
${headerHTML(lang, zh ? enURL.replace(SITE, '') : zhURL.replace(SITE, ''))}

    <main class="art-page">
        <article class="art-sheet${img.width / img.height > 1.6 ? ' art-wide' : ''}" data-code="${code}">
            <figure class="art-figure">
                <img src="${esc(img.src)}" width="${img.width}" height="${img.height}" alt="${esc(title)}"
                     ${blur ? `style="background-image: url('${blur}')"` : ''} fetchpriority="high">
            </figure>
            <div class="art-info">
                <h1 class="artwork-title"${zhAttr(isZhText(artwork, 'title', lang))}>${esc(title)}</h1>
                ${facts.length ? `<dl class="art-facts">${facts.map(([label, value]) => `
                    <div><dt>${esc(label)}</dt><dd${zhAttr(label === t(lang, 'lightbox.formatLabel') && !zh && !artwork.formatEn)}>${esc(value)}</dd></div>`).join('')}
                </dl>` : ''}
                ${lines.length ? `<div class="artwork-description"${zhAttr(isZhText(artwork, 'description', lang))}>${lines.map((line) => `<span class="verse-line">${esc(line)}</span>`).join('')}</div>` : ''}
                ${note.trim() ? `<div class="artwork-note"><p class="artwork-note-text"${zhAttr(noteZh)}>${esc(note.trim())}</p></div>` : ''}
                <div class="art-collect">
                ${collecting}
                ${hasPrints ? `<p class="art-prints">${esc(t(lang, 'shopping.printsTeaser'))}</p>` : ''}
                </div>
                <a class="art-open" href="${esc(gallery)}">${zh ? '在藝廊中觀看' : 'View in the gallery'}</a>
            </div>
        </article>
    </main>
</body>
</html>
`;
}

// ---------- Home pages: write the text in before JavaScript ----------
// story-media.js runs here unchanged, against a tiny stand-in for the browser,
// so the HTML written into the page is exactly what it draws itself on load.
async function storyMediaHTML(lang) {
    const elements = {};
    const element = (id) => (elements[id] = elements[id] || {
        id, innerHTML: '', classes: new Set(),
        classList: { add(c) { this._el.classes.add(c); }, toggle() {}, contains: () => false },
        querySelectorAll: () => [], querySelector: () => null, addEventListener() {}
    });
    const data = {};
    for (const f of ['exhibitions', 'updates', 'press', 'cv', 'reels']) data[`./data/${f}.json`] = readJSON(`data/${f}.json`);
    const cvLists = {};
    const portfolio = {
        currentLanguage: lang,
        t: (key) => t(lang, key),
        getArtwork: (id) => artworks.find((a) => a.id === id),
        updateAboutListContent: (key, items) => {
            cvLists[key] = Rules.cvListHTML(key, items, t(lang, 'about.currentBadge'), new Date().getFullYear());
        }
    };
    const sandbox = {
        portfolio, URLSearchParams, console: { warn() {}, log() {}, error: console.error },
        location: { search: '' },
        document: {
            readyState: 'complete',
            getElementById: (id) => { const el = element(id); el.classList._el = el; return el; },
            addEventListener() {}, createElement: () => ({}), head: { appendChild() {} }
        },
        fetch: async (p) => ({ ok: Boolean(data[p]), status: data[p] ? 200 : 404, json: async () => data[p] })
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('js/reels-data.js'), sandbox);
    vm.runInContext(read('js/story-media.js'), sandbox);
    for (let i = 0; i < 50 && !(elements.newsPage && elements.newsPage.innerHTML); i++) {
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const news = elements.newsPage;
    if (!news || !news.innerHTML) fail('story-media.js did not draw the Exhibitions & News page');
    // The tab story-media.js shows first; the others start hidden, as it does on load
    const first = (news.innerHTML.match(/data-tab="(\w+)"/) || [])[1];
    const shown = /data-panel="news"/.test(news.innerHTML) ? 'news' : first;
    const newsHTML = news.innerHTML.replace(/class="news-block"((?: id="[^"]*")? data-panel="(\w+)")/g,
        (m, rest, panel) => (panel === shown ? m : `class="news-block subtab-hidden"${rest}`));
    return { newsHTML, newsClasses: [...news.classes], aboutVideo: (elements.aboutVideo || {}).innerHTML || '', cvLists };
}

// Fill an element by id. The generated part sits between <!--static--> markers,
// so running the build again replaces it instead of adding a second copy.
function fill(html, id, content, extraClasses = []) {
    const open = new RegExp(`<(\\w+)([^>]*\\bid="${id}"[^>]*)>`);
    const m = html.match(open);
    if (!m) fail(`no element with id="${id}" in index.html`);
    const [tag, tagName, attrs] = m;
    const start = m.index + tag.length;
    const marked = new RegExp(`^<!--static-->[\\s\\S]*?<!--/static-->`);
    const rest = html.slice(start);
    let after;
    if (marked.test(rest)) {
        after = rest.replace(marked, '');
    } else {
        // First run: only text or comments may sit inside (what index.html has in the repo)
        const inner = rest.match(new RegExp(`^(?:[^<]|<!--[\\s\\S]*?-->)*(?=</${tagName}>)`));
        if (!inner) fail(`element id="${id}" in index.html is not empty; leave it empty for the build to fill`);
        after = rest.slice(inner[0].length);
    }
    let newTag = tag;
    if (extraClasses.length) {
        newTag = /\bclass="/.test(attrs)
            ? tag.replace(/\bclass="([^"]*)"/, (c, cls) => `class="${[...new Set([...cls.split(/\s+/).filter(Boolean), ...extraClasses])].join(' ')}"`)
            : tag.replace(/>$/, ` class="${extraClasses.join(' ')}">`);
    }
    return html.slice(0, m.index) + newTag + `<!--static-->${content}<!--/static-->` + after;
}

function replaceAll(html, pattern, make, what) {
    let count = 0;
    const out = html.replace(pattern, (...args) => { count++; return make(count - 1, ...args); });
    if (!count) fail(`not found in index.html: ${what}`);
    return out;
}

async function buildHome(file, lang) {
    let html = read(file);
    const story = await storyMediaHTML(lang);

    // Text that portfolio.js sets with textContent; written in the same form it produces
    html = replaceAll(html, /(<button class="nav-btn[^"]*" data-nav="(\w+)"[^>]*>)[^<]*(<\/button>)/g,
        (i, m, open, key, close) => `${open}${esc(t(lang, NAV_TEXT[key] || 'nav.' + key))}${close}`, 'nav buttons');
    html = replaceAll(html, /(<div class="subtitle">)(?:[^<]|<!--[\s\S]*?-->)*(<\/div>)/,
        (i, m, open, close) => `${open}${esc(t(lang, 'header.subtitle'))}${close}`, 'header subtitle');
    const cvTitles = ['educationTitle', 'awardsTitle', 'publicationsTitle', 'teachingTitle', 'positionsTitle', 'pastPositionsTitle'];
    // portfolio.js keeps the first word as an icon, so the text starts with a space, as it does there
    html = replaceAll(html, /(<h3 class="section-header">)[^<]*(<\/h3>)/g,
        (i, m, open, close) => `${open}${cvTitles[i] ? ' ' + esc(t(lang, 'about.' + cvTitles[i])) : ''}${close}`, 'CV section headers');

    html = fill(html, 'artistIntroTitle', esc(t(lang, 'about.mainTitle')));
    html = fill(html, 'artistSubtitle', esc(t(lang, 'about.mainSubtitle')));
    html = fill(html, 'artistQuote', esc(t(lang, 'about.quote')));
    html = fill(html, 'artistStory', t(lang, 'about.story').map((p) => `<p>${esc(p)}</p>`).join(''));
    html = fill(html, 'aboutVideo', story.aboutVideo);
    for (const [key, list] of Object.entries(story.cvLists)) html = fill(html, key, list);
    html = fill(html, 'newsPage', story.newsHTML, story.newsClasses);
    write(file, html);
}

// ---------- sitemap.xml and llms.txt ----------
function lastChanged(files) {
    try {
        const out = execSync(`git log -1 --format=%cs -- ${files.join(' ')}`, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(out)) return out;
    } catch (e) { /* no git history: leave lastmod out */ }
    return '';
}

function sitemap() {
    const homeDate = lastChanged(['index.html', 'js/languages.js', 'data/cv.json', 'data/exhibitions.json', 'data/press.json', 'data/updates.json']);
    const pair = (en, zh, lastmod) => [en, zh].map((loc) => `  <url>
    <loc>${loc}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}
    <xhtml:link rel="alternate" hreflang="en" href="${en}"/>
    <xhtml:link rel="alternate" hreflang="zh" href="${zh}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${en}"/>
  </url>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generated on deploy by scripts/build-static.js. Do not edit. -->
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pair(`${SITE}/`, `${SITE}/zh/`, homeDate)}
${artworks.map((a) => pair(pageURL(a, 'en'), pageURL(a, 'zh'))).join('\n')}
</urlset>
`;
}

function llmsTxt() {
    const lineFor = (a) => {
        const zhTitle = a.title;
        const enTitle = a.titleEn && a.titleEn !== a.title ? a.titleEn : '';
        const facts = [yearOf(a), sizeText(a, 'en')].filter(Boolean).join(', ');
        return `- [${zhTitle}${enTitle ? ` / ${enTitle}` : ''}](${pageURL(a, 'en')})${facts ? `: ${facts}` : ''} (中文: ${pageURL(a, 'zh')})`;
    };
    return `# 袁之靜（曉然）Yuan Chih-Jin (Xiaoran)

> ${t('en', 'about.mainSubtitle')}. ${LANG.en.about.story[0]}

${t('zh', 'about.mainSubtitle')}。${LANG.zh.about.story[0]}

Official website of Yuan Chih-Jin (袁之靜, art name 曉然 Xiaoran). Every page is available in English and in Traditional Chinese.

## Main pages

- [Gallery, exhibitions, news and biography (English)](${SITE}/)
- [藝廊、展覽・消息、關於（中文）](${SITE}/zh/)
- [Sitemap](${SITE}/sitemap.xml)

## Artworks

Each artwork page gives the title, year, size, format, the artist's own poem or commentary, and the image.

${artworks.map(lineFor).join('\n')}
`;
}

// ---------- Run ----------
(async () => {
    if (!fs.existsSync(path.join(root, 'zh/index.html'))) fail('run scripts/build-zh.js first (zh/index.html is missing)');

    // Clear old artwork pages first, so a removed or hidden work does not linger
    for (const dir of ['art', 'zh/art']) fs.rmSync(path.join(root, dir), { recursive: true, force: true });
    for (const artwork of artworks) {
        for (const lang of ['en', 'zh']) {
            write(`${lang === 'zh' ? 'zh/' : ''}art/${codeOf(artwork)}/index.html`, artworkPage(artwork, lang));
        }
    }
    // The home pages are filled in place. That is meant for the deploy copy only, so on your
    // own computer it happens only with --home (then don't commit index.html afterwards).
    if (process.env.NETLIFY === 'true' || process.argv.includes('--home')) {
        await buildHome('index.html', 'en');
        await buildHome('zh/index.html', 'zh');
    } else {
        console.log('build-static: home pages left as they are (not on Netlify; pass --home to fill them)');
    }
    write('sitemap.xml', sitemap());
    write('llms.txt', llmsTxt());
    console.log(`build-static: ${artworks.length} artworks × 2 languages, home pages, sitemap.xml, llms.txt`);
})().catch((e) => fail(e.stack || e.message));
