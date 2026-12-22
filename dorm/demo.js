const $=s=>document.querySelector(s);
const all=s=>[...document.querySelectorAll(s)];
const canvas=$('canvas');
const viewport=$('#viewport');
const guide=$('#divider');
const labels=['Original SHARP','Original object selection','Object recovery','Restored original','Clothing selection','Clutter removed','Bed completed','Furnished'];
const descriptions=[
    'A single photograph becomes a Gaussian scene. Orbit to inspect the areas where input evidence ends.',
    'Grounding DINO discovers the original furniture. SlimSAM and Smart Segment select the corresponding 3D Gaussians.',
    'Tripo candidates must pass source-view silhouette, depth and color checks. Only compatible unseen surfaces are appended.',
    'The original room keeps its belongings and furniture. Rotate to inspect recovered background and object surfaces.',
    'Smart Segment identifies the clothing on the reconstructed original bed.',
    'Removal exposes the missing bedding behind the original clothes. The preserved furniture stays in place.',
    'Inspect the reconstructed bedding. Three neural RGB-D runs provide geometry, refined with adjacent fabric and coverage checks.',
    'New Tripo models are placed on the detected desk, bed and floor. Toggle objects independently or rotate to compare.'
];
let meta,renderer,worker,pose,pending,sorting=false,ready=false,frame;
let phase='restore',stage=3,compare=false,reveal=.48,lens='room',yaw=0,tilt=0,zoom,panX,panY,principal,timer,settle;
const names={chair:'Office chair',pillow:'Gray pillow',study_lamp:'White study lamp',bed:'Bed',desk:'Wooden desk'};
const fmt=x=>x.toLocaleString('en-US');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

