'use strict';
(() => {
    if (!window.roomChecks) return;
    const rooms = window.roomChecks.rooms;
    const root = 'assets/repair/';
    const get = id => document.getElementById(id);
    const format = n => n.toLocaleString('en-US');
    const names = {dorm:'Dorm', sunroom:'Sunroom', bedroom:'Bedroom'};
    const tips = {
        dorm: 'Look along the bed and window. The repair filled part of the missing bed surface and reconstructed the view past the curtain.',
        bedroom: 'The lamp, panda and flower cushion passed the object checks. Most remaining gaps are near the frame boundary.',
        sunroom: 'Look at the stool rails and the gap under the table. A double edge remains on the stool.'
    };
    const objectTips = {
        dorm: 'The desk, chair, pillow and bed gained surfaces. The white lamp stayed unchanged. The window is still missing part of the background.',
        bedroom: 'The lamp, panda and flower cushion gained surfaces behind their visible parts. The count below the opacity threshold did not change.',
        sunroom: 'The yellow stool gained side rails. The four-view gap count changed by just 14 pixels at this stage.'
    };
    let stageOnRight = 'final';
    function frame() {
        // Both RGB renders and both measured opacity masks share one transform.
        const large = Math.abs(angle) === 22;
        const crops = {
            dorm: angle < 0 ? [.74, .19, .15] : [.68, .09, .1],
            sunroom: angle < 0 ? [.8, .135, .185] : [.7, .13, .16],
            bedroom: angle < 0 ? [.67, .135, .18] : [.68, .16, .10]
        };
        const [fraction, x, y] = get('full').checked ? [1, 0, 0] :
            large ? crops[room] : angle === 0 ? [1, 0, 0] : [.86, .07, .07];
        const el = document.querySelector('.study');
        el.style.setProperty('--zoom', 1/fraction);
        el.style.setProperty('--x', (-100*x)+'%');
        el.style.setProperty('--y', (-100*y)+'%');
    }
    let room = 'dorm';
    let angle = -22;
    const mark = get('mark');
    const pair = get('study-pair');
    const status = get('frame-status');
    const retry = get('retry-frame');
    let revision = 0;
    // A slow or stale image must never look like evidence for the newly selected pose.
    async function waitForPair() {
        const token = ++revision;
        const images = [...pair.querySelectorAll('.camera img:not([hidden])')];
        pair.setAttribute('aria-busy','true');
        pair.classList.remove('failed');
        retry.hidden = status.hidden = true;
        status.querySelector('span').textContent = 'Loading view…';
        const timer = setTimeout(() => { if (revision === token) status.hidden = false; }, 180);
        try {
            await Promise.all(images.map(image => image.decode()));
            if (token === revision) status.hidden = true;
        } catch {
            if (token !== revision) return;
            pair.classList.add('failed');
            status.querySelector('span').textContent = 'View unavailable.';
            retry.hidden = status.hidden = false;
        } finally {
            clearTimeout(timer);
            if (token === revision) pair.setAttribute('aria-busy','false');
        }
    }
    retry.onclick = () => {
        for (const image of pair.querySelectorAll('.camera img')) {
            if (!image.naturalWidth) image.src = image.getAttribute('src');
        }
        waitForPair();
    };
    function show() {
        const data = rooms[room];
        const v = data.views[angle];
        const label = angle === 0 ? 'front' : (angle < 0 ? '−' : '+') + Math.abs(angle) + '°';
        get('context').textContent = names[room] + ' at ' + label;
        const only = stageOnRight === 'objects';
        get('measure').textContent = format(v.source) + ' → ' + format(v[stageOnRight]);
        get('stage-label').textContent = only ? 'Object repair' : 'After repair';
        get('observation').textContent = only ? objectTips[room] : angle === 0 ?
            'The source view already had full coverage. We excluded it from the four-view totals.' :
            Math.abs(angle) === 10 ?
                'After repair every pixel reaches the opacity threshold here. Switch to a 22° view to inspect the remaining gaps.' :
                tips[room];
        frame();
        for (const stage of ['source', 'final']) {
            const asset = stage === 'source' ? stage : stageOnRight;
            const key = root + room + '-' + asset + '-' + angle;
            const im = get(stage), map = get(stage + '-map');
            im.width = data.width;
            im.height = data.height;
            if (im.getAttribute('src') !== key + '.webp') im.src = key + '.webp';
            im.alt = names[room] + ' at ' + label + (stage === 'source' ? ' before repair' : only ? ' after object repair' : ' after object and background repair');
            if (map.getAttribute('src') !== key + '.png') map.src = key + '.png';
            map.hidden = !mark.checked;
            get('n-' + stage).textContent = format(v[asset]);
        }
        for (const b of document.querySelectorAll('[data-room]')) b.setAttribute('aria-pressed', b.dataset.room === room);
        for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', Number(b.dataset.view) === angle);
        waitForPair();
    }
    function choose() {
        const id = location.hash.slice(1);
        if (!Object.hasOwn(names, id)) return;
        room = id;
        angle = -22;
        show();
        get('compare').scrollIntoView();
    }
    for (const b of document.querySelectorAll('[data-room]')) b.onclick = () => {
        room = b.dataset.room;
        history.replaceState(null, '', '#' + room);
        show();
    };
    for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => {
        angle = Number(b.dataset.view);
        show();
    };
    for (const a of document.querySelectorAll('tbody a')) a.onclick = () => {
        if (location.hash === a.hash) choose();
    };
    for (const b of document.querySelectorAll('[data-stage]')) b.onclick = () => {
        stageOnRight = b.dataset.stage;
        for (const option of document.querySelectorAll('[data-stage]')) option.setAttribute('aria-pressed', option === b);
        show();
    };
    get('full').onchange = frame;
    mark.onchange = () => {
        for (const im of document.querySelectorAll('.overlay')) im.hidden = !mark.checked;
        waitForPair();
    };
    window.addEventListener('hashchange', choose);
    if (Object.hasOwn(names,location.hash.slice(1))) choose();
    else show();
    get('study-controls').disabled = false;
})();
