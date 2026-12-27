// Still frames explain the measurements without booting another 3D viewer.
(() => {
const $=s=>document.querySelector(s);
const all=s=>[...document.querySelectorAll(s)];
const samples=[
    [
        ['Stroke','assets/brush-prompt.webp','The user draws a stroke over the bench in this view to place prompt points.'],
        ['Mask','assets/brush-mask.webp','SAM outlines the target in the current camera view.'],
        ['3D selection','assets/brush-selection.webp','The graph cut returns a set of editable Gaussians in the scene.']
    ],
    [
        ['Selection','assets/object-repair-selected.webp','The selected armchair in the original living room.'],
        ['Cutout','assets/object-repair-before.webp','The isolated armchair has missing parts.'],
        ['Reference','assets/object-repair-imagegen.webp','For this chair we first completed the image reference with GPT Image.'],
        ['Replacement','assets/object-repair-room.webp','A Tripo model aligned to the original armchair in the living room.']
    ],
    [
        ['Input','assets/scene-center-before.webp','Gaps appear around the window in the initial scene.'],
        ['Color','assets/scene-rgb.webp','FLUX fills missing RGB values in the selected view.'],
        ['Depth','assets/scene-depth.webp','Estimated depth keeps the new surfaces near the existing geometry.'],
        ['Merged','assets/scene-center-after.webp','The fraction of low-coverage pixels falls from 15.96% to 0.02% at this camera.']
    ],
    [
        ['Source','dorm/assets/dorm-detection.webp','Detected objects and supports in the destination room.'],
        ['Reference','dorm/assets/reference-detection.webp','The detector uses preset categories to locate possible decorations.'],
        ['Assets','dorm/assets/all-assets.webp','Tripo generated four 3D assets from the selected objects.'],
        ['Placement','dorm/assets/furnished.webp','The desk supports the lamp, the bed supports the panda and flower, and the donut sits on the floor.']
    ],
    [
        ['Before','assets/fungus-tree-before.webp','The original scan contains 587,083 Gaussians.'],
        ['Brush','assets/fungus-brush-render.webp','A single fungus becomes a reusable 3D brush.'],
        ['Builder','assets/brush-builder.webp','The editor’s brush builder sets the pivot, spacing and orientation.'],
        ['After','assets/fungus-tree-after.webp','The scan with 33 stamps attached to the bark.'],
        ['Side view','assets/fungus-tree-after-side.webp','The fungi remain on the surface as the camera moves.']
    ]
];
const feature=$('#method-demo');
const small=matchMedia('(max-width:720px)');
function placeExample(){
    (small.matches?$('.method.open'):$('.methods')).append(feature);
}
function selectMethod(index){
    all('[data-method]').forEach((btn,i)=>{
        const on=i===index;
        btn.setAttribute('aria-expanded',String(on));
        btn.setAttribute('aria-disabled',String(on));
        btn.closest('.method').classList.toggle('open',on);
        btn.querySelector('use').setAttribute('href',on?'#i-arrow':'#i-plus');
        $('#method-'+i).hidden=!on;
    });
    placeExample();
    const frames=$('#frames');
    frames.replaceChildren();
    for(const [name,img,caption] of samples[index]){
        const btn=document.createElement('button');
        btn.textContent=name;
        btn.onclick=()=>{
            $('#sample').src=img;
            $('#sample').alt=caption;
            $('#sample-caption').textContent=caption;
            for(const other of frames.children)other.setAttribute('aria-pressed',String(btn===other));
        };
        frames.append(btn);
    }
    frames.children[[2,3,3,2,3][index]].click();
}
all('[data-method]').forEach((btn,i)=>btn.onclick=()=>{
    if(btn.getAttribute('aria-expanded')==='true')return;
    selectMethod(i);
    if(small.matches)btn.scrollIntoView({block:'start'});
});
selectMethod(0);
small.addEventListener('change',placeExample);

window.showResults=meta=>{
    const format=x=>x.toLocaleString('en-US');
    const choices=$('#candidates');
    for(const obj of meta.restoration.objects){
        const b=document.createElement('button');
        b.textContent={chair:'Chair',pillow:'Pillow',study_lamp:'Lamp',bed:'Bed',desk:'Desk'}[obj.name];
        b.onclick=()=>{
            const file='dorm/assets/restore-'+obj.name;
            $('#selection').src=file+'-selection.webp';
            $('#selection').alt=b.textContent+' selection';
            $('#proposal').src=file+'.webp';
            $('#proposal').alt=b.textContent+' candidate';
            const decision=obj.accepted?'Accepted hidden surfaces':'Original retained';
            $('#verdict').textContent=decision+' · '+(100*obj.chosen.iou).toFixed(1)+'% silhouette IoU · '+(100*obj.chosen.depth_error).toFixed(2)+'% depth error';
            for(const child of choices.children)child.setAttribute('aria-pressed',String(b===child));
        };
        choices.appendChild(b);
    }
    choices.children[2].click();
    const fill=(name,rows,keys)=>{
        const body=$('#'+name+'-table tbody');
        for(const row of rows){
            const tr=body.insertRow();
            tr.insertCell().textContent=(row.angle>0?'+':'')+row.angle+'°';
            for(const key of keys)tr.insertCell().textContent=format(row[key]);
        }
    };
    fill('restore',meta.restoration.metrics,['sharp_low_alpha','restored_low_alpha']);
    fill('edit',meta.coverage,['removed','filled','edited']);
};
all('[data-table]').forEach(b=>b.onclick=()=>{
    for(const other of all('[data-table]')){
        other.setAttribute('aria-pressed',String(other===b));
        $('#'+other.dataset.table+'-table').hidden=other!==b;
    }
});

// Two static fields of elliptical points frame the title.
const field=$('#field');
function plot(){
    const w=field.clientWidth,h=field.clientHeight,ratio=Math.min(devicePixelRatio,2);
    field.width=w*ratio;field.height=h*ratio;
    const ctx=field.getContext('2d');
    if(!ctx)return;
    ctx.scale(ratio,ratio);
    let seed=53277;
    const sample=()=>((seed=16807*seed%2147483647)/2147483647);
    for(const side of [1,-1]){
        const extent=w<720?w*.10:Math.min(w*.245,490);
        ctx.fillStyle='#365cff';
        for(let i=0;i<Math.floor(extent*14);i++){
            const t=sample(),u=sample()*2-1;
            const a=side===1?0.65:3.45;
            const curve=Math.sin(t*5.4+a+u*.9)*.18;
            const x=t*extent;
            const y=h*(.53+curve+u*.12+Math.pow(sample(),3)*(sample()-.5)*.72);
            const s=(.35+sample()*.95)*(1.08-.4*t);
            ctx.globalAlpha=(w<720?.18:.7)*(1-Math.pow(t,1.3))*(.18+sample()*.82);
            ctx.beginPath();
            ctx.ellipse(side===1?x:w-x,y,s*1.22,s*.82,side*Math.cos(5*t),0,2*Math.PI);
            ctx.fill();
        }
    }
}
new ResizeObserver(plot).observe(field);
})();
