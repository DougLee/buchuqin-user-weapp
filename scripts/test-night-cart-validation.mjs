import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';import ts from 'typescript';
function loadUtil(name, dependencies = {}) {
  const source = fs.readFileSync(new URL(`../src/utils/${name}.ts`, import.meta.url), 'utf8');
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, require: id => dependencies[id],
  });
  return exports;
}
const exports = loadUtil('nightCartValidation', { './money': loadUtil('money') });
const issue=exports.nightCartIssue;const now=Date.now(),endsAt=new Date(now+60000).toISOString(),p={stock:10,seckill:{id:'current',endsAt}},line={quantity:1,asSeckill:true,promotionId:'current',promotionEndsAt:endsAt};
test('同SKU新活动不能把旧秒杀行视为有效，停用和过期立即提示重新选购',()=>{assert.equal(issue(line,p,now),'');assert.match(issue(line,{...p,seckill:{id:'next',endsAt}},now),/失效/);assert.match(issue(line,{stock:10},now),/失效/);assert.match(issue(line,p,now+60001),/失效/);});
test('下架、库存不足与非法秒杀数量明确反馈，普通渠道不受秒杀每单限购影响',()=>{assert.match(issue(line,undefined,now),/下架/);assert.match(issue({...line,quantity:2},{stock:1},now),/库存不足/);assert.match(issue({...line,quantity:2},p,now),/限购/);assert.equal(issue({quantity:2},p,now),'');});

test('夜店起送差额：零门槛及刚好达标可以结算，差一分显示准确差额', () => {
  const hint = exports.nightDeliveryHint;
  assert.equal(hint(200, 0), '');
  assert.equal(hint(500, 500), '');
  assert.equal(hint(499, 500), '还差 ¥0.01 起送');
  assert.equal(hint(300), '');
});
