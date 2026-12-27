// Still frames explain the measurements without booting another 3D viewer.
(() => {
const $=s=>document.querySelector(s);
const all=s=>[...document.querySelectorAll(s)];
const samples=[
    [
        ['Stroke','assets/walkthrough/stroke.webp','One stroke crosses both armrests while avoiding the book.'],
        ['3D selection','assets/walkthrough/selection.webp','Smart Segment selects 59,387 Gaussians. The book stays outside the yellow selection.'],
        ['Mask','assets/walkthrough/mask.png','The exported image mask shows the opening where the book obscured the chair.'],
        ['Cutout','assets/walkthrough/cutout.jpg','The selected Gaussians show only the surfaces visible from this view.']
    ],
    [
        ['Photo cutout','assets/repair/chair-photo.png','We cut the chair out of the original photo by hand. The book hides part of the upholstery.'],
        ['GPT Image','assets/repair/chair-image.png','GPT Image filled the missing fabric. This completed image went to TripoSplat.'],
        ['Aligned','assets/walkthrough/model.jpg','We fitted the TripoSplat model to the original 3D selection. The silhouette IoU in this view was 87.9%.'],
        ['Side view','assets/walkthrough/side.webp','At 90°, the outline shows the fitted model next to the visible surface. The hidden shape is an estimate.'],
        ['After Apply','assets/walkthrough/applied.webp','The book stays in place. A gap opens under the new chair.']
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
            $('#sample').classList.toggle('wide',/\/(side|applied)\.webp$/.test(img));
            $('#sample').alt=caption;
            $('#sample-caption').textContent=caption;
            for(const other of frames.children)other.setAttribute('aria-pressed',String(btn===other));
        };
        frames.append(btn);
    }
    frames.children[[0,3,3][index]].click();
}
all('[data-method]').forEach((btn,i)=>btn.onclick=()=>{
    if(btn.getAttribute('aria-expanded')==='true')return;
    selectMethod(i);
    if(small.matches)btn.scrollIntoView({block:'start'});
});
selectMethod(0);
small.addEventListener('change',placeExample);
})();
