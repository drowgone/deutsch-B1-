import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const s=readFileSync(new URL('../android/src/main/assets/phone-ui.js',import.meta.url),'utf8');
const a=s.indexOf('  function phoneBarScroll('),b=s.indexOf('  function phoneScrollFade(',a);
const decide=vm.runInNewContext(s.slice(a,b)+'\nphoneBarScroll;');
test('rails ignore tiny reversals, hide downward, and return upward',()=>{
  assert.equal(decide(false,100,115).tucked,false);
  assert.equal(decide(false,100,124).tucked,true);
  assert.equal(decide(true,200,187).tucked,true);
  assert.equal(decide(true,200,181).tucked,false);
  assert.equal(decide(true,200,54).tucked,false);
  assert.equal(decide(false,100,280,true).tucked,false);
});
