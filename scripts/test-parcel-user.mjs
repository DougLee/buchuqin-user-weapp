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
    pageScrollTo: () => {},
    stopPullDownRefresh: () => {},
  };
  const deps = {
    vue: { reactive, computed, ref, watch, nextTick },
    "@dcloudio/uni-app": {
      onShow: () => {},
      onHide: () => {},
      onUnload: () => {},
      onPageScroll: () => {},
      onPullDownRefresh: () => {},
      onShareAppMessage: () => {},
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
test("再下一单使用当前订单号，仅对营业时已有生效订单的下单人开放", () => {
  const navigation = [];
  const p = page(
    "detail",
    "order,entry,current,canOrderAgain,orderAgain",
    {},
    {
      "../../stores/session": {
        useSessionStore: () => ({ user: { id: "buyer" } }),
      },
      "./ui": { visit: (...args) => navigation.push(args) },
    },
  );
  p.current.value = true;
  p.entry.value = { ...entry };
  p.order.value = { id: "order/1", buyerId: "buyer", status: "waiting" };
  p.orderAgain();
  assert.deepEqual(navigation, [["create", "repeat=order%2F1"]]);

  for (const changes of [
    { status: "pending_payment", buyerId: "buyer" },
    { status: "waiting", buyerId: "other" },
  ]) {
    p.order.value = { id: "order/1", ...changes };
    assert.equal(p.canOrderAgain.value, false);
    p.orderAgain();
  }
  p.order.value = { id: "order/1", buyerId: "buyer", status: "completed" };
  assert.equal(p.canOrderAgain.value, true);
  p.entry.value.open = false;
  p.orderAgain();
  assert.equal(navigation.length, 1);
});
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
test("四种驿站要求都只展开必填资料，截图和选填信息默认折叠", async () => {
  for (const needName of [true, false]) {
    for (const needPhone of [true, false]) {
      const p = page("create", "pickupGroups,extraOpen", {
        ...initial,
        entry: async () => ({
          ...entry,
          service: {
            ...entry.service,
            stations: [{ ...station, needName, needPhone }],
          },
        }),
      });
      p.onLoad({});
      await tick();
      const groups = p.pickupGroups.value;
      assert.equal(p.extraOpen.value, false);
      assert.deepEqual(
        Array.from(groups[0].fields, (f) => f.key),
        [
          ...(needName ? ["pickupName"] : []),
          ...(needPhone ? ["pickupPhone"] : []),
        ],
      );
      assert.deepEqual(
        Array.from(groups[1].fields, (f) => f.key),
        [
          ...(needName ? [] : ["pickupName"]),
          ...(needPhone ? [] : ["pickupPhone"]),
        ],
      );
    }
  }
});
test("按显示顺序定位第一个漏项，折叠区有错会展开，楼下单跳过寝室资料", async () => {
  const p = page("create", "form,submit,extraOpen,markedField,messageFor", {
    ...initial,
    entry: async () => ({
      ...entry,
      service: {
        ...entry.service,
        stations: [
          { ...station, needName: true },
          { id: "another", name: "南门", open: true },
        ],
      },
    }),
  });
  const anchors = [];
  p.uni.pageScrollTo = ({ selector }) => anchors.push(selector);
  p.onLoad({});
  await tick();
  async function check(field, values = {}) {
    Object.assign(p.form, values);
    await nextTick();
    await tick();
    await p.submit();
    assert.equal(anchors.at(-1), "#parcel-" + field);
    assert.equal(p.markedField.value, field);
    assert.ok(p.messageFor(field));
  }
  await check("stationId");
  await check("size", { stationId: "s" });
  await check("buildingId", { size: "small" });
  await check("mode", { buildingId: "b" });
  await check("pickupCode", { mode: "room" });
  await check("pickupName", { pickupCode: "A" });
  await check("pickupPhone", { pickupName: "取件人", pickupPhone: "12" });
  assert.equal(p.extraOpen.value, true);
  await check("contactName", { pickupPhone: "" });
  await check("contactPhone", { contactName: "收货人" });
  await check("floor", { contactPhone: "13000000000" });
  await check("room", { floor: "3" });
  await check("authorized", { mode: "downstairs", floor: "" });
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

test("大厅原地更新保留筛选，旧筛选的迟到结果和临时断网不会盖掉新列表", async () => {
  const loads = [];
  let settingsOffline = false;
  const p = page(
    "hall",
    "refresh,list,changeFilter,rows,more,station,hasList",
    {
      entry: async () => {
        if (settingsOffline) throw Error("offline");
        return entry;
      },
      hall: (_, filter, options) =>
        new Promise((resolve) => loads.push({ filter, options, resolve })),
    },
  );
  const opened = p.refresh();
  await tick();
  loads[0].resolve({ list: [], total: 0 });
  await opened;
  assert.equal(p.hasList.value, true);

  const old = p.list("poll");
  const filtered = p.changeFilter("station", "south");
  assert.equal(loads[1].options.silent, true);
  assert.equal(loads[2].filter.stationId, "south");
  loads[2].resolve({ list: [{ id: "south-1" }], total: 1 });
  loads[1].resolve({ list: [{ id: "stale" }], total: 1 });
  await Promise.all([old, filtered]);
  assert.equal(p.rows.value[0].id, "south-1");

  settingsOffline = true;
  await p.refresh();
  assert.equal(p.more.value, false);
  assert.equal(p.rows.value[0].id, "south-1");
  const retry = p.list("poll");
  assert.equal(loads[3].filter.stationId, "south");
  loads[3].resolve({ list: [{ id: "south-2" }], total: 1 });
  await retry;
  assert.equal(p.rows.value[0].id, "south-2");
});

test("首次接单先补手机号和规则，原单被接走时给出提示并更新大厅", async () => {
  const order = { id: "original", stationName: "中心驿站", mode: "downstairs" };
  const accepted = [];
  const eligibility = { ...entry };
  const checks = [];
  const api = {
    order: async (id) => {
      checks.push(id);
      return { ...order, actions: ["accept"] };
    },
    entry: async () => ({ ...eligibility }),
    hall: async () => ({
      list: accepted.length ? [] : [order],
      total: accepted.length ? 0 : 1,
    }),
    agree: async () => {
      eligibility.agreed = true;
    },
    act: async (id) => {
      accepted.push(id);
      throw Object.assign(new Error("订单已被接走或已失效"), {
        kind: "business",
        status: 400,
      });
    },
  };
  const p = page(
    "hall",
    "refresh,accept,phone,agree,pending,qualified,notice,rows",
    api,
    {
      "../../stores/session": {
        useSessionStore: () => ({
          bindPhoneByCode: async () => {
            eligibility.verified = true;
          },
        }),
      },
    },
  );
  await p.refresh();
  await p.accept(order);
  await p.phone({ detail: { code: "test-fixture" } });
  await p.agree();
  assert.equal(p.qualified.value, true);
  assert.deepEqual(checks, [order.id]);
  assert.equal(p.pending.value.id, order.id);
  assert.equal(accepted.length, 0);
  await p.accept(p.pending.value);
  assert.deepEqual(accepted, [order.id]);
  assert.equal(p.pending.value, undefined);
  assert.equal(p.rows.value.length, 0);
  assert.match(p.notice.value, /已被接走/);
});

test("资格补齐时原单已失效，立即提示，不再要求用户点确认", async () => {
  const order = { id: "gone", mode: "downstairs" };
  let agreed = false;
  let attempts = 0;
  const p = page("hall", "refresh,accept,agree,pending,rows,notice", {
    entry: async () => ({ ...entry, verified: true, agreed }),
    hall: async () => ({ list: agreed ? [] : [order], total: agreed ? 0 : 1 }),
    agree: async () => {
      agreed = true;
    },
    order: async () => {
      throw Object.assign(Error("订单不在可见范围"), { status: 404 });
    },
    act: async () => {
      attempts++;
    },
  });
  await p.refresh();
  await p.accept(order);
  await p.agree();
  await tick();
  assert.equal(p.pending.value, undefined);
  assert.equal(p.rows.value.length, 0);
  assert.match(p.notice.value, /已被接走/);
  assert.equal(attempts, 0);
});
