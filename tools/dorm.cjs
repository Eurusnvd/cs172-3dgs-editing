#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const {parseArgs} = require('node:util');
const dorm = require('../dorm/compose.js');
const report = require('../dorm/assets/report.json');

const stages = {source:0, objects:2, restored:3, removed:5, repaired:6, redesigned:7};
const optional = ['chair','pillow','bed','desk','background','bedding','lamp','panda','donut','flower'];

function scene() {
    const source = path.join(__dirname, '../dorm/assets/scene.bin');
    let bytes;
    if (fs.existsSync(source)) bytes = fs.readFileSync(source);
    else {
        // The offline distribution wraps the same gzipped bytes for file://.
        const wrapped = fs.readFileSync(source + '.js', 'ascii');
        bytes = Buffer.from(wrapped.split('"')[1], 'base64');
    }
    if (bytes.length !== report.bytes) throw new Error('Compressed dorm size differs from report.json');
    const raw = zlib.gunzipSync(bytes);
    if (raw.length !== report.count * 20) throw new Error('Dorm record count differs from report.json');
    return raw;
}

function main() {
    const {values} = parseArgs({options: {
        stage:{type:'string',default:'restored'}, omit:{type:'string',multiple:true,default:[]},
        'min-iou':{type:'string',default:'0.60'}, out:{type:'string'}, help:{type:'boolean',short:'h'}
    }});
    if (values.help) {
        console.log('node tools/dorm.cjs [--stage NAME] [--min-iou 0.60] [--omit LAYER] [--out room.ply]');
        console.log('Stages:', Object.keys(stages).join(', '));
        console.log('Omit one or more layers by repeating --omit:', optional.join(', '));
        return;
    }
    const minIoU = Number(values['min-iou']);
    if (!Object.hasOwn(stages, values.stage)) throw new Error('Unknown stage. Use --help.');
    if (!(minIoU >= .60 && minIoU <= 1)) throw new Error('Choose an overlap threshold from 0.60 to 1.');
    for (const tag of values.omit) if (!optional.includes(tag)) throw new Error('Unknown layer ' + tag);
    const mode = dorm.configuration(report, stages[values.stage], minIoU, values.omit);
    const raw = scene();
    const result = dorm.describe(raw, mode);
    for (const item of report.restoration.objects) {
        console.log(item.name, 'IoU', item.chosen.iou.toFixed(3),
            dorm.approve(item, minIoU) ? 'passed' : 'rejected', '| added', result.layers[item.layer]);
    }
    console.log('Stage', values.stage, '| total', result.count, '| source retained', result.layers[0],
        '| background', result.layers[14], '| bedding', result.layers[15]);
    if (values.out) {
        if (!values.out.toLowerCase().endsWith('.ply')) throw new Error('Use a .ply output path.');
        const fd = fs.openSync(values.out, 'wx');
        try {
            for (const block of dorm.ply(raw, mode, result.count)) {
                let i = 0;
                while (i < block.length) i += fs.writeSync(fd, block, i, block.length - i);
            }
        } finally { fs.closeSync(fd); }
        console.log('Saved', values.out);
    }
}
if (require.main === module) {
    try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {scene, stages, report};
