// Live scene masks and the recorded fallback share the same measured decisions.
const room = document.querySelector('#room-comparison');
const originalImage = document.querySelector('#room-before');
const resultImage = document.querySelector('#room-after');
const roomReveal = document.querySelector('#room-reveal');
const stageOptions = document.querySelector('#stage-options');
const cameraOptions = document.querySelector('#view-options');
const inspectOptions = document.querySelector('#inspect-options');
const objectOptions = document.querySelector('#object-options');
const targets = [...document.querySelectorAll('#targets input')];
const threshold = document.querySelector('#min-fit');
const playButton = document.querySelector('#play-repair');
const summary = document.querySelector('#run-summary');
const stageCaption = document.querySelector('#stage-caption');
const canvas = document.querySelector('#room-canvas');
const rgbd = document.querySelector('#rgbd');
const viewerInfo = document.querySelector('#viewer-info');
const loading = document.querySelector('#orbit-status');
const angles = document.querySelector('#angles');
const orbitTools = document.querySelector('.orbit-tools');
let live;
const names = { 1: 'Left armchair', 2: 'Draped table', 4: 'Right armchair' };
const methods = { robust_depth_sim3: 'Sim(3)', projective: 'Projective', projective_fallback: 'Fallback' };
const stages = ['input', 'selection', 'first', 'room', 'compare'];
const count = value => value.toLocaleString('en-US');
const percent = value => (value * 100).toFixed(1) + '%';
let camera = 'center';
let stage = 'compare';
let focusObject = 2;
let selected = 0;
let accepted = 0;
let playing = false;
let paused = false;
let timer;
let frameVersion = 0;

function markButton(group, current) {
    for (const button of group.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button === current));
    }
}

function bestTrial(object) {
    const viable = object.trials.filter(trial => trial.maxDepthError <= roomExperiment.depthLimit);
    return viable.sort((a, b) => b.minIou - a.minIou)[0];
}

function showFit() {
    const object = roomExperiment.objects.find(item => item.bit === focusObject);
    const best = bestTrial(object);
    for (const key of ['selection', 'reference', 'asset']) {
        const image = document.getElementById('detail-' + key);
        image.src = 'assets/room/' + object.name + '-' + key + '.webp';
        image.alt = names[focusObject] + ' · ' + key;
    }
    document.querySelector('#selection-count').textContent =
        count(object.selected) + ' Gaussians from the saved ' + names[focusObject].toLowerCase() + ' selection.';
    const body = document.querySelector('#fit-scores tbody');
    body.replaceChildren();
    for (const trial of object.trials) {
        const row = body.insertRow();
        const header = document.createElement('th');
        header.scope = 'row';
        header.textContent = methods[trial.method];
        row.append(header);
        for (const view of ['left', 'center', 'right']) {
            row.insertCell().textContent = percent(trial.views[view].iou);
        }
        row.classList.toggle('winner', trial === best);
    }
    const verdict = document.querySelector('#fit-decision');
    if (!best) {
        verdict.textContent = 'Keep the original. No placement passed the depth check.';
        return;
    }
    const action = accepted & focusObject ? 'Replace' : 'Keep';
    verdict.textContent = action + ' the ' + names[focusObject].toLowerCase() + '. ' +
        methods[best.method] + ' fit · ' + percent(best.minIou) + ' minimum overlap · ' +
        percent(best.maxDepthError) + ' worst median relative depth error.';
    if (!(selected & focusObject)) verdict.textContent += ' This object is outside the requested repair.';
}

function applyPolicy() {
    selected = 0;
    accepted = 0;
    const minOverlap = threshold.valueAsNumber / 100;
    document.querySelector('#fit-value').textContent = threshold.value + '%';
    threshold.setAttribute('aria-valuetext', threshold.value + '%');
    for (const input of targets) {
        const bit = Number(input.value);
        const object = roomExperiment.objects.find(item => item.bit === bit);
        const best = bestTrial(object);
        if (input.checked) selected |= bit;
        if (input.checked && best && best.minIou >= minOverlap) accepted |= bit;
        const label = input.closest('label').querySelector('small');
        label.textContent = input.checked ? (accepted & bit ? 'Replace' : 'Keep') : 'Excluded';
    }
    playButton.disabled = !selected;
    showFit();
}

