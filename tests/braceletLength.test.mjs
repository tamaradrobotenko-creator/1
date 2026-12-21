import test from 'node:test';
import assert from 'node:assert/strict';
import {bp001Length} from '../src/lib/braceletLength.ts';
test('BP001 missing catalog length keeps the extender out of the decorated span',()=>{
  assert.deepEqual(bp001Length('BP001',null,null),{baseCm:17,extenderCm:2,maxCm:19});
  assert.equal(bp001Length('bp001',0,0).maxCm,17);
});
test('explicit dimensions take precedence and other SKUs have no override',()=>{
  assert.equal(bp001Length('BP001',18,1).baseCm,18);
  assert.equal(bp001Length('BP002'),null);
});
