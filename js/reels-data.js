// The Reels that have gone out, newest first, for Exhibitions & News › 短影音.
// Reels go out at 07:00 Taiwan time: counting back 7 hours makes the day turn over then.
window.postedReels = function (reels) {
    const today = new Date(Date.now() - 7 * 3600e3).toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });   // YYYY-MM-DD
    return reels.filter(r => r.date <= today);
};