function setPlaying(value) {
    clearTimeout(timer);
    playing = value;
    paused = false;
    playButton.textContent = playing ? 'Pause replay' : 'Play repair';
}

function stageDescription(state) {
    if (live) {
        if (stage === 'input') return 'Single-image SHARP · Rotate to inspect the chair sides, the tablecloth and the edges of the room.';
        if (stage === 'selection') return selected ? 'Yellow marks the selected source Gaussians. Look for overlap with the books and floor.' : 'Choose a piece of furniture to highlight.';
        if (stage === 'first') return accepted ? 'First merge · Inspect the gap between the table legs before the coverage check.' : 'No furniture fits were accepted. The original room is shown.';
        if (!accepted && !rgbd.checked) return 'Original room · No furniture or background changes are active.';
        if (stage === 'compare') return 'Slide the divider over the armrests and tablecloth. Both sides share the same camera.';
        return rgbd.checked ? 'Inspect the wall and floor behind the chairs. Switch off the background to see what the photo missed.' : 'Furniture only · Turn on RGB-D background to fill the edges of the room.';
    }
    const gaps = state.gaps;
    const change = count(gaps[0][camera]) + ' → ' + count(gaps.at(-1)[camera]);
    const descriptions = {
        input: 'The single-image SHARP room contains ' + count(roomExperiment.original) + ' Gaussians.',
        selection: 'Yellow marks the saved editor selections. Protected regions are checked before replacement.',
        first: 'Initial merge · ' + count(gaps[0][camera]) + ' newly exposed pixels from this camera.',
        room: 'After the coverage check · ' + change + ' newly exposed pixels from this camera.',
        compare: 'Drag the divider to compare the original and repaired room.'
    };
    if (!selected) return 'Choose at least one object to preview a repair.';
    if (!accepted && stage !== 'selection') return 'The selected fits fall below the threshold. The original room is shown.';
    return descriptions[stage];
}

async function showFrame() {
    const version = ++frameVersion;
    const state = roomExperiment.states[accepted];
    const original = 'room-0';
    let frame = 'room-' + accepted;
    if (stage === 'input') frame = original;
    if (stage === 'selection' && selected) frame = 'selection-' + selected;
    if (stage === 'first' && accepted) frame = 'first-' + accepted;
    const compare = stage === 'compare' && (accepted !== 0 || (live && rgbd.checked));
    const path = key => 'assets/room/' + key + '-' + camera + '.webp';
    const urls = [path(frame)];
    if (compare) urls.push(path(original));
    markButton(stageOptions, stageOptions.querySelector('[data-stage="' + stage + '"]'));
    for (const group of [cameraOptions,inspectOptions]) {
        markButton(group, group.querySelector('[data-camera="' + camera + '"]'));
    }
    if (live) {
        live.set({stage:stages.indexOf(stage), accepted, selected, background:rgbd.checked});
    } else {
        room.setAttribute('aria-busy', 'true');
        try {
            await Promise.all(urls.map(url => {
                const image = new Image();
                image.src = url;
                return image.decode();
            }));
        } catch {
            if (version !== frameVersion) return;
            setPlaying(false);
            room.removeAttribute('aria-busy');
            stageCaption.textContent = 'This render could not load. Select the camera again to retry.';
            return;
        }
        if (version !== frameVersion) return;
        resultImage.src = urls[0];
        originalImage.src = path(original);
        resultImage.alt = stage + ' stage of the room repair, ' + camera + ' camera.';
        originalImage.alt = 'Original room, ' + camera + ' camera.';
    }
    room.classList.toggle('single', !compare);
    roomReveal.hidden = !compare;
    room.removeAttribute('aria-busy');
    stageCaption.textContent = stageDescription(state);
    const repairs = targets.filter(input => accepted & Number(input.value)).length;
    const requested = targets.filter(input => input.checked).length;
    summary.textContent = requested ? repairs + ' of ' + requested + ' fits accepted · ' +
        count(state.retained) + ' original Gaussians retained in the final scene.' : 'All furniture is excluded.';
    clearTimeout(timer);
    if (!playing) return;
    if (stage === 'compare') {
        setPlaying(false);
        return;
    }
    timer = setTimeout(() => {
        stage = stages[stages.indexOf(stage) + 1];
        showFrame();
    }, stage === 'input' ? 1250 : 2400);
}

