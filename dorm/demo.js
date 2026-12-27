// The main visitor experience uses the real dorm captures and live WebGL layers.
(() => {
const $=s=>document.querySelector(s);
const all=s=>[...document.querySelectorAll(s)];
const canvas=$('#scene');
const viewport=$('#viewport');
const guide=$('#divider');

const base='dorm/assets/';
const labels=['SHARP','Selection','Objects restored','Restored room','Clothing','Clothes removed','Bed repaired','Redesigned room'];
const descriptions=[
    'SHARP predicts the scene from one photo. Look for gaps at the edge of the desk and beside the window.',
    'Grounding DINO finds the furniture. Smart Segment turns SlimSAM masks into groups of 3D Gaussians.',
    'Four Tripo candidates pass the fit checks. We keep the original white lamp and add only missing surfaces.',
    'Look beside the window. Compare the repair with the initial SHARP scene from the same angle.',
    'Smart Segment selects the dark clothing on the bed. The rest of the furniture stays in place.',
    'Removing the clothes reveals an empty patch. The camera never saw the fabric beneath them.',
    'Three RGB-D passes fill the gap. Nearby bedding guides the patch’s color and depth.',
    'The orange lamp, panda and two cushions come from the reference bedroom. Check their placement from the side.'
];
let fallback=false;
let meta,renderer,worker,pose,pending,sorting=false,ready=false,frame;
let phase='restore',stage=3,compare=false,reveal=.48,lens='room',yaw=26,tilt=0,zoom,panX,panY,principal,timer,settle;
const names={chair:'Office chair',pillow:'Gray pillow',study_lamp:'White study lamp',bed:'Bed',desk:'Wooden desk'};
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

const backup=['front-sharp.webp','restore-detection.webp','front-objects.jpg','front-restored.webp',
              'clutter-selection.webp','removed.jpg','completed.webp','furnished.webp'];
function still(frame){
    if((frame===0||frame===3)&&Math.abs(yaw)===26)return (frame?'restored-':'sharp-')+yaw+'.webp';
    return backup[frame];
}
function controls(){
    const split=compare&&(stage===2||stage===3||stage>=5);
    $('#stage-label').textContent=split?(phase==='restore'?'SHARP':'Restored'):labels[stage];
    $('#edited-tag').textContent=labels[stage];
    guide.hidden=$('#edited-tag').hidden=!split;
    guide.style.left=(reveal*100)+'%';
    guide.setAttribute('aria-valuenow',String(Math.round(reveal*100)));
    $('#compare').setAttribute('aria-pressed',String(split));
    $('#status').textContent=descriptions[stage];
    $('#drag').hidden=split||!ready||$('#scene').matches(':active');
    mark('[data-step]','step',stage);
    mark('[data-angle]','angle',yaw);
    $('#focus').value=lens;
    if(!ready){
        const poster=$('#poster');
        poster.src=base+still(stage);poster.alt=labels[stage]+' · recorded preview';
        poster.style.objectFit=stage===4?'contain':'cover';
        poster.style.clipPath=split?'inset(0 0 0 '+reveal*100+'%)':'';
        viewport.style.backgroundImage=split?'url("'+base+still(stage>=5?3:0)+'")':'';
        viewport.style.backgroundSize='cover';
        for(const b of all('[data-angle]'))b.disabled=fallback&&stage!==0&&stage!==3;
    }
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
    $('#readout').textContent=Math.round(yaw)+'° orbit · '+Math.round(tilt)+'° tilt · '+zoom.toFixed(1)+'×';
    mark('[data-angle]','angle',yaw);
    clearTimeout(settle);
    if(moving)settle=setTimeout(()=>update(),160);
}
function preset(name,angle=0){
    lens=name;
    yaw=angle;tilt=panX=0;panY=.28;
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
    $('#play span').textContent='Replay';
}
function setStage(next,split=false){
    stage=next;compare=split;
    if(fallback && stage!==0 && stage!==3)yaw=0;
    controls();
}
const mobile=matchMedia('(max-width:720px)');
function inputCaption(){
    const restore=phase==='restore';
    $('#input-title').textContent=mobile.matches?(restore?'Input':'Reference'):(restore?'Input photograph':'Style reference');
    $('#input').tabIndex=mobile.matches?0:-1;
    if(mobile.matches)$('#input').setAttribute('role','button');
    else $('#input').removeAttribute('role');
}
mobile.addEventListener('change',inputCaption);
function setPhase(next,initial=false){
    stop();phase=next;
    const restore=phase==='restore';
    mark('[data-phase]','phase',phase);
    $('#restore-steps').hidden=$('#restore-controls').hidden=!restore;
    $('#edit-steps').hidden=$('#edit-controls').hidden=restore;
    $('#scene-title').textContent=restore?'Restore the dorm':'Redesign the dorm';
    $('#story-intro').textContent=restore?'Start with one photo. Recover missing surfaces while keeping the furniture and belongings in place.':'Keep the restored room. Clear the bed and bring in four objects from a second bedroom.';
    $('#source-photo').src=base+(restore?'dorm-photo.webp':'reference-photo.webp');
    $('#source-photo').alt=restore?'Original dorm with study desk and bed':'Decorated bedroom with an orange lamp, panda and cushions';
    $('#input').classList.remove('large');
    inputCaption();
    $('#next-phase span').textContent=restore?'Continue to redesign':'Back to reconstruction';
    if(initial)yaw=restore?26:0;
    setStage(restore?3:7);
    if(!initial){
        const url=new URL(location.href);
        if(restore)url.searchParams.delete('phase');
        else url.searchParams.set('phase','edit');
        if(url.hash)url.hash='demo';
        if(location.protocol!=='file:')history.replaceState(null,'',url);
    }
}
function setupLayers(){
    function layer(list,value,file,name,step){
        const label=document.createElement('label');
        const check=document.createElement('input');
        check.type='checkbox';check.checked=true;check.value=value;
        const img=document.createElement('img');img.src=base+file+'.webp';img.alt='';
        label.append(check,img,name);$(list).append(label);
        check.onchange=()=>{stop();setStage(step,compare);};
    }
    for(const item of meta.operations){
        const name={lamp:'Orange lamp',panda:'Panda',donut:'Donut cushion',flower:'Flower cushion'}[item.name];
        layer('#asset-list',item.layer,item.name,name,7);
    }
    for(const item of meta.restoration.objects){
        if(item.accepted)layer('#restore-assets',item.bit,'restore-'+item.name,names[item.name],3);
    }
}
function fail(error){
    fallback=true;ready=false;worker?.terminate();worker=null;
    $('#layers').disabled=$('#focus').disabled=true;
    canvas.hidden=$('#loading').hidden=true;$('#poster').hidden=false;
    $('#run-note').textContent='Live 3D unavailable. Browse recorded steps, compare frames or reload to try WebGL 2 again.';
    if(stage!==0&&stage!==3)yaw=0;
    controls();console.warn(error);
}
async function start(){
    try{
        if(window.localDemo)meta=window.localDemo.report;
        else {
            const response=await fetch(base+'report.json');
            if(!response.ok)throw Error('Report unavailable');
            meta=await response.json();
        }
        setupLayers();
        window.showResults(meta);
        // Leave bandwidth and GPU memory for the recording until this scene is in view.
        if ('IntersectionObserver' in window) {
            await new Promise(resolve=>{
                const enter=new IntersectionObserver(([entry])=>{
                    if(!entry.isIntersecting)return;
                    enter.disconnect();
                    resolve();
                });
                enter.observe(viewport);
            });
        }
        renderer=createRenderer(canvas);
        worker=window.localDemo?.worker('dorm') || new Worker('dorm/orbit-worker.js?v=release1');
        worker.onerror=fail;
        worker.onmessage=({data})=>{
            try{
                if(data.error)return fail(data.error);
                if(data.file||data.exportError){
                    $('#export-ply').disabled=false;
                    if(data.exportError){
                        $('#export-status').textContent='Could not export this scene. Try again or use the command line.';
                        return;
                    }
                    const link=document.createElement('a');
                    link.href=URL.createObjectURL(data.file);
                    link.download='dorm-'+labels[data.stage].toLowerCase().replaceAll(' ','-')+'.ply';
                    link.click();
                    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
                    $('#export-status').textContent='Prepared '+data.exported.toLocaleString('en-US')+' Gaussians · '+(data.file.size/1e6).toFixed(1)+' MB.';
                    return;
                }
                if(data.progress){
                    $('#loading').textContent=data.progress===100?'Preparing 3D scene…':'Loading 3D · '+data.progress+'%';
                    return;
                }
                if(data.texture){renderer.texture(data.texture,data.start);return;}
                if(data.loaded){preset(lens,yaw);return;}
                if(data.order){
                    sorting=false;renderer.sort(data);requestOrder();
                    if(!ready){
                        ready=true;canvas.hidden=false;$('#poster').hidden=$('#loading').hidden=true;
                        $('#layers').disabled=$('#focus').disabled=false;
                        viewport.style.backgroundImage='';
                        controls();
                    }
                    draw();
                }
            }catch(e){fail(e);}
        };
        worker.postMessage({scene:'dorm',path:'assets/scene.bin',count:meta.count,bytes:meta.bytes});
    }catch(e){fail(e);}
}
function resize(){
    const w=viewport.clientWidth;
    if(!w)return;
    const width=Math.round(Math.min(1350,w*Math.max(1.6,devicePixelRatio)));
    canvas.width=width;canvas.height=Math.round(width*viewport.clientHeight/w);
    draw();
}
resize();new ResizeObserver(resize).observe(viewport);
$('#focus').disabled=$('#layers').disabled=true;
$('#focus').onchange=()=>{stop();preset($('#focus').value);};
$('#scene').addEventListener('webglcontextlost',()=>fail('WebGL context lost.'));
all('[data-angle]').forEach(b=>b.onclick=()=>{
    yaw=Number(b.dataset.angle);tilt=0;
    if(ready)update();else controls();
});
$('#reset').onclick=()=>{if(ready)preset('room');else{yaw=0;controls();}};
function showOnPhone(){
    if(mobile.matches && viewport.getBoundingClientRect().top < -60){
        viewport.scrollIntoView({block:'start'});
    }
}
all('[data-step]').forEach(b=>b.onclick=()=>{stop();setStage(Number(b.dataset.step));showOnPhone();});
all('[data-phase]').forEach(b=>b.onclick=()=>setPhase(b.dataset.phase));
$('#next-phase').onclick=()=>{
    setPhase(phase==='restore'?'edit':'restore');
    if($('#demo').getBoundingClientRect().top<0)$('#demo').scrollIntoView();
};
$('#layers').onclick=()=>{
    stop();
    if(!$('#export-ply').disabled)$('#export-status').textContent=labels[stage]+'. Allow up to 145 MB. Selection highlights are excluded.';
    $('#layer-dialog').showModal();
};
$('#layer-dialog').addEventListener('change',()=>{
    if(!$('#export-ply').disabled)$('#export-status').textContent='Export '+labels[stage].toLowerCase()+' with these layers. Allow up to 145 MB.';
});
$('#export-ply').onclick=()=>{
    if(!ready)return;
    $('#export-ply').disabled=true;
    $('#export-status').textContent='Preparing the PLY file…';
    worker.postMessage({exportMode:mode()});
};
$('#layer-dialog').onclick=e=>{if(e.target===$('#layer-dialog')){
    const b=e.target.getBoundingClientRect();
    if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)e.target.close();
}};
function enlarge(on){
    $('#viewer').classList.toggle('expanded',on);
    $('#shrink').hidden=!on;
    $('#readout').hidden=!on||!ready;
    (on?$('#shrink'):$('#expand')).focus({preventScroll:true});
}
$('#expand').onclick=()=>enlarge(true);
$('#shrink').onclick=()=>enlarge(false);
document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&$('#viewer').classList.contains('expanded'))enlarge(false);
});
$('#input').onclick=()=>{if(mobile.matches)$('#input').classList.toggle('large');};
$('#input').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('#input').click();}};
$('#background').onchange=()=>{stop();setStage(7,compare);};
$('#restore-background').onchange=()=>{stop();setStage(stage<3?3:stage,compare);};
$('#compare').onclick=()=>{
    stop();
    if(stage<2||stage===4)setStage(phase==='restore'?3:7,true);else setStage(stage,!compare);
};
$('#play').onclick=()=>{
    if(timer){stop();return;}
    showOnPhone();
    $('#play span').textContent='Stop';
    let i=phase==='restore'?0:4;
    const end=phase==='restore'?3:7;
    function advance(){
        setStage(i++);
        if(i<=end)timer=setTimeout(advance,1750);else stop();
    }
    advance();
};

$('#edit-link').onclick=e=>{
    e.preventDefault();setPhase('edit');$('#demo').scrollIntoView();
    if(ready)preset('room');
    $('#play').click();
};
let pointer;
canvas.oncontextmenu=e=>e.preventDefault();
canvas.onpointerdown=e=>{
    if(!ready)return;
    canvas.setPointerCapture(e.pointerId);pointer=e;
    $('#drag').hidden=true;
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
    if(['+','=','-'].includes(e.key)){
        e.preventDefault();zoom=clamp(zoom*(e.key==='-'?.85:1.18),.4,6);update();return;
    }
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

setPhase(new URLSearchParams(location.search).get('phase')==='edit'?'edit':'restore',true);
start();
})();
