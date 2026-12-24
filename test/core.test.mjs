import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {directoryLanguage} from '../assignments/congregation-language.mjs';
import {cleanServiceDays} from '../assignments/service-days-model.mjs';
import {isVolunteer} from '../assignments/volunteer-only.mjs';
import {validDate} from '../delegate-counts/model.mjs';
import {minutes,parseRange} from '../rush-hour/model.mjs';
import {createConfirmedRecordBuffer} from '../territories/planner-records-cache.js';

test('all reviewed modules import without a database', async () => {
  const paths=readFileSync(new URL('../.gitignore',import.meta.url),'utf8').split(/\r?\n/)
    .filter(s=>/^![a-z-]+\/[^/]+\.m?js$/.test(s) && !s.startsWith('!test/')).map(s=>s.slice(1));
  assert.equal(new Set(paths).size,24);
  for (const p of paths) assert.ok(Object.keys(await import('../'+p)).length>0,p);
});
test('language and volunteer flags',()=>{
  assert.equal(directoryLanguage({name:'Sample',language:'Spanish'}),'Spanish');
  assert.equal(isVolunteer({reserve:true}),true);
  assert.equal(isVolunteer({}),false);
});
test('weekday input is deduplicated, sorted and validated',()=>{
  assert.deepEqual(cleanServiceDays(['Friday','Monday','Friday']),['Monday','Friday']);
  assert.throws(()=>cleanServiceDays(['Unknown']));
});
test('calendar validation handles leap years',()=>{
  assert.equal(validDate('2040-02-29'),true);
  assert.equal(validDate('2041-02-29'),false);
});
test('durations support mixed units and ranges',()=>{
  assert.equal(minutes('1 hr 15 min'),75);
  assert.deepEqual(parseRange('25 to 40'),{low:25,high:40});
  assert.throws(()=>minutes('unknown'));
});
test('pending records wait for confirmation',()=>{
  const result=new Map(), apply=createConfirmedRecordBuffer(result);
  const change={type:'added',doc:{id:'demo',data:()=>({value:1})}};
  apply({docChanges:()=>[change],metadata:{hasPendingWrites:true}});
  assert.equal(result.size,0);
  apply({docChanges:()=>[],metadata:{hasPendingWrites:false}});
  assert.ok(result.has('demo'));
});
