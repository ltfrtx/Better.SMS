const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

test('low performance suppresses button feedback and restores it without changing the style', () => {
    const dom=new JSDOM('<!doctype html><html data-motion-style="glass" data-motion-speed="slow"><button>Sample</button></html>',{runScripts:'outside-only'});
    const w=dom.window,d=w.document;let count=0,reduce=false;
    w.matchMedia=()=>({matches:reduce,addEventListener(){}});
    w.Element.prototype.getAnimations=()=>[];
    w.Element.prototype.animate=function(){count++;return{id:'',cancel(){}};};
    for(const file of ['motion.js','ui-feedback.js'])w.eval(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
    const button=d.querySelector('button');button.click();assert.equal(count,1);
    d.documentElement.dataset.lowPerformance='true';button.click();assert.equal(count,1);
    assert.equal(d.documentElement.dataset.motionStyle,'glass');
    d.documentElement.dataset.lowPerformance='false';button.click();assert.equal(count,2);
    reduce=true;button.click();assert.equal(count,2);
    dom.window.close();
});
