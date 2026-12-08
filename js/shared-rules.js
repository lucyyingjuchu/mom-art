// Rules used both in the browser and by the deploy script (scripts/build-static.js),
// so the gallery, the lightbox and the static artwork pages always agree.
//   - ORIGINAL_PRICING / originalPrice: the price of an original painting
//   - isPublicReady: which artworks are shown publicly
//   - cvListHTML: one CV list on the About page
(function (root) {
    // Prices of originals. Change them here; the lightbox, the inquiry form and the
    // artwork pages all follow on the next deploy.
    const ORIGINAL_PRICING = {
        showPrices: true,         // false hides every price
        ntdPerUnit: 35000,        // NT$ per unit (Chinese site)
        usdPerUnit: 1200,         // US$ per unit (English site)
        unitCm: 30,               // one unit is 30 × 30 cm
        onRequestFromUnits: 30    // this many units or more: "price on request"
    };

    // Price of an original: { ntd, usd }, or null when it is "price on request".
    // A number in the artwork's own price field (admin page / Excel) wins; any other
    // text there, a missing or framed size, or a very large work means on request.
    function originalPrice(artwork) {
        const rule = ORIGINAL_PRICING;
        const manual = String(artwork.price ?? '').trim();
        let units;
        if (manual) {
            const ntd = /^[\d,\s]+$/.test(manual) ? parseInt(manual.replace(/\D/g, ''), 10) : 0;
            units = ntd / rule.ntdPerUnit;
        } else {
            units = (parseFloat(artwork.heightCm) * parseFloat(artwork.widthCm)) / (rule.unitCm * rule.unitCm);
            if (artwork.sizeIncludesFrame || units >= rule.onRequestFromUnits) return null;
        }
        if (!units) return null;
        return {
            ntd: Math.round((units * rule.ntdPerUnit) / 1000) * 1000,
            usd: Math.round((units * rule.usdPerUnit) / 100) * 100
        };
    }

    // Is this artwork finished enough to show publicly? (title and a real picture,
    // not hidden, not a draft). Works without a picture appear once one is added.
    function hasRealImage(artwork) {
        const image = String(artwork.image || '').trim();
        const high = String(artwork.imageHigh || '').trim();
        const raw = artwork.image;
        return Boolean((image || high) && raw && !String(raw).includes('placeholder'));
    }

    function isPublicReady(artwork) {
        if (!artwork) return false;
        if (artwork.hidden === true || artwork.hidden === 'true') return false;
        if (String(artwork.status || '').toLowerCase() === 'draft') return false;
        if (!String(artwork.title || '').trim()) return false;
        return hasRealImage(artwork);
    }

    // One CV list: "2024 text" shows the year in its own column; 迄今 / Present gets a badge
    function cvListHTML(sectionId, items, currentLabel, thisYear) {
        const esc = (str) => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        return `<ul class="cv-list">${items.map(item => {
            const m = String(item).match(/^(\d{4})\s+(.*)$/);
            const isCurrent = /迄今|Present/.test(item) || sectionId === 'positions';
            const recent = m && (thisYear - parseInt(m[1], 10) <= 2);
            const year = m ? `<span class="cv-year">${m[1]}</span>` : '';
            const badge = isCurrent && sectionId !== 'positions' ? `<span class="cv-badge">${esc(currentLabel)}</span>` : '';
            return `<li class="${recent ? 'cv-recent' : ''}">${year}<span class="cv-text">${esc(m ? m[2] : item)}${badge}</span></li>`;
        }).join('')}</ul>`;
    }

    const api = { ORIGINAL_PRICING, originalPrice, hasRealImage, isPublicReady, cvListHTML };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.SharedRules = api;
})(this);
