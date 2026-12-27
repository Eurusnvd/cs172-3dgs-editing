'use strict';
const assert = require('node:assert/strict');
const {scene, stages, report} = require('./dorm.cjs');
const dorm = require('../dorm/compose.js');
const raw = scene();
const {restoration: r} = report;
const make = (stage, min=.60, omit=[]) => dorm.configuration(report, stages[stage], min, omit);
const summary = (...args) => dorm.describe(raw, make(...args));
assert.equal(summary('source').count, report.source);
assert.equal(summary('objects').count, report.source + r.objects_added);
const restored = summary('restored');
assert.equal(restored.count, r.total);
assert.equal(restored.layers[0], r.source_retained);
assert.equal(restored.layers[14], r.background_added);
assert.equal(summary('restored',.6,['background']).count, report.source + r.objects_added);
for (const item of r.objects) {
    assert.equal(dorm.approve(item), item.accepted, item.name);
    assert.equal(restored.layers[item.layer], item.added);
}
assert.equal(summary('restored',.8).count, r.total - r.objects.find(o=>o.name==='chair').added);
assert.equal(summary('removed').count, r.total - report.removed);
assert.equal(summary('repaired').count, r.total - report.removed + report.rgbd);
const redesigned = summary('redesigned');
assert.equal(redesigned.count, report.redesigned_total);
for (const item of report.operations) {
    assert.equal(redesigned.layers[item.layer], item.preview_count);
    assert.equal(summary('redesigned',.6,[item.name]).count, redesigned.count-item.preview_count);
}
console.log('Verified both scene compositions, six stages and all five candidate decisions.');

const chunks = dorm.ply(raw, make('restored'));
assert.match(Buffer.from(chunks.next().value).toString(),new RegExp('element vertex '+r.total+'\\n'));
let count = 0;
for (const block of chunks) {
    assert.equal(block.length % dorm.stride, 0);
    const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
    for (let i = 0; i < block.length; i += dorm.stride) {
        let norm = 0;
        for (let j = 0; j < dorm.stride; j += 4) {
            const v = view.getFloat32(i+j,true);
            if (!Number.isFinite(v)) throw Error('Invalid Gaussian attribute');
            if (j >= 40) norm += v*v;
        }
        if (Math.abs(1-norm) > 1e-5) throw Error('Non-unit rotation');
        count++;
    }
}
assert.equal(count, restored.count);
console.log('Checked every PLY property and rotation for',count,'Gaussians.');

// Check the web and offline editions against the same evidence.
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const walk = path.join(root, 'assets', 'walkthrough');
const coverage = JSON.parse(fs.readFileSync(path.join(walk,'chair-coverage.json'), 'utf8'));
const total = values => values.reduce((n,v) => n+v, 0);
assert.equal(coverage.returned + coverage.retired, 59387);
assert.equal(coverage.returned, 1215);
assert.equal(coverage.held_out_views.length, 6);
assert.equal(total(coverage.gaps_before), 13264);
assert.equal(total(coverage.gaps_after), 1253);
assert.equal(coverage.reduction, 1-total(coverage.gaps_after)/total(coverage.gaps_before));
for (const reel of ['recording','film']) {
    for (let i=0; i<5; i++) assert.ok(fs.existsSync(path.join(walk,reel+'-'+i+'.webp')));
}
for (const movie of ['brush-workshop.mp4','from-brush-to-bloom.mp4','brush-workshop-540.mp4','from-brush-to-bloom-540.mp4']) {
    const bytes = fs.readFileSync(path.join(walk,movie));
    const atoms = [];
    let offset = 0;
    while (offset < bytes.length) {
        const length = bytes.readUInt32BE(offset);
        assert.ok(length >= 8 && offset + length <= bytes.length, movie);
        atoms.push(bytes.toString('ascii', offset+4, offset+8));
        offset += length;
    }
    assert.equal(atoms[0], 'ftyp');
    assert.ok(atoms.includes('moov') && atoms.indexOf('moov') < atoms.indexOf('mdat'), movie+' must support progressive loading');
}
for (const group of ['chair','fit','studio']) {
    for (const index of [0,1]) {
        const atlas = fs.readFileSync(path.join(walk,'turn-'+group+'-'+index+'.webp'));
        assert.equal(atlas.toString('ascii',8,12), 'WEBP');
    }
}
for (const page of ['index.html','dorm-view.html','experiments.html','repair.html','palette.css']) {
    const content = fs.readFileSync(path.join(root,page),'utf8');
    const references = content.matchAll(/(?:src=["']|href=["']|url\(["'])([^"']+)["']/g);
    for (const [,url] of references) {
        const file = url.split(/[?#]/)[0];
        if (!file || file.startsWith('https:')) continue;
        assert.ok(fs.existsSync(path.resolve(root,file)), page+' needs '+file);
    }
}
console.log('Checked the two cuts, six chair atlases, coverage totals and static page assets.');
