import test from 'node:test';
import assert from 'node:assert/strict';
import {maskBounds} from '../src/lib/braceletPhoto.ts';
const mask = () => new Uint8ClampedArray(100*40*4);
test('reject empty and opaque segmentation',()=>{
  assert.throws(()=>maskBounds(mask(),100,40));
  assert.throws(()=>maskBounds(mask().fill(255),100,40));
});
test('keep detached details, including faint edges with a margin',()=>{
  const a=mask();
  a[4*(20*100+20)+3]=255;
  a[4*(22*100+80)+3]=10;
  assert.deepEqual(maskBounds(a,100,40),{x:16,y:16,width:69,height:11,edge:false});
  a[3]=255;
  const b=maskBounds(a,100,40);
  assert.equal(b.edge,true);
  assert.equal(b.x,0);
  assert.equal(b.y,0);
});