function mode(){
    return {scene:'dorm',stage,compare,selected:stage===1?2:1,split:reveal,
        accepted:all('#asset-list input:checked').reduce((mask,input)=>mask|Number(input.value),0),
        restoreMask:all('#restore-assets input:checked').reduce((mask,input)=>mask|Number(input.value),0),
        background:stage>=6&&$('#background').checked,
        sideBackground:stage>=3&&$('#restore-background').checked};
}
function mark(selector,key,value){
    all(selector).forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[key]===String(value))));
}
function draw(){
    if(!ready||frame)return;
    frame=requestAnimationFrame(()=>{
        frame=null;
        if(ready)renderer.draw(pose,mode());
    });
}
function controls(){
    const split=compare&&(stage===2||stage===3||stage>=5);
    $('#original-tag').textContent=split?(phase==='restore'?'Original SHARP':'Restored original'):labels[stage];
    $('#edited-tag').textContent=labels[stage];
    guide.hidden=$('#edited-tag').hidden=!split;
    guide.style.left=(reveal*100)+'%';
    guide.setAttribute('aria-valuenow',String(Math.round(reveal*100)));
    $('#compare').setAttribute('aria-pressed',String(split));
    mark('[data-step]','step',stage);
    mark('[data-view]','view',lens);
    mark('[data-angle]','angle',yaw);
    $('#status').textContent=descriptions[stage];
    draw();
}
function requestOrder(){
    if(!worker||!pending||sorting)return;
    sorting=true;
    worker.postMessage(pending);
    pending=null;
}
function update(moving=false){
    const y=yaw*Math.PI/180,t=tilt*Math.PI/180;
    const sy=Math.sin(y),cy=Math.cos(y),st=Math.sin(t),ct=Math.cos(t);
    const forward=[-sy*ct,st,cy*ct];
    const view=[cy,sy*st,forward[0],0,ct,st,sy,-cy*st,forward[2]];
    const offset=[panX-3.04*sy,panY-.28*ct+3.04*cy*st,3.04-.28*st-3.04*cy*ct];
    pose={view,offset,zoom,principal};
    pending={forward,translation:offset[2],stride:moving?3:1};
    requestOrder();
    $('#cam-readout').textContent=Math.round(yaw)+'° orbit · '+Math.round(tilt)+'° tilt · '+zoom.toFixed(1)+'×';
    mark('[data-angle]','angle',yaw);
    clearTimeout(settle);
    if(moving)settle=setTimeout(()=>update(),160);
}
function preset(name){
    lens=name;
    yaw=tilt=panX=0;panY=.28;
    const [w,h]=meta.image;
    const aspect=w/h;
    principal=[0,0];
    // Front reproduces the calibrated source camera. Detail views select an
    // off-center portion of its frustum, so rotation still has real parallax.
    zoom=meta.fx*Math.min(1,aspect*canvas.height/canvas.width);
    const inset=name==='room'?Math.max(0,(1-aspect*canvas.height/canvas.width)/2)*100:0;
    canvas.style.clipPath='inset(0 '+inset+'%)';
    if(name!=='room'){
        let x,y;
        if(phase==='restore'||name==='window'){
            const key={desk:'chair',bed:'bed',window:'window',floor:'desk'}[name];
            const box=meta.restoration_inventory[key].box;
            x=(box[0]+box[2])/2;y=(box[1]+box[3])/2;
            if(name==='desk'){x-=35;y-=20;}
            if(name==='bed')y-=70;
            if(name==='floor'){x=w*.40;y=h*.80;}
        }else{
            const lookup={desk:'lamp',bed:'flower',floor:'donut'};
            const entry=meta.operations.find(o=>o.name===lookup[name]);
            [x,y]=entry.pixel;
            y-=name==='desk'?55:name==='bed'?34:30;
            if(name==='bed'){
                const panda=meta.operations.find(o=>o.name==='panda');
                x=(x+panda.pixel[0])/2;
                y=(entry.pixel[1]+panda.pixel[1])/2-54;
            }
        }
        principal=[(.5-x/w)/meta.fx,(.5-y/h)/(meta.fx*aspect)];
        zoom=name==='bed'?1.45:name==='desk'?1.8:name==='window'?1.55:1.95;
    }
    update();
    controls();
}
function stop(){
    clearTimeout(timer);timer=null;
    $('#play').textContent='Replay workflow';
}
function setStage(next,split=false){
    stage=next;compare=split;
    controls();
}
function setPhase(next,initial=false){
    stop();
    phase=next;
    const isOriginal=phase==='restore';
    mark('[data-phase]','phase',phase);
    $('#restore-steps').hidden=$('#restore-controls').hidden=!isOriginal;
    $('#edit-steps').hidden=$('#edit-controls').hidden=isOriginal;
    $('#restore-evidence').hidden=$('#restore-verification').hidden=!isOriginal;
    all('.edit-evidence').forEach(el=>el.hidden=isOriginal);
    $('#agent-heading').textContent=isOriginal?'Recover the original':'Redesign the dorm';
    $('#agent-lede').textContent=isOriginal?'Restore missing surfaces using the objects already in the photograph. Choose a step or replay the executed workflow.':'Start from the restored original. Remove clutter and place newly reconstructed objects from the reference photograph.';
    $('#hero-description').textContent=isOriginal?'Begin with the original dorm photograph. Recover the room’s missing surfaces while preserving its furniture, belongings, and observed appearance. Then explore a new arrangement.':'Use the restored original room as the spatial foundation. Bring the cozy accents from the reference into the existing room.';
    $('#phase-photo').src=isOriginal?'assets/front-restored.webp':'assets/reference-photo.webp';
    $('#phase-photo').alt=isOriginal?'Restored original dorm':'Decorated bedroom reference';
    $('#phase-photo-label').textContent=isOriginal?'Restored original':'Style reference';
    $('#phase-photo-caption').textContent=isOriginal?'Same objects and layout':'Objects and accents';
    $('#phase-prompt').textContent=isOriginal?'“Reconstruct my room, including the surfaces missing from the initial 3D model.”':'“Bring the cozy accents into my dorm. Clear the bed and keep the furniture.”';
    $('#next-phase').textContent=isOriginal?'Continue to redesign →':'← Return to the original room';
    if(!initial)setStage(isOriginal?3:7,false);
    if(ready || initial) controls();
    if(!initial){
        const url=new URL(location.href);
        isOriginal?url.searchParams.delete('phase'):url.searchParams.set('phase','edit');
        history.replaceState(null,'',url);
    }
}
function fail(error){
    $('#loading').hidden=false;
    $('#loading').textContent='3D preview unavailable. Reload to retry.';
    $('#poster').hidden=false;
    console.warn(error);
}
function setupReport(){
    const list=$('#asset-list');
    for(const item of meta.operations){
        const label=document.createElement('label');
        const check=document.createElement('input');
        check.type='checkbox';check.checked=true;check.value=item.layer;
        const img=document.createElement('img');img.src='assets/'+item.name+'.webp';img.alt='';
        const title=document.createElement('span');
        title.textContent={lamp:'Orange lamp',panda:'Panda',donut:'Donut cushion',flower:'Flower cushion'}[item.name]||item.name;
        label.append(check,img,title);list.append(label);
        check.onchange=()=>{stop();setStage(7,compare);};
    }
    for(const row of meta.coverage){
        const tr=document.createElement('tr');
        for(const value of [row.angle+'°',fmt(row.removed),fmt(row.filled),fmt(row.edited)]){
            const td=document.createElement('td');td.textContent=value;tr.append(td);
        }
        $('#edit-rows').append(tr);
    }
    const r=meta.refinement;
    $('#verification-caption').textContent=fmt(meta.selected)+' selected source Gaussians · '+fmt(r.learned_gaussians)+' neural RGB-D Gaussians after fusion · '+fmt(r.geometric_residual_gaussians)+' residual coverage splats. Four Tripo generation jobs completed.';
    $('#rgbd-description').textContent='Three executed bed-repair passes through FLUX → LDCM → SHARP RGB-D. The agent fuses valid splats, corrects the dark fabric using adjacent observed texture and depth, and fills residual gaps.';
    const sides=meta.side_background.coverage.filter(row=>Math.abs(row.angle)===22);
    $('#side-metric').textContent=fmt(meta.side_background.added)+' added Gaussians. At the two additional ±22° views, low-coverage pixels decreased from '+fmt(sides.reduce((sum,r)=>sum+r.before,0))+' to '+fmt(sides.reduce((sum,r)=>sum+r.after,0))+'. Some seams remain.';
    const restoration=meta.restoration;
    for(const item of restoration.objects){
        if(item.accepted){
            const label=document.createElement('label');
            const check=document.createElement('input');check.type='checkbox';check.checked=true;check.value=item.bit;
            const img=document.createElement('img');img.src='assets/restore-'+item.name+'.webp';img.alt='';
            const title=document.createElement('span');title.textContent=names[item.name]||item.name;
            label.append(check,img,title);$('#restore-assets').append(label);
            check.onchange=()=>{stop();setStage(3,compare);};
        }
        const card=document.createElement('article');card.className='restore-card';
        const pair=document.createElement('div');pair.className='candidate-pair';
        const selection=document.createElement('img');
        selection.src='assets/restore-'+item.name+'-selection.webp';selection.alt='Detected selection of '+(names[item.name]||item.name);
        const image=document.createElement('img');
        image.src='assets/restore-'+item.name+'.webp';image.alt='Tripo candidate for '+(names[item.name]||item.name);
        pair.append(selection,image);
        const title=document.createElement('h3');title.textContent=names[item.name]||item.name;
        const verdict=document.createElement('p');verdict.className=item.accepted?'fit':'retained';
        verdict.textContent=item.accepted?'Unseen surfaces accepted':'Keep original geometry';
        const details=document.createElement('p');
        details.textContent=item.chosen?'Overlap '+Math.round(item.chosen.iou*100)+'% · depth error '+(item.chosen.depth_error*100).toFixed(1)+'% · '+fmt(item.added||0)+' added Gaussians':'No reliable candidate placement.';
        card.append(pair,title,verdict,details);$('#restore-evidence-grid').append(card);
    }
    const rejected=restoration.objects.filter(o=>!o.accepted).map(o=>names[o.name]||o.name);
    $('#kept-note').textContent=rejected.length?'Original retained after fit checks: '+rejected.join(', ')+'.':'All original source points are preserved.';
    const newViews=restoration.background_runs.filter(r=>r.run.startsWith('new original dorm'));
    $('#restore-summary').textContent='Grounding DINO + SlimSAM + Smart Segment · '+fmt(restoration.source_retained)+' source Gaussians kept · '+fmt(restoration.objects_added)+' object completion Gaussians · '+fmt(restoration.neural_background)+' neural RGB-D background Gaussians and '+fmt(restoration.window_background)+' observed-texture window splats. The neural background reuses the earlier same-dorm side views'+(newViews.length?' and '+newViews.length+' newly completed original-room side views.':'. The new wider-view runs are pending retrieval.');
    for(const row of restoration.metrics){
        const tr=document.createElement('tr');
        for(const value of [row.angle+'°',fmt(row.sharp_low_alpha),fmt(row.restored_low_alpha)]){
            const td=document.createElement('td');td.textContent=value;tr.append(td);
        }
        $('#restore-rows').append(tr);
    }
    const front=restoration.metrics.find(r=>r.angle===0);
    $('#restore-metric').textContent='Mean absolute source-view RGB change: '+(front.source_rgb_mae*100).toFixed(3)+'% of the color range. Coverage measures visible gaps; unseen surfaces remain estimated.';
    if(new URLSearchParams(location.search).get('phase')==='edit'){
        stage=7;setPhase('edit',true);
    }else setPhase('restore',true);
}
async function start(){
    try{
        const response=await fetch('assets/report.json');
        if(!response.ok)throw Error('Report unavailable');
        meta=await response.json();
        setupReport();
        renderer=createRenderer(canvas);
        worker=new Worker('orbit-worker.js?v=restore1');
        worker.onerror=fail;
        worker.onmessage=({data})=>{
            if(data.error)return fail(data.error);
            if(data.texture){renderer.texture(data.texture,data.start);return;}
            if(data.loaded){preset('room');return;}
            if(data.order){
                sorting=false;renderer.sort(data);requestOrder();
                if(!ready){
                    ready=true;canvas.hidden=false;$('#poster').hidden=$('#loading').hidden=true;
                    $('.agent').inert=false;$('.view-controls').inert=false;
                }
                draw();
            }
        };
        worker.postMessage({scene:'dorm',path:'assets/scene.bin',count:meta.count});
    }catch(e){fail(e);}
}
function resize(){
    const width=Math.round(Math.min(1350,viewport.clientWidth*Math.max(1.25,devicePixelRatio)));
    canvas.width=width;
    canvas.height=Math.round(width*viewport.clientHeight/viewport.clientWidth);
    if(ready&&lens==='room')preset('room');
    else draw();
}
resize();new ResizeObserver(resize).observe(viewport);
$('.agent').inert=$('.view-controls').inert=true;
all('[data-view]').forEach(b=>b.onclick=()=>{stop();preset(b.dataset.view);});
all('[data-angle]').forEach(b=>b.onclick=()=>{yaw=Number(b.dataset.angle);tilt=0;update();});
all('[data-step]').forEach(b=>b.onclick=()=>{stop();setStage(Number(b.dataset.step));});
all('[data-phase]').forEach(b=>b.onclick=()=>{if(ready)setPhase(b.dataset.phase);});
$('#next-phase').onclick=()=>setPhase(phase==='restore'?'edit':'restore');
$('#background').onchange=()=>{stop();setStage(7,compare);};
$('#restore-background').onchange=()=>{stop();setStage(stage<3?3:stage,compare);};
$('#compare').onclick=()=>{
    stop();
    if(stage<2||stage===4)setStage(phase==='restore'?3:7,true);else setStage(stage,!compare);
};
$('#play').onclick=()=>{
    if(timer){stop();return;}
    $('#play').textContent='Pause replay';
    let i=phase==='restore'?0:4;
    const end=phase==='restore'?3:7;
    function advance(){
        setStage(i++);
        if(i<=end)timer=setTimeout(advance,1750);else stop();
    }
    advance();
};
let pointer;
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
    if(!ready)return;
    canvas.setPointerCapture(e.pointerId);pointer=e;
};
canvas.onpointermove=e=>{
    if(!pointer||!ready)return;
    const dx=(e.clientX-pointer.clientX)/canvas.clientWidth;
    const dy=(e.clientY-pointer.clientY)/canvas.clientWidth;
    pointer=e;
    if(e.shiftKey||e.buttons===2){
        panX+=dx*3.04/zoom;panY+=dy*3.04/zoom;
    }else{
        yaw=clamp(yaw-dx*85,-47,47);
        tilt=clamp(tilt+dy*75,-24,38);
    }
    update(true);
};
canvas.onlostpointercapture=()=>pointer=null;
canvas.onwheel=e=>{
    if(!ready)return;
    e.preventDefault();zoom=clamp(zoom*Math.exp(-e.deltaY*.0017),.4,6);
    update(true);
};
canvas.onkeydown=e=>{
    if(!ready)return;
    if(e.key==='Home'){preset('room');e.preventDefault();return;}
    if(!e.key.startsWith('Arrow'))return;
    e.preventDefault();
    yaw=clamp(yaw+(e.key==='ArrowLeft'?-4:e.key==='ArrowRight'?4:0),-47,47);
    tilt=clamp(tilt+(e.key==='ArrowUp'?4:e.key==='ArrowDown'?-4:0),-24,38);
    update();
};
guide.onpointerdown=e=>guide.setPointerCapture(e.pointerId);
guide.onpointermove=e=>{
    if(!guide.hasPointerCapture(e.pointerId))return;
    const bounds=viewport.getBoundingClientRect();
    reveal=clamp((e.clientX-bounds.left)/bounds.width,.02,.98);controls();
};
guide.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();reveal=clamp(reveal+(e.key==='ArrowRight'?.03:-.03),.02,.98);controls();
};
start();
