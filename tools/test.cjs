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
