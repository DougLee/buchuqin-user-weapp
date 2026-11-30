import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { reactive, computed, ref, watch, nextTick } from "vue";

function page(name, exposed, api, extra = {}) {
  const source = fs
    .readFileSync(
      new URL("../src/pages/parcel/" + name + ".vue", import.meta.url),
      "utf8",
    )
    .split('<script setup lang="ts">')[1]
    .split("</script>")[0];
  const js = ts.transpileModule(
    source + "\nexport default {" + exposed + "};",
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText;
  const exports = {};
  let onLoad = () => {};
  const uni = {
    getStorageSync: () => "fixture-user",
    redirectTo: () => {},
    showToast: () => {},
  };
  const deps = {
    vue: { reactive, computed, ref, watch },
    "@dcloudio/uni-app": {
      onShow: () => {},
      onLoad: (f) => {
        onLoad = f;
      },
    },
    "../../api/parcel": { parcelApi: api },
    "../../stores/session": { useSessionStore: () => ({}) },
    "./ui": {
      money: (n) => (n / 100).toFixed(2),
      toast: () => {},
      ask: async () => true,
      useRefresh: (task) => ({
        refresh: () => task(() => true),
        loading: ref(false),
        failed: ref(false),
      }),
    },
    "../../utils/payment": {
      preloadPayTemplates: async () => {},
      requestSubscribeAuth: () => {},
    },
    "./media": {},
    ...extra,
  };
  vm.runInNewContext(js, {
    exports,
    uni,
    require: (id) => {
      if (!(id in deps)) throw Error(id);
      return deps[id];
    },
  });
  return { ...exports.default, onLoad, uni };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
const station = { id: "s", name: "中心驿站", open: true };
const building = { id: "b", name: "一栋", downstairs: true, room: true };
const entry = {
  enabled: true,
  open: true,
  verified: false,
  agreed: false,
  service: {
    stations: [station],
    buildings: [building],
    prices: {
      small: { downstairs: 600, room: 800 },
      large: { downstairs: 900, room: 1200 },
    },
  },
};
const prior = {
  id: "old",
  stationId: "s",
  buildingId: "b",
  floor: "3",
  room: "302",
  pickupCode: "PRIVATE",
  pickupScreenshot: "PRIVATE",
  size: "large",
  couponId: "coupon",
};
const initial = {
  entry: async () => entry,
  coupons: async () => ({ available: [], owned: [] }),
  order: async () => prior,
  quote: async () => ({ fee: 600, discount: 0, payable: 600 }),
};
test("再下一单仅沿用站点与收货位置，规格、取件码、截图、授权和券重新选择", async () => {
  const p = page("create", "form,shot", initial);
  p.onLoad({ repeat: "old" });
  await tick();
  const f = p.form;
  assert.deepEqual(
    [f.stationId, f.buildingId, f.floor, f.room],
    ["s", "b", "3", "302"],
  );
  assert.deepEqual(
    [f.size, f.pickupCode, p.shot.value, f.couponId, f.authorized],
    ["", "", "", "", false],
  );
});
test("切换规格后的晚到报价不能覆盖新报价", async () => {
  const queries = [];
  const p = page("create", "form,quote", {
    ...initial,
    quote: (q) => new Promise((resolve) => queries.push({ q, resolve })),
  });
  p.onLoad({});
  await tick();
  Object.assign(p.form, { buildingId: "b", size: "small", mode: "downstairs" });
  await nextTick();
  p.form.size = "large";
  await nextTick();
  assert.equal(queries.length, 2);
  queries[1].resolve({ fee: 900, discount: 0, payable: 900 });
  await tick();
  queries[0].resolve({ fee: 600, discount: 0, payable: 600 });
  await tick();
  assert.equal(p.quote.value.fee, 900);
});
test("提交未知时同一笔重试复用 requestId，零元单不启动微信支付", async () => {
  const payloads = [];
  let pays = 0;
  const p = page("create", "form,submit,submissionUncertain", {
    ...initial,
    quote: async () => ({ fee: 600, payable: 0, discount: 600 }),
    create: async (data) => {
      payloads.push(data);
      if (payloads.length === 1)
        throw Object.assign(Error("timeout"), { kind: "network" });
      return { id: "o", status: "waiting" };
    },
    pay: async () => {
      pays++;
      throw Error("unexpected pay");
    },
  });
  p.onLoad({});
  await tick();
  Object.assign(p.form, {
    buildingId: "b",
    size: "small",
    mode: "downstairs",
    pickupCode: "A",
    contactName: "test",
    contactPhone: "13000000000",
    authorized: true,
  });
  await nextTick();
  await tick();
  await p.submit();
  assert.equal(p.submissionUncertain.value, true);
  await p.submit();
  assert.equal(payloads.length, 2);
  assert.ok(payloads[0].requestId);
  assert.equal(payloads[0].requestId, payloads[1].requestId);
  assert.equal(pays, 0);
});
test("未验证可浏览脱敏大厅，点击抢单前不发送接单命令；有资格后保留筛选", async () => {
  const queries = [],
    calls = [];
  const o = {
    id: "o",
    mode: "room",
    buildingName: "桂园",
    stationName: "中心驿站",
  };
  const p = page(
    "hall",
    "refresh,accept,rows,entry,station,pending,lastAccepted",
    {
      entry: async () => entry,
      hall: async (_page, filter) => {
        queries.push({ ...filter });
        return { list: [o], total: 1 };
      },
      act: async (id, action, body) => {
        calls.push({ id, action, body });
        return { ...o, status: "accepted" };
      },
    },
  );
  p.station.value = "s";
  await p.refresh();
  assert.equal(p.rows.value.length, 1);
  await p.accept(o);
  assert.equal(calls.length, 0);
  assert.equal(p.pending.value.id, "o");
  p.entry.value = { ...entry, verified: true, agreed: true };
  await p.accept(o);
  assert.equal(calls[0].action, "accept");
  assert.equal(calls[0].body.canEnter, true);
  assert.equal(queries.at(-1).stationId, "s");
  assert.equal(p.lastAccepted.value.status, "accepted");
});
