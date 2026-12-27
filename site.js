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
