// Keep both MP4s opt-in. The surrounding project, including the dorm, works without playback.
(() => {
    const byId = id => document.getElementById(id);
    const folder = 'assets/walkthrough/';
    const video = byId('walk-video');
    const watch = byId('watch-video');
    const error = byId('video-error');
    const list = byId('cue-list');
    const download = byId('video-file');
    const section = byId('walkthrough');
    const versions = [...section.querySelectorAll('[data-movie]')];
    const clips = {
        recording: {
            src: 'brush-workshop.mp4', cover: 'brush-cover.webp',
            title: 'Editor recording in SuperSplat and the web viewer',
            label: 'Play recording', heading: 'Living room  /  Editor walkthrough',
            note: 'Silent screen recording with scripted pointer actions in SuperSplat and the web viewer. We used a saved reference and a cached Tripo model, then shortened the alignment wait.',
            chapters: [
                [0, 'Select the chair', 'select'],
                [7.22, 'Fit the replacement', 'fit'],
                [13.38, 'Apply the repair', 'apply'],
                [18.90, 'Paint on the fabric', 'flowers'],
                [30.63, 'Orbit the table', 'orbit']
            ]
        },
        film: {
            src: 'from-brush-to-bloom.mp4', cover: 'film-cover.webp',
            title: 'From brush to bloom, a short film combining the editor and 3D renders',
            label: 'Play short film', heading: 'Living room  /  Short film',
            note: 'With sound · Editor footage transitions to rendered views. The gold under the table marks 5,029 Gaussians recovered in a separate three-object experiment. The final garden expands on eight painted flowers.',
            chapters: [
                [0, 'Select and replace', 'select'],
                [8.07, 'See the missing side', 'profile'],
                [15.60, 'Restore the background', 'gold'],
                [23.82, 'Paint eight flowers', 'flowers'],
                [29.16, 'Watch them bloom', 'bloom']
            ]
        }
    };
    let active, current = -1, startAt = 0;
    const stamp = seconds => '0:' + String(Math.round(seconds)).padStart(2, '0');
    function mark(at) {
        const cues = active.chapters;
        let i = 0;
        while (i + 1 < cues.length && at >= cues[i + 1][0] - .01) i++;
        if (i !== current) {
            if (current >= 0) list.children[current].removeAttribute('aria-current');
            list.children[i].setAttribute('aria-current', 'time');
            current = i;
        }
        const end = cues[i + 1]?.[0] ?? 38;
        const fraction = (at - cues[i][0]) / (end - cues[i][0]);
        list.children[i].style.setProperty('--played', Math.max(0, Math.min(1, fraction)));
    }
    function unavailable() {
        watch.hidden = true;
        error.hidden = false;
    }
    async function play(from) {
        if (!video.hasAttribute('src')) video.src = folder + active.src;
        else if (!error.hidden) video.load();
        error.hidden = watch.hidden = true;
        video.controls = true;
        const source = active;
        try {
            video.currentTime = from;
            video.focus({preventScroll:true});
            await video.play();
        } catch (err) {
            if (err.name !== 'AbortError' && source === active) unavailable();
        }
    }
    function loadClip(key, chapter = 0) {
        const clip = clips[key];
        video.pause();
        video.controls = false;
        if (video.hasAttribute('src')) {
            video.removeAttribute('src');
            video.load();
        }
        if (active !== clip) {
            active = clip;
            video.poster = folder + clip.cover;
            video.setAttribute('aria-label', clip.title);
            download.href = error.querySelector('a').href = folder + clip.src;
            download.setAttribute('aria-label', 'Download ' + (key === 'film' ? 'the short film' : 'the screen recording') + ' as MP4');
            for (const button of versions) button.setAttribute('aria-pressed', String(key === button.dataset.movie));
            byId('screening-kicker').textContent = clip.heading;
            byId('walk-caption').textContent = clip.note;
            list.replaceChildren(...clip.chapters.map(([time, title, art]) => {
                const button = document.createElement('button');
                button.type = 'button';
                const thumb = new Image(184,124);
                thumb.alt = '';
                thumb.src = folder + art + '.webp';
                const position = document.createElement('time');
                position.dateTime = 'PT' + time + 'S';
                position.textContent = stamp(time);
                button.append(thumb, title, position);
                button.onclick = () => {
                    startAt = time;
                    if (video.getBoundingClientRect().top < 0) section.scrollIntoView({block:'start'});
                    play(time);
                };
                return button;
            }));
        }
        error.hidden = true;
        watch.hidden = false;
        startAt = active.chapters[chapter][0];
        current = -1;
        for (const b of list.children) b.removeAttribute('aria-current');
        byId('watch-label').textContent = chapter ? 'Play from ' + stamp(startAt) : active.label;
        mark(startAt);
    }
    watch.onclick = () => play(startAt);
    byId('video-retry').onclick = () => play(startAt);
    video.addEventListener('error', unavailable);
    for (const event of ['timeupdate','seeked','ended']) {
        video.addEventListener(event, () => { if (watch.hidden) mark(video.currentTime); });
    }
    for (const button of versions) {
        button.onclick = () => {
            const key = button.dataset.movie;
            if (clips[key] === active && !startAt) return;
            loadClip(key);
            if (location.protocol !== 'file:') history.replaceState(null, '', key === 'film' ? '#film' : '#walkthrough');
        };
    }
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting && !video.paused && !document.fullscreenElement && !document.pictureInPictureElement) video.pause();
        }).observe(video);
    }
    window.addEventListener('pagehide', () => video.pause());

    // The two chair views use the same angle and pivot. Each sheet has 7 × 4 frames.
    // Only fetch the sheets the visitor inspects, starting with the side at 90 degrees.
    const study = byId('chair-study');
    const spin = byId('chair-stage');
    const angle = byId('chair-angle');
    const raw = byId('chair-raw');
    const note = byId('chair-detail');
    const pending = byId('chair-loading');
    const sheets = new Map();
    let lastRequest = 0, drag;
    function sheet(group, page) {
        const url = folder + 'turn-' + group + '-' + page + '.webp';
        if (!sheets.has(url)) {
            const image = new Image();
            image.src = url;
            sheets.set(url, image.decode().then(() => image).catch(e => {sheets.delete(url);throw e;}));
        }
        return sheets.get(url);
    }
    async function draw() {
        const seq = ++lastRequest;
        const degrees = angle.valueAsNumber;
        const frame = degrees / 2;
        const page = Math.floor(frame / 28);
        const column = frame % 7, row = Math.floor((frame % 28) / 7);
        const layer = raw.checked ? 'chair' : 'studio';
        const stage = [byId('chair-source'), byId('chair-target')];
        try {
            const images = await Promise.all([sheet(layer, page), sheet('fit', page)]);
            if (seq !== lastRequest || !study.open) return;
            stage.forEach((el,i) => {
                el.style.backgroundImage = 'url("' + images[i].src + '")';
                el.style.backgroundPosition = (column / 6 * 100) + '% ' + (row / 3 * 100) + '%';
            });
            pending.hidden = true;
            byId('chair-degree').textContent = degrees + '°';
            angle.setAttribute('aria-valuetext', degrees + ' degrees');
            note.textContent = raw.checked ? 'The unfiltered selection includes some carpet and wall. The outline is hidden.' :
                'The left view dims stray splats from the carpet and wall.';
        } catch {
            if (seq !== lastRequest) return;
            pending.textContent = 'View unavailable. Move the slider to retry.';
            pending.hidden = false;
        }
    }
    function turn(to) {
        angle.value = Math.round(Math.min(110, Math.max(0, to)) / 2) * 2;
        draw();
    }
    function openChair() {
        video.pause();
        if (!study.open) study.showModal();
        draw();
    }
    byId('open-chair').hidden = false;
    byId('open-chair').onclick = openChair;
    study.onclick = event => { if (event.target === study) study.close(); };
    byId('chair-front').onclick = () => turn(0);
    byId('chair-side').onclick = () => turn(90);
    angle.oninput = draw;
    raw.onchange = draw;
    spin.onpointerdown = e => {
        if (e.button !== 0 || !e.isPrimary) return;
        spin.setPointerCapture(e.pointerId);
        drag = {x:e.clientX, initial:angle.valueAsNumber};
    };
    spin.onpointermove = e => {
        if (drag && spin.hasPointerCapture(e.pointerId)) turn(drag.initial + (e.clientX - drag.x) * 160 / spin.clientWidth);
    };
    spin.onlostpointercapture = () => {drag = null;};

    const gap = byId('gap-slider');
    gap.oninput = () => {
        byId('gap-cut').style.setProperty('--reveal', gap.value + '%');
        gap.setAttribute('aria-valuetext', gap.value + ' percent before the coverage check');
    };
    gap.oninput();

    // Match the scene credits and the methods to the time codes in their respective cuts.
    const links = ['watch-select','watch-fit','watch-apply','watch-paint','watch-orbit'];
    const scenes = ['film','film-objects','film-repair','film-paint','film-bloom'];
    function route(gesture = false, hash = location.hash) {
        const key = hash.slice(1);
        const index = links.indexOf(key), scene = scenes.indexOf(key);
        if (index >= 0 || scene >= 0 || key === 'chair-view') {
            loadClip(scene >= 0 ? 'film' : 'recording', Math.max(0, index, scene));
            // Put the player on screen before the offscreen observer can pause a user-initiated play.
            const target = gesture ? video : section;
            target.scrollIntoView({block:gesture ? 'center' : 'start',behavior:'instant'});
            if (key === 'chair-view') openChair();
            else if (gesture) play(startAt);
        } else if (!active || (key === 'walkthrough' && active !== clips.recording)) {
            loadClip('recording');
        }
    }
    for (const link of document.querySelectorAll('[data-watch]')) {
        link.addEventListener('click', e => {
            if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
            e.preventDefault();
            if (location.protocol !== 'file:') history.pushState(null, '', link.hash);
            route(true, link.hash);
        });
    }
    window.addEventListener('hashchange', () => route());
    route();
})();
