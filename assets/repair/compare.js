'use strict';
(() => {
    const rooms = window.roomChecks.rooms;
    const root = 'assets/repair/';
    const get = id => document.getElementById(id);
    const format = n => n.toLocaleString('en-US');
    const names = {dorm:'Dorm', sunroom:'Sunroom', bedroom:'Bedroom'};
    const notes = {
        dorm: ['Look at the window and the edge of the bed. Gaps remain at the left edge of the desk.',
               'Look along the sides of the desk and bed. The room still has gaps near the image boundary.'],
        bedroom: ['The right wall still has a visible gap. The lamp, panda and flower cushion passed the fit checks.',
                  'Look at the foot of the bed. Some gaps remain there, and the panda shows surface artifacts.'],
        sunroom: ['Look at the stool’s side rails and the gap under the table. A double edge remains on the stool.',
                  'The stool gains side surfaces. The edges of the room still have low coverage.']
    };
    let room = 'dorm';
    let angle = -22;
    const mark = get('mark');
    function show() {
        const data = rooms[room];
        const v = data.views[angle];
        const label = angle === 0 ? 'front' : (angle < 0 ? '−' : '+') + Math.abs(angle) + '°';
        get('context').textContent = names[room] + ' at ' + label;
        get('measure').textContent = format(v.source) + ' → ' + format(v.final);
        get('observation').textContent = angle === 0 ?
            'The source view already had full coverage. It is excluded from the four-view totals.' :
            Math.abs(angle) === 10 ?
                'After repair every pixel reaches the opacity threshold here. Switch to a 22° view to inspect the remaining gaps.' :
                notes[room][Number(angle > 0)];
        for (const stage of ['source', 'final']) {
            const key = root + room + '-' + stage + '-' + angle;
            const im = get(stage), map = get(stage + '-map');
            im.width = data.width;
            im.height = data.height;
            im.src = key + '.webp';
            im.alt = names[room] + ' at ' + label + (stage === 'source' ? ' before repair' : ' after repair');
            map.src = key + '.png';
            map.hidden = !mark.checked;
            get('n-' + stage).textContent = format(v[stage]);
        }
        for (const b of document.querySelectorAll('[data-room]')) b.setAttribute('aria-pressed', b.dataset.room === room);
        for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', Number(b.dataset.view) === angle);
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
    mark.onchange = () => {
        for (const im of document.querySelectorAll('.overlay')) im.hidden = !mark.checked;
    };
    window.addEventListener('hashchange', choose);
    show();
    choose();
})();
