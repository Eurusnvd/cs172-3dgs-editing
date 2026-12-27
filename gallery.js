(() => {
    const hero = document.querySelector('.hero');
    const menu = document.getElementById('menu');
    const nav = document.getElementById('navigation');
    function setMenu(open) {
        menu.setAttribute('aria-expanded', String(open));
        menu.querySelector('span').textContent = open ? 'Close' : 'Menu';
    }
    menu.hidden = false;
    menu.onclick = () => setMenu(menu.getAttribute('aria-expanded') !== 'true');
    document.addEventListener('click', e => { if (!menu.contains(e.target)) setMenu(false); });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
            setMenu(false);
            menu.focus();
        }
    });
    nav.addEventListener('focusout', e => {
        if (!nav.contains(e.relatedTarget) && !menu.contains(e.relatedTarget)) setMenu(false);
    });
    matchMedia('(max-width:760px)').addEventListener('change', () => setMenu(false));

    if (!hero) return;
    // Keep the chosen still until a deliberate step or swipe. Playback is always opt-in.
    const plates = [
        ['bloom', 'Tea in Bloom'],
        ['repair', 'Kintsugi'],
        ['objects', 'The Missing Side']
    ];
    const previous = document.getElementById('art-prev');
    const next = document.getElementById('art-next');
    let selected = 0, start = null;
    function change(step) {
        selected = (selected + step + plates.length) % plates.length;
        const [id, title] = plates[selected];
        hero.dataset.art = id;
        plates.forEach(([key]) => document.getElementById('plate-' + key).classList.toggle('visible', key === id));
        document.getElementById('art-index').textContent = '0' + (selected + 1);
        document.getElementById('art-title').textContent = title;
        document.getElementById('art-credit').href = '#film-' + id;
    }
    previous.hidden = next.hidden = false;
    previous.onclick = () => change(-1);
    next.onclick = () => change(1);
    document.querySelector('.gallery-controls').addEventListener('keydown', e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            change(e.key === 'ArrowLeft' ? -1 : 1);
        }
    });
    hero.addEventListener('touchstart', e => {
        start = !e.target.closest('a, button') && e.touches.length === 1 ? e.touches[0] : null;
    }, {passive:true});
    hero.addEventListener('touchend', e => {
        if (!start) return;
        const dx = e.changedTouches[0].clientX - start.clientX;
        const dy = e.changedTouches[0].clientY - start.clientY;
        start = null;
        if (Math.abs(dx) > Math.max(54, Math.abs(dy) * 1.8)) change(dx < 0 ? 1 : -1);
    }, {passive:true});

    // A field of gold dust around the actual render. At rest the fine grains are
    // cached in one bitmap. Only the nearby flecks and reflected lights move.
    const canvas = document.getElementById('field');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dust = document.createElement('canvas');
    const base = dust.getContext('2d');
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const colors = ['#ffdf9b','#f6a662','#ffeac0','#ffb6a6','#acbdea'];
    const pointer = {x:-1000, y:-1000, power:0};
    let width, height, ratio, points, mobile, visible = false, raf, tick = -1000;
    function build() {
        width = canvas.clientWidth;
        height = canvas.clientHeight;
        if (!width || !height) return;
        mobile = width <= 760;
        ratio = Math.min(devicePixelRatio, 1.6, 2200/width);
        canvas.width = dust.width = Math.round(width * ratio);
        canvas.height = dust.height = Math.round(height * ratio);
        for (const c of [base,ctx]) c.setTransform(ratio,0,0,ratio,0,0);
        let seed = 1739;
        const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
        const gaussian = () => Math.sqrt(-2 * Math.log(.00001 + random())) * Math.sin(6.283 * random());
        points = [];
        const count = mobile ? 4300 : Math.min(13500, width * 9);
        for (let i=0;i<count;i++) {
            const t = random(), strand = random();
            const angle = random()*6.283;
            let x = t, y, alpha;
            if (strand < .64) {
                // A thin turning stream passes below the type and behind the table.
                const twist = t*10 + 1.4;
                const r = gaussian() * (.008 + .033 * Math.pow(random(),3));
                x += Math.sin(twist) * r;
                if (mobile) {
                    y = .37 + .08*Math.sin(t*4.8) - .083*t + r;
                    alpha = .18 + Math.pow(Math.abs(2*t-1),.8) * .55;
                } else {
                    y = .77 + .096*Math.sin(t*6.4+.08) - .17*t + r;
                    alpha = .11 + .7*Math.exp(-Math.pow((t-.464)/.145,2));
                }
                y += .019*Math.sin(twist + (i%3)*.48) + .014*gaussian()*Math.cos(twist);
            } else if (strand < .88) {
                x = (mobile ? .7 : .68) + gaussian()*.24;
                y = (mobile ? .22 : .42) + gaussian()*(mobile ? .12 : .26);
                alpha = .42;
            } else {
                y = random();
                alpha = .23;
            }
            const depth = random();
            const radius = .27 + Math.pow(depth,4)*1.03;
            const color = colors[Math.floor(Math.pow(random(),1.7)*colors.length)];
            alpha *= (.16 + random()*.84);
            if (mobile && y > .47) alpha *= .19;
            if (!mobile && x < .4 && y > .2 && y < .76) alpha *= .29;
            if (i%14 === 0) {
                points.push({x:x*width,y:y*height,z:depth,a:alpha,r:radius,angle,color});
            } else {
                base.globalAlpha = alpha;
                base.fillStyle = color;
                base.beginPath();
                base.ellipse(x*width,y*height,radius,radius*.56,angle,0,Math.PI*2);
                base.fill();
            }
        }
        paint(0);
    }
    function paint(seconds) {
        if (!points) return;
        ctx.clearRect(0,0,width,height);
        ctx.drawImage(dust,0,0,width,height);
        pointer.power *= .94;
        for (const p of points) {
            const a = p.angle + seconds*(.21 + p.z*.18);
            let x = p.x + Math.sin(a)*(4+p.z*13);
            let y = p.y + Math.cos(a*1.3)*(4+p.z*18);
            const dx = x-pointer.x, dy = y-pointer.y;
            const w = pointer.power * Math.max(0, 1-(dx*dx+dy*dy)/24500);
            x += (dx*.47 - dy*.42)*w;
            y += (dy*.47 + dx*.42)*w;
            const light = .55 + .45*Math.cos(4*a);
            ctx.globalAlpha = Math.min(1, p.a*(.56 + 1.55*light) + w*.78);
            ctx.fillStyle = p.color;
            const r = p.r*(1+light*.58+w);
            ctx.beginPath();
            ctx.ellipse(x,y,r,r*.68,a,0,Math.PI*2);
            ctx.fill();
            if (p.z > .91 && p.a > .21 && light > .84) {
                ctx.globalAlpha *= .12;
                ctx.beginPath();
                ctx.arc(x,y,r*2.8,0,Math.PI*2);
                ctx.fill();
            }
        }
    }
    function frame(t) {
        if (t - tick >= 1000/24) { tick=t; paint(t/1000); }
        raf = requestAnimationFrame(frame);
    }
    function motion() {
        cancelAnimationFrame(raf);
        if (still.matches) paint(0);
        else if (visible && !document.hidden) raf=requestAnimationFrame(frame);
    }
    hero.addEventListener('pointermove', e => {
        if (still.matches || e.pointerType !== 'mouse') return;
        const rect = hero.getBoundingClientRect();
        pointer.x=e.clientX-rect.left;
        pointer.y=e.clientY-rect.top;
        pointer.power=1;
    },{passive:true});
    new ResizeObserver(build).observe(canvas);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; motion(); }).observe(hero);
    document.addEventListener('visibilitychange', motion);
    still.addEventListener('change', motion);
})();
