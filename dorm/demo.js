const $=s=>document.querySelector(s);
const all=s=>[...document.querySelectorAll(s)];
const canvas=$('canvas');
const viewport=$('#viewport');
const guide=$('#divider');
const labels=['Original SHARP','Smart Segment','Clutter removed','RGB-D completed','Furnished'];
const descriptions=[
    'A single photograph becomes a Gaussian scene. Orbit to inspect the areas where input evidence ends.',
    'Grounding DINO identifies the clothing. SlimSAM and the actual Smart Segment graph algorithm select its Gaussians.',
    'Removal exposes the missing bedding behind the original clothes. The preserved furniture stays in place.',
    'Inspect the reconstructed bedding. Three neural RGB-D runs provide geometry, refined with adjacent fabric and coverage checks.',
    'New Tripo models are placed on the detected desk, bed and floor. Toggle objects independently or rotate to compare.'
];
let meta,renderer,worker,pose,pending,sorting=false,ready=false,frame;
let stage=4,compare=false,reveal=.48,lens='room',yaw=0,tilt=0,zoom,panX,panY,principal,timer,settle;
const fmt=x=>x.toLocaleString('en-US');
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

function mode(){
    return {scene:'dorm',stage,compare,selected:1,split:reveal,
        accepted:all('#asset-list input:checked').reduce((mask,input)=>mask|Number(input.value),0),
        background:stage>=3&&$('#background').checked,
        sideBackground:stage>=3&&$('#side-background').checked};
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
    const split=compare&&stage>=2;
    $('#original-tag').textContent=split?'Original SHARP':labels[stage];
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
    zoom=meta.fx*Math.min(1,aspect*canvas.height/canvas.width)*.96;
    if(name!=='room'){
        const lookup={desk:'lamp',bed:'flower',floor:'donut'};
        const entry=meta.operations.find(o=>o.name===lookup[name]);
        let [x,y]=entry.pixel;
        y-=name==='desk'?55:name==='bed'?34:30;
        if(name==='bed'){
            const panda=meta.operations.find(o=>o.name==='panda');
            x=(x+panda.pixel[0])/2;
            y=(entry.pixel[1]+panda.pixel[1])/2-54;
        }
        principal=[(.5-x/w)/meta.fx,(.5-y/h)/(meta.fx*aspect)];
        zoom=name==='bed'?1.75:name==='desk'?2.25:1.95;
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
        check.onchange=()=>{stop();setStage(4,compare);};
    }
    for(const row of meta.coverage){
        const tr=document.createElement('tr');
        for(const value of [row.angle+'°',fmt(row.removed),fmt(row.filled),fmt(row.edited)]){
            const td=document.createElement('td');td.textContent=value;tr.append(td);
        }
        $('tbody').append(tr);
    }
    const r=meta.refinement;
    $('#verification-caption').textContent=fmt(meta.selected)+' selected source Gaussians · '+fmt(r.learned_gaussians)+' neural RGB-D Gaussians after fusion · '+fmt(r.geometric_residual_gaussians)+' residual coverage splats. Four Tripo generation jobs completed.';
    $('#rgbd-description').textContent='Three executed bed-repair passes through FLUX → LDCM → SHARP RGB-D. The agent fuses valid splats, corrects the dark fabric using adjacent observed texture and depth, and fills residual gaps.';
    const sides=meta.side_background.coverage.filter(row=>Math.abs(row.angle)===22);
    $('#side-metric').textContent=fmt(meta.side_background.added)+' added Gaussians. At the two additional ±22° views, low-coverage pixels decreased from '+fmt(sides.reduce((sum,r)=>sum+r.before,0))+' to '+fmt(sides.reduce((sum,r)=>sum+r.after,0))+'. Some seams remain.';
}
async function start(){
    try{
        const response=await fetch('assets/report.json');
        if(!response.ok)throw Error('Report unavailable');
        meta=await response.json();
        setupReport();
        renderer=createRenderer(canvas);
        worker=new Worker('orbit-worker.js');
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
$('#background').onchange=()=>{stop();setStage(4,compare);};
$('#side-background').onchange=()=>{stop();setStage(stage<3?4:stage,compare);};
$('#compare').onclick=()=>{
    stop();
    if(stage<2)setStage(4,true);else setStage(stage,!compare);
};
$('#play').onclick=()=>{
    if(timer){stop();return;}
    $('#play').textContent='Pause replay';
    let i=0;
    function advance(){
        setStage(i++);
        if(i<=4)timer=setTimeout(advance,1750);else stop();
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
