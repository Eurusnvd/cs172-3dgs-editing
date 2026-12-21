const comparison = document.querySelector('#room-comparison');
const reveal = document.querySelector('#room-reveal');

function updateComparison() {
    comparison.style.setProperty('--reveal', `${reveal.value}%`);
    reveal.setAttribute('aria-valuetext', `${reveal.value} percent original`);
}

reveal.addEventListener('input', updateComparison);
updateComparison();
reveal.hidden = false;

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

const viewOptions = document.querySelector('.result-options');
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
