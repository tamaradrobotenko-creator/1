import test from 'node:test';
import assert from 'node:assert/strict';
import { arUrls, earPlan, earVisual, placeEars, calibration, measureEar } from '../src/lib/earringSides.ts';

const pair = { category:'EARRINGS', pairConfig:'asymmetric_pair', tryonSpriteLeftUrl:'left.png',
  tryonSpriteRightUrl:'right.png', earringCalibration:{right:{scale:1.25,rotationDeg:10,offsetX:4,offsetY:-6,anchorY:.2}} };
const tracked = ['L','R'].map(side => ({side,keySuffix:side,xPct:50,yPct:50,scale:1,rollDeg:4,headRollDeg:2}));
const place = (product, items=tracked, side='L') => placeEars(product,items,side,400,600);

test('distinct prepared images, including already mirrored pairs', () => {
  for (const pairConfig of ['asymmetric_pair','mirrored_pair']) {
    const p = {...pair,pairConfig,tryonSpriteUrl:'unused'};
    assert.deepEqual(arUrls(p),['left.png','right.png']);
    assert.equal(earVisual(p,'L').spriteUrl,'left.png');
    assert.equal(earVisual(p,'R').spriteUrl,'right.png');
    assert.equal(earVisual(p,'R').mirrorX,false);
    assert.deepEqual(place({...p,tryonSpriteLeftUrl:null}),[]);
  }
});
test('a hidden ear is never substituted with the visible side', () => {
  for(const [pairConfig,index] of [['left_only',0],['right_only',1]]) {
    const p={...pair,pairConfig};
    assert.deepEqual(place(p,[tracked[1-index]]),[]);
    assert.equal(place(p)[0].side,tracked[index].side);
  }
});
test('reference switches sides and applies the same calibration as tracked media', () => {
  const item = place(pair,[{...tracked[0],keySuffix:'SE'}],'R')[0];
  assert.deepEqual(item,{...place(pair)[1],keySuffix:'SE'});
  assert.deepEqual(item,{side:'R',keySuffix:'SE',scale:1.25,xPct:51,yPct:49,rollDeg:14,headRollDeg:12});
  assert.equal(earVisual(pair,'R').anchorY,.2);
  assert.deepEqual(place(pair)[0],tracked[0]);
});
test('one primary asset supports identical pairs and a selectable single', () => {
  const p={...pair,pairConfig:'identical_pair',tryonSpriteUrl:'main'};
  assert.deepEqual(arUrls(p),['main']);
  assert.deepEqual(place(p),tracked);
  assert.deepEqual(place({...p,pairConfig:'universal_single'},tracked,'R'),[tracked[1]]);
});
test('legacy and BP001 retain their primary path', () => {
  for (const category of ['EARRINGS','BRACELETS']) {
    const p={category,tryonSpriteUrl:'main',pairConfig:category==='BRACELETS'?'right_only':undefined};
    assert.equal(earPlan(p),null);
    assert.deepEqual(arUrls(p),['main']);
  }
  assert.equal(calibration({scale:Infinity}).scale,1);
});
test('prepared image aspect and decode failure', async () => {
  globalThis.Image=class { naturalWidth=30; naturalHeight=75; async decode(){ if(this.src==='broken') throw Error(); } };
  try {
    assert.equal(await measureEar('left.png'),true);
    assert.equal(earVisual(pair,'L').spriteAspect,2.5);
    assert.equal(await measureEar('broken'),false);
  } finally { delete globalThis.Image; }
});
