for (const comparison of document.querySelectorAll('.comparison')) {
    const reveal = comparison.querySelector('.comparison-control');
    const updateComparison = () => {
        comparison.style.setProperty('--reveal', `${reveal.value}%`);
        const label = comparison.querySelector('.original-tag').textContent;
        reveal.setAttribute('aria-valuetext', `${reveal.value} percent ${label.toLowerCase()}`);
    };
    reveal.addEventListener('input', updateComparison);
    updateComparison();
    reveal.hidden = false;
}

const views = {
    before: {
        image: 'assets/chair-before.webp',
        alt: 'Original right armchair rendered from the selected source Gaussians.',
        caption: 'Selected Gaussians from the original scene, viewed from the input camera.'
    },
    after: {
        image: 'assets/chair-after.webp',
        alt: 'Aligned right armchair candidate, original camera.',
        caption: 'Generated candidate after alignment, viewed from the original camera.'
    },
    side: {
        image: 'assets/chair-side.webp',
        alt: 'Aligned right armchair candidate from a nearby camera.',
        caption: 'The same aligned candidate from a nearby camera.'
    }
};

const viewOptions = document.querySelector('#chair-options');
const viewImage = document.querySelector('#chair-view');
const viewCaption = document.querySelector('#chair-caption');

for (const button of viewOptions.querySelectorAll('button')) {
    button.addEventListener('click', () => {
        viewOptions.querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        const view = views[button.dataset.view];
        viewImage.src = view.image;
        viewImage.alt = view.alt;
        viewCaption.textContent = view.caption;
    });
}
viewOptions.hidden = false;

const sceneViews = {
    left: { label: 'Left', coverage: '16.72% → 2.86%' },
    center: { label: 'Center', coverage: '15.96% → 0.02%' },
    right: { label: 'Right', coverage: '15.91% → 2.30%' }
};

const createOptions = document.querySelector('#create-options');
const createBefore = document.querySelector('#create-before');
const createAfter = document.querySelector('#create-after');
const createCaption = document.querySelector('#create-caption');
for (const button of createOptions.querySelectorAll('button')) {
    button.addEventListener('click', () => {
        createOptions.querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        const suffix = button.dataset.createView === 'side' ? '-side' : '';
        createBefore.src = `assets/fungus-tree-before${suffix}.webp`;
        createAfter.src = `assets/fungus-tree-after${suffix}.webp`;
        createCaption.textContent = `${button.textContent} · Gaussian brush editing, matched camera renders`;
    });
}
createOptions.hidden = false;

const sceneOptions = document.querySelector('#scene-options');
const sceneBefore = document.querySelector('#scene-before');
const sceneAfter = document.querySelector('#scene-after');
const sceneCaption = document.querySelector('#scene-caption');
const sceneMetric = document.querySelector('#scene-metric');
const sceneMetricLabel = document.querySelector('#scene-metric-label');

for (const button of sceneOptions.querySelectorAll('button')) {
    button.addEventListener('click', () => {
        sceneOptions.querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        const key = button.dataset.sceneView;
        const view = sceneViews[key];
        sceneBefore.src = `assets/scene-${key}-before.webp`;
        sceneAfter.src = `assets/scene-${key}-after.webp`;
        sceneBefore.alt = `Original room reconstruction from the ${key} camera.`;
        sceneAfter.alt = `Fused room reconstruction from the ${key} camera.`;
        sceneCaption.textContent = `${view.label} camera · Recorded Gaussian renders`;
        sceneMetricLabel.textContent = `Low-coverage area · ${view.label}`;
        sceneMetric.textContent = view.coverage;
    });
}
sceneOptions.hidden = false;

function openLinkedExample() {
    const target = document.getElementById(location.hash.slice(1));
    const example = target?.closest('details.example');
    if (example && !example.open) {
        example.open = true;
        target.scrollIntoView();
    }
}
window.addEventListener('hashchange', openLinkedExample);
openLinkedExample();