playButton.addEventListener('click', () => {
    if (playing) {
        setPlaying(false);
        paused = true;
        playButton.textContent = 'Resume replay';
        return;
    }
    if (!paused) stage = 'input';
    if (room.getBoundingClientRect().top < 0) room.scrollIntoView({ block: 'start' });
    setPlaying(true);
    showFrame();
});
for (const button of stageOptions.querySelectorAll('button')) {
    button.addEventListener('click', () => {
        setPlaying(false);
        stage = button.dataset.stage;
        showFrame();
    });
}
for (const button of document.querySelectorAll('button[data-camera]')) {
    button.addEventListener('click', () => {
        clearTimeout(timer);
        if (live && (button.dataset.camera === 'wall' || camera === 'wall')) {
            roomReveal.value = button.dataset.camera === 'wall' ? 21 : 48;
            roomReveal.dispatchEvent(new Event('input'));
        }
        camera = button.dataset.camera;
        live?.preset(camera);
        showFrame();
    });
}
for (const button of objectOptions.querySelectorAll('button')) {
    button.addEventListener('click', () => {
        markButton(objectOptions, button);
        focusObject = Number(button.value);
        showFit();
    });
}
for (const control of [...targets, threshold]) {
    control.addEventListener('input', () => {
        setPlaying(false);
        applyPolicy();
        if (stage !== 'selection' && stage !== 'compare') stage = 'room';
        showFrame();
    });
}

const fullRun = roomExperiment.states[roomExperiment.state];
for (const view of ['left', 'center', 'right']) {
    const row = document.createElement('div');
    const label = document.createElement('dt');
    const value = document.createElement('dd');
    label.textContent = view[0].toUpperCase() + view.slice(1) + ' camera';
    value.textContent = count(fullRun.gaps[0][view]) + ' → ' + count(fullRun.gaps.at(-1)[view]) + ' px';
    row.append(label, value);
    document.querySelector('#gap-counts').append(row);
}
document.querySelector('#preservation').textContent = 'The furniture pass retained ' +
    count(fullRun.retained) + ' original Gaussians, including protected book regions and ' +
    roomExperiment.shared + ' shared selection points. This pass contains ' + count(fullRun.total) + ' Gaussians.';
document.querySelector('#measurements').href = URL.createObjectURL(
    new Blob([JSON.stringify(roomExperiment, null, 2)], { type: 'application/json' })
);
applyPolicy();
showFrame();

rgbd.addEventListener('change', () => {
    setPlaying(false);
    if (stage !== 'compare') stage = 'room';
    showFrame();
});

mountOrbit({
    canvas,
    divider:roomReveal,
    ready(viewer,meta) {
        live = viewer;
        if (camera === 'center') camera = 'right';
        else live.preset(camera);
        loading.hidden = true;
        angles.hidden = canvas.hidden = orbitTools.hidden = inspectOptions.hidden = false;
        room.classList.add('live');
        viewerInfo.textContent = 'Live 3DGS · Shift-drag to pan · Front to reset · ' +
            count(meta.background) + ' background Gaussians. Fits were computed offline.';
        showFrame();
    },
    changed() {
        if (camera === 'custom') return;
        camera = 'custom';
        markButton(cameraOptions, null);
        markButton(inspectOptions, null);
    },
    fail() {
        live = null;
        camera = 'center';
        room.classList.remove('live');
        loading.hidden = angles.hidden = canvas.hidden = orbitTools.hidden = inspectOptions.hidden = true;
        viewerInfo.textContent = 'Live 3D is unavailable. Showing three recorded furniture views without the RGB-D layer.';
        showFrame();
    }
});
