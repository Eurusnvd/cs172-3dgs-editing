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
const scenePicker = document.querySelector('#scene-picker');
const tryStump = document.querySelector('#try-stump');
tryStump.addEventListener('click',()=>scenePicker.querySelector('[data-scene="stump"]').click());
const paintPanel = document.querySelector('#paint-panel');
const agentPanel = document.querySelector('#repair-panel');
const demoLayout = document.querySelector('.demo-layout');
const paintShortcut = document.querySelector('#paint-shortcut');
const sizeRange = document.querySelector('#brush-size');
const exampleLayer = document.querySelector('#example-toggle input');
const sceneInfo = {
    room: {
        intro: document.querySelector('#scene-intro').textContent,
        guide: 'Drag across the tablecloth to add flowers. Choose Orbit to inspect the brush marks from the side.',
        detail: ['#results','Inspect the coverage check ↓'], tags:['SHARP','Repaired']
    },
    stump: {
        intro: 'Turn the scan through 360° to see where the fungi attach to the bark. Compare the original with 33 recorded stamps, or add your own.',
        guide: 'Select Paint and drag across the bark. Choose Orbit to see the caps from the side. Hide the recorded strokes to work on the original scan.',
        detail: ['#brush','How the brush was built ↓'], tags:['Scan','Painted']
    },
    window: {
        intro: 'Look at the broken wall to the left of the window. Completed color and depth add new Gaussians in the gaps while retaining the original scene.',
        guide: 'Inspect the repaired wall, then place a flower on it. View the room from either side to check the surface and any remaining gaps.',
        detail: ['#scene-completion','Inspect RGB-D completion ↓'], tags:['SHARP','Completed']
    }
};
let activeScene='room', painting=false, shape='flower', marks=0;
const initialScene = window.localDemo?.scene || new URLSearchParams(location.search).get('scene');
let startOnCloth = location.hash === '#paint';
if (startOnCloth) loading.textContent='Loading the flower brush and tablecloth…';
if (initialScene==='window' || initialScene==='stump') {
    loading.textContent='Loading '+(initialScene==='stump'?'tree stump':'window room')+'…';
    room.classList.add('other-loading');
    document.querySelector('#scene-intro').textContent=sceneInfo[initialScene].intro;
}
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
    if (painting) return 'Click or drag on a solid surface. Choose Orbit when you want to rotate the scene.';
    if (activeScene==='room' && !paintPanel.hidden && stage==='room' && marks)
        return 'Drag to inspect the flowers from another angle. Choose Paint to keep drawing.';
    if (activeScene!=='room') {
        if (stage==='input') return 'Original scene · All added layers are hidden.';
        if (!exampleLayer.checked && !marks) return 'Original scene · Enable the example layer or paint your own marks.';
        if (stage==='compare') return 'Drag the divider to compare the same view. Rotate the scene to inspect the added surfaces.';
        return activeScene==='stump' ? 'Rotate around the trunk to inspect the depth of each fungus.' : 'Inspect the wall, window frame and light on the floor from another angle.';
    }
    if (live) {
        if (stage === 'input') return 'Single-image SHARP · Rotate to inspect the chair sides, the tablecloth and the edges of the room.';
        if (stage === 'selection') return selected ? 'Yellow marks the selected source Gaussians. Look for overlap with the books and floor.' : 'Choose a piece of furniture to highlight.';
        if (stage === 'first') return accepted ? 'First merge · Inspect the gap between the table legs before the coverage check.' : 'No furniture fits were accepted. The original room is shown.';
        if (!accepted && !rgbd.checked && !marks) return 'Original room · No furniture or background changes are active.';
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
    const isRoom = activeScene==='room';
    const activeMask = isRoom ? accepted : Number(exampleLayer.checked);
    const compare = stage === 'compare' && (activeMask || marks || (live && isRoom && rgbd.checked));
    const path = key => 'assets/room/' + key + '-' + camera + '.webp';
    const urls = [path(frame)];
    if (compare) urls.push(path(original));
    markButton(stageOptions, stageOptions.querySelector('[data-stage="' + stage + '"]'));
    for (const group of [cameraOptions,inspectOptions]) {
        markButton(group, group.querySelector('[data-camera="' + camera + '"]'));
    }
    if (live) {
        live.set({stage:stages.indexOf(stage), accepted:activeMask, selected, background:rgbd.checked});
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
        setPen(false);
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

// Reuse the eight normalized input positions. Each mark still goes through the
// worker's depth and tangent-plane picker, exactly as it does for pointer input.
const flowerStroke = [
    [-0.23153623985696603, 0.04470793956421793],
    [-0.1699216063815156, 0.0032123700807513214],
    [-0.09950488240957227, -0.00936204491423856],
    [-0.03789024893412185, 0.029618641570230073],
    [0.028754150539324518, 0.07488653555219364],
    [0.09791343301176887, 0.0811737430496886],
    [0.1683301569837122, 0.03213352456922805],
    [0.23623199795665756, -0.011876927913236536]
];
const strokeButton = document.querySelector('#play-stroke');
const tip = document.querySelector('#stroke-tip');
const markNote = document.querySelector('#mark-note');
const defaultNote = markNote.textContent;
let strokeIndex = 0, strokeTimer, replaying = false;
function strokeControls() {
    strokeButton.hidden = activeScene!=='room' || paintPanel.hidden || !live;
    strokeButton.textContent = replaying ? 'Stop replay' : 'Replay 8 flowers';
    strokeButton.disabled = !replaying && marks>0;
    markNote.textContent = !strokeButton.hidden && !replaying && marks ?
        'Marks stay in this tab until reload. Clear your marks to replay the recorded stroke.' : defaultNote;
}
function stopStroke() {
    clearTimeout(strokeTimer);
    replaying = false;
    tip.hidden = true;
    strokeControls();
}
function frameCloth() {
    camera='custom';
    live.preset('paint');
    sizeRange.value=40;
    shape='flower';
    brushMode(true);
}
function nextFlower() {
    const [u,v]=flowerStroke[strokeIndex];
    tip.style.left=(.5+u)*100+'%';
    tip.style.top=(.5+v*1.5)*100+'%';
    tip.hidden=false;
    strokeTimer=setTimeout(()=>{
        strokeIndex++;
        live.stamp(u,v);
    },275);
}
strokeButton.addEventListener('click',()=>{
    if (replaying) return stopStroke();
    if (marks || !live || activeScene!=='room') return;
    strokeIndex=0;
    replaying=true;
    frameCloth();
    if (room.getBoundingClientRect().top<0) room.scrollIntoView({block:'start'});
    nextFlower();
});
// Interacting with the scene takes over immediately and preserves existing marks.
for (const type of ['pointerdown','click','keydown','wheel','input']) {
    document.querySelector('#workflow').addEventListener(type,event=>{
        if (replaying && (event.target!==strokeButton || event.key==='Escape')) stopStroke();
    },{capture:true,passive:true});
}
window.addEventListener('pagehide',stopStroke);

function sceneIntro() {
    const onCloth=activeScene==='room' && !paintPanel.hidden;
    const titles={room:onCloth?'Paint in 3D':'Furniture replacement',stump:'Gaussian painting',window:'RGB-D completion'};
    const title=titles[activeScene];
    const heading=document.querySelector('#project-title');
    if (heading.textContent===title) return;
    const [first,...rest]=title.split(' ');
    const emphasis=document.createElement('em');
    emphasis.textContent=rest.join(' ');
    heading.replaceChildren(first+' ',emphasis);
    document.title=title+' · Beyond the First View';
    document.querySelector('#scene-intro').textContent=onCloth ?
        'Draw on the tablecloth or replay the eight flowers from the recording. Turn the room to see how each flower follows the folds.' : sceneInfo[activeScene].intro;
}

function setPen(enabled) {
    painting=enabled;
    markButton(document.querySelector('#brush-mode'),document.querySelector('#brush-mode [value="'+(enabled?'paint':'orbit')+'"]'));
    markButton(document.querySelector('#brush-shape'),document.querySelector('#brush-shape [value="'+shape+'"]'));
    paintShortcut.textContent=enabled?'Orbit scene':'Paint in 3D';
    document.querySelector('#gesture-guide').textContent=enabled?'Click or drag to paint':'Drag to orbit · Scroll to zoom';
    document.querySelector('#size-text').textContent=sizeRange.value+'%';
    live?.tool(enabled?{brush:shape,size:sizeRange.valueAsNumber*.0028}:null);
    strokeControls();
}

function brushMode(enabled) {
    setPlaying(false);
    if (enabled) {
        paintPanel.hidden=false;
        agentPanel.hidden=true;
        stage='room';
    }
    sceneIntro();
    setPen(enabled);
    showFrame();
}
paintShortcut.addEventListener('click',()=>brushMode(!painting));
document.querySelector('#to-agent').addEventListener('click',()=>{
    paintPanel.hidden=true;
    agentPanel.hidden=false;
    brushMode(false);
});
document.querySelectorAll('#brush-mode button').forEach(b=>{
    b.addEventListener('click',()=>brushMode(b.value==='paint'));
});
document.querySelectorAll('#brush-shape button').forEach(b=>{
    b.addEventListener('click',()=>{shape=b.value;brushMode(true);});
});
sizeRange.addEventListener('input',()=>setPen(painting));
exampleLayer.addEventListener('change',()=>{
    if (stage==='input') stage='room';
    showFrame();
});
document.querySelector('#undo-mark').addEventListener('click',()=>live.edit('undo'));
document.querySelector('#clear-marks').addEventListener('click',()=>live.edit('clear'));
function pendingScene(value) {
    demoLayout.classList.toggle('busy',value);
    demoLayout.inert=value;
    for (const button of scenePicker.querySelectorAll('button')) button.disabled=value;
    loading.hidden=!value;
    angles.hidden=value;
}
for (const button of scenePicker.querySelectorAll('button')) {
    button.addEventListener('click',()=>{
        if (!live || activeScene===button.dataset.scene) return;
        setPlaying(false);
        setPen(false);
        pendingScene(true);
        loading.textContent='Loading '+button.querySelector('span').firstChild.textContent+'…';
        live.load(button.dataset.scene);
    });
}

function sceneUI(name) {
    room.classList.remove('other-loading');
    activeScene=name;
    const isRoom=name==='room';
    const info=sceneInfo[name];
    agentPanel.hidden=!isRoom;
    paintPanel.hidden=isRoom;
    document.querySelector('#example-toggle').hidden=isRoom;
    document.querySelector('#example-toggle span').textContent=name==='stump'?'33 recorded fungus stamps':'RGB-D repair layer';
    document.querySelector('#to-agent').hidden=!isRoom;
    document.querySelector('#brush-recording').hidden=!isRoom;
    sceneIntro();
    document.querySelector('#paint-guide').textContent=info.guide;
    const link=document.querySelector('#scene-detail');
    [link.href,link.textContent]=info.detail;
    markButton(scenePicker,scenePicker.querySelector('[data-scene="'+name+'"]'));
    const labels=room.querySelectorAll('.comparison-tag');
    [labels[0].textContent,labels[1].textContent]=info.tags;
    rgbd.closest('label').hidden=!isRoom;
    for(const key of ['selection','first']) stageOptions.querySelector('[data-stage="'+key+'"]').hidden=!isRoom;
    stageOptions.querySelector('[data-stage="room"]').textContent=isRoom?'Repaired':'Edited';
    inspectOptions.hidden=!isRoom;
    shape=name==='stump'?'fungus':'flower';
    exampleLayer.checked=true;
    sizeRange.value=100;
    roomReveal.value=isRoom?48:name==='stump'?41:36;
    roomReveal.dispatchEvent(new Event('input'));
    stage='compare';
    camera=isRoom?'right':'center';
    setPen(false);
}

mountOrbit({
    canvas,
    divider:roomReveal,
    ready(viewer,meta,name) {
        live = viewer;
        sceneUI(name);
        const url = new URL(location.href);
        if (name!=='room' && url.hash==='#paint') url.hash='';
        if (name==='room') url.searchParams.delete('scene');
        else url.searchParams.set('scene',name);
        if(location.protocol!=='file:')history.replaceState(null,'',url);
        pendingScene(false);
        tryStump.hidden = scenePicker.hidden = canvas.hidden = orbitTools.hidden = false;
        room.classList.add('live');
        viewerInfo.textContent = name==='room' ? 'Live 3DGS · Shift-drag to pan · Front to reset · ' +
            count(meta.background) + ' background Gaussians. Fits were computed offline.' :
            name==='stump' ? 'Live 3DGS · 33 recorded placements with fewer splats per stamp for the web preview.' :
            'Live 3DGS · '+count(meta.source)+' original Gaussians and '+count(meta.added)+' RGB-D additions.';
        if (startOnCloth && name==='room') {
            startOnCloth = false;
            frameCloth();
        } else {
            showFrame();
        }
    },
    painted(number,message) {
        marks=number;
        if (replaying) {
            // Schedule the next mark only after the worker finishes the last one.
            if (message || number!==strokeIndex) stopStroke();
            else if (strokeIndex===flowerStroke.length) {
                stopStroke();
                setPen(false);
            } else nextFlower();
        }
        strokeControls();
        document.querySelector('#paint-status').textContent=message || number+' / 32 stamps added';
        document.querySelector('#undo-mark').disabled=document.querySelector('#clear-marks').disabled=!marks;
        if (live && !demoLayout.inert) showFrame();
    },
    loadFailed() {
        pendingScene(false);
        stageCaption.textContent='This scene could not load. Select it again to retry.';
    },
    changed() {
        if (camera === 'custom') return;
        camera = 'custom';
        markButton(cameraOptions, null);
        markButton(inspectOptions, null);
    },
    fail() {
        stopStroke();
        live = null;
        pendingScene(false);
        sceneUI('room');
        tryStump.hidden=scenePicker.hidden=true;
        camera = 'center';
        room.classList.remove('live');
        loading.hidden = angles.hidden = canvas.hidden = orbitTools.hidden = inspectOptions.hidden = true;
        viewerInfo.textContent = 'Live 3D is unavailable. Showing three recorded furniture views without the RGB-D layer.';
        if (startOnCloth) {
            const link=document.querySelector('#scene-detail');
            link.href='index.html#watch-paint';
            link.textContent='Watch the flower brush recording →';
        }
        showFrame();
    }
});
