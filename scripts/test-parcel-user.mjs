import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { reactive, computed, ref, watch, nextTick } from "vue";

function page(name, exposed, api, extra = {}, globals = {}) {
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
      onShareTimeline: () => {},
      onLoad: (f) => {
        onLoad = f;
      },
    },
    "../../api": { api: { addresses: async () => [] } },
    "../../api/parcel": { parcelApi: api },
    "../../stores/session": { useSessionStore: () => ({}) },
    "./ui": {
      money: (n) => (n / 100).toFixed(2),
      pickParcelShareImage: () => "https://example.com/share.webp",
      toast: () => {},
      ask: async () => true,
      visit: () => {},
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
    "../../utils/wxAuth": {
      wxLoginCode: async () => "",
    },
    "./media": {
      choosePhoto: async () => "",
      removeTempFile: () => {},
      uploadParcelPhoto: async () => "photo-id",
      ocrPickupPhoto: async () => ({
        available: false,
        pickupCode: "",
        phoneTail: "",
        phone: "",
      }),
    },
    "./ParcelDock.vue": {},
    "./ParcelTakeBar.vue": {},
    "../../components/LiveCameraOverlay.vue": {},
    ...extra,
  };
  vm.runInNewContext(js, {
    setTimeout: (fn, ms) => {
      const t = globalThis.setTimeout(fn, ms);
      if (t && typeof t.unref === "function") t.unref();
      return t;
    },
    clearTimeout: (t) => globalThis.clearTimeout(t),
    ...globals,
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
test("合并取件与收货信息：默认折叠代人取件并在提交时自动同步姓名手机号", async () => {
  const created = [];
  const p = page("create", "form,shot,extraOpen,submit", {
    ...initial,
    entry: async () => ({
      ...entry,
      service: {
        ...entry.service,
        stations: [{ ...station, needName: true, needPhone: true }],
      },
    }),
    quote: async () => ({ fee: 600, discount: 600, payable: 0 }),
    create: async (payload) => {
      created.push(payload);
      return { id: "o1", status: "waiting" };
    },
  });
  p.onLoad({});
  await tick();
  assert.equal(p.extraOpen.value, false);
  p.shot.value = "/tmp/shot-1.jpg";
  Object.assign(p.form, {
    buildingId: "b",
    size: "small",
    mode: "downstairs",
    pickupCode: "14-2-308",
    contactName: "李同学",
    contactPhone: "13900139000",
    authorized: true,
  });
  await nextTick();
  await tick();
  await p.submit();
  assert.equal(created.length, 1);
  assert.equal(created[0].pickupName, "李同学");
  assert.equal(created[0].pickupPhone, "13900139000");
});
test("上传取件截图自动触发 OCR 填充取件码并校验手机尾号", async () => {
  const p = page(
    "create",
    "form,shot,pickShot,ocrNote,ocrPhoneTail,phoneTailWarning",
    initial,
    {
      "./media": {
        choosePhoto: async () => "/tmp/sms.jpg",
        uploadParcelPhoto: async () => "shot-1",
        ocrPickupPhoto: async () => ({
          available: true,
          pickupCode: "14-3-2085",
          phoneTail: "8842",
          phone: "",
        }),
      },
    },
  );
  p.onLoad({});
  await tick();
  p.form.contactPhone = "13800130000";
  await p.pickShot();
  assert.equal(p.shot.value, "/tmp/sms.jpg");
  assert.equal(p.form.pickupCode, "14-3-2085");
  assert.equal(p.ocrPhoneTail.value, "8842");
  assert.ok(p.phoneTailWarning.value.includes("8842"));
  p.form.contactPhone = "13800138842";
  assert.equal(p.phoneTailWarning.value, "");
});
test("按显示顺序定位第一个漏项，折叠区有错会展开，楼下单跳过寝室资料", async () => {
  const p = page("create", "form,shot,submit,extraOpen,markedField,messageFor,alertBanner", {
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
    assert.ok(p.alertBanner.value);
  }
  await check("stationId");
  await check("buildingId", { stationId: "s" });
  await check("mode", { buildingId: "b" });
  await check("size", { mode: "room" });
  await check("pickupCode", { size: "small" });
  await check("shot", { pickupCode: "A" });
  p.shot.value = "/tmp/shot-required.jpg";
  await check("contactName");
  await check("contactPhone", { contactName: "收货人" });
  await check("floor", { contactPhone: "13000000000" });
  await check("room", { floor: "3" });
  await check("pickupPhone", { room: "302", pickupPhone: "12" });
  assert.equal(p.extraOpen.value, true);
  await check("authorized", {
    mode: "downstairs",
    floor: "",
    pickupPhone: "",
  });
});
test("提交未知时同一笔重试复用 requestId，零元单不启动微信支付", async () => {
  const payloads = [];
  let pays = 0;
  const p = page("create", "form,shot,submit,submissionUncertain", {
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
  p.shot.value = "/tmp/shot-retry.jpg";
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

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { resolve, reject, promise };
}

function detailPage() {
  const reads = [],
    photos = [],
    timers = new Map();
  let show, hide;
  const pending = (list) => {
    const job = deferred();
    list.push(job);
    return job.promise;
  };
  const session = reactive({
    user: { id: "buyer", campusId: "campus" },
    ensureLogin: async () => {},
  });
  const p = page(
    "detail",
    "order,shownPhoto,showPhoto,busy,current,loading,run",
    {
      order: () => pending(reads),
      entry: async () => entry,
    },
    {
      "../../stores/session": { useSessionStore: () => session },
      "./media": { downloadPhoto: () => pending(photos) },
      "@dcloudio/uni-app": {
        onLoad: () => {},
        onUnload: () => {},
        onShareAppMessage: () => {},
        onShow: (fn) => {
          show = fn;
        },
        onHide: (fn) => {
          hide = fn;
        },
      },
    },
    {
      setInterval: (fn, ms) => {
        timers.set(ms, fn);
        return ms;
      },
      clearInterval: (ms) => timers.delete(ms),
    },
  );
  return {
    p,
    reads,
    photos,
    session,
    show,
    hide,
    poll: () => timers.get(10000)(),
  };
}

const deliveredOrder = {
  id: "order",
  status: "delivered",
  buyerId: "buyer",
  deliveryPhoto: "delivery-photo",
  actions: ["confirm"],
};

test("每次详情响应慢于轮询间隔仍只发一次，正常刷新期间可以打开凭证", async () => {
  const { p, reads, photos, show, poll } = detailPage();
  show();
  for (let i = 0; i < 4; i++) {
    poll();
    await tick();
  }
  assert.equal(reads.length, 1);
  reads[0].resolve(deliveredOrder);
  await tick();
  assert.equal(p.loading.value, false);
  assert.equal(p.current.value, true);
  const photo = p.showPhoto(deliveredOrder.deliveryPhoto);
  poll();
  await tick();
  reads[1].resolve({ ...deliveredOrder });
  await tick();
  photos[0].resolve("private-file");
  await photo;
  assert.equal(p.shownPhoto.value, "private-file");
});

test("重新进入会丢弃旧页面的响应，写入之后的读数不会被慢轮询覆盖", async () => {
  const { p, reads, show, hide, poll } = detailPage();
  show();
  await tick();
  hide();
  show();
  await tick();
  reads[1].resolve(deliveredOrder);
  await tick();
  reads[0].resolve({ ...deliveredOrder, status: "waiting" });
  await tick();
  assert.equal(p.order.value.status, "delivered");
  poll();
  await tick();
  const operation = deferred();
  const mutation = p.run(() => operation.promise);
  poll();
  await tick();
  assert.equal(reads.length, 3);
  operation.resolve();
  await tick();
  reads[3].resolve({ ...deliveredOrder, status: "completed", actions: [] });
  await mutation;
  reads[2].resolve(deliveredOrder);
  await tick();
  assert.equal(p.order.value.status, "completed");
});

test("凭证下载中发生撤权、页面隐藏或账号变化均不会显示先前的照片", async () => {
  const { p, reads, photos, session, show, hide, poll } = detailPage();
  show();
  await tick();
  reads[0].resolve(deliveredOrder);
  await tick();
  const removed = p.showPhoto(deliveredOrder.deliveryPhoto);
  poll();
  await tick();
  reads[1].resolve({ ...deliveredOrder, deliveryPhoto: null });
  await tick();
  photos[0].resolve("revoked");
  await removed;
  assert.equal(p.shownPhoto.value, "");
  poll();
  await tick();
  reads[2].resolve(deliveredOrder);
  await tick();
  const hidden = p.showPhoto(deliveredOrder.deliveryPhoto);
  hide();
  show();
  await tick();
  reads[3].resolve(deliveredOrder);
  await tick();
  photos[1].resolve("previous-visit");
  await hidden;
  assert.equal(p.shownPhoto.value, "");
  const priorViewer = p.showPhoto(deliveredOrder.deliveryPhoto);
  session.user.id = "different-user";
  await tick();
  photos[2].resolve("previous-user");
  await priorViewer;
  assert.equal(p.current.value, false);
  assert.equal(p.shownPhoto.value, "");
  reads[4].reject(new Error("no access"));
  await tick();
});

test("个人收益独立分页，切换后不混入旧页或重复预计收益", async () => {
  const reads = [];
  const first = {
    id: "post",
    amount: 800,
    orderId: "own-order",
    billPeriod: "2026-11-02",
    status: "billed",
  };
  const second = {
    id: "prior",
    amount: 1200,
    orderId: "another-order",
    status: "estimated",
  };
  const bank = {
    id: "bill",
    payable: 2000,
    transferAmount: 2000,
    status: "paid",
  };
  const p = page(
    "earnings",
    "view,orders,bills,total,page,next,select,refresh,billState",
    {
      earnings: (n) => {
        reads.push(["orders", n]);
        if (n === 1) return Promise.resolve({ list: [first], total: 2 });
        return late.promise;
      },
      earningBills: (n) => {
        reads.push(["bills", n]);
        return Promise.resolve({ list: [bank], total: 1 });
      },
    },
  );
  const late = deferred();
  await p.refresh();
  const pendingOrder = p.next();
  p.select("bills");
  await tick();
  late.resolve({ list: [second], total: 2 });
  await pendingOrder;
  assert.equal(p.page.value, 1);
  assert.equal(p.total.value, 1);
  assert.equal(p.bills.value.length, 1);
  assert.equal(p.orders.value.length, 0);
  assert.equal(p.billState(bank), "已到账");
  assert.equal(p.billState({ ...bank, status: "processing" }), "打款中");
  assert.equal(p.billState({ ...bank, status: "no_payment" }), "本期无应付");
  await p.next();
  assert.deepEqual(reads, [
    ["orders", 1],
    ["orders", 2],
    ["bills", 1],
  ]);
});

test("首页快递代拿入口等待登录完成后再查询，切号丢弃晚到结果且下拉刷新同步更新", async () => {
  const indexSource = fs.readFileSync(
    new URL("../src/pages/index/index.vue", import.meta.url),
    "utf8",
  );
  const script = indexSource.match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1];
  assert.match(script, /onPullDownRefresh[\s\S]*loadParcelEntry\(\)/);
  const ast = ts.createSourceFile("index.ts", script, ts.ScriptTarget.Latest, true);
  const loader = ast.statements
    .filter((s) => ts.isFunctionDeclaration(s) && s.name?.text === "loadParcelEntry")
    .map((s) => s.getText(ast))
    .join("\n");
  const login = deferred();
  const entryReply = deferred();
  const storage = new Map();
  let entryCalls = 0;
  const parcelEntryEnabled = { value: false };
  const parcelWaitingCount = { value: 0 };
  const parcelMaxReward = { value: 0 };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      `let parcelEntryRequest = 0;\n${loader}\nexport { loadParcelEntry };`,
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    {
      exports,
      parcelEntryEnabled,
      parcelWaitingCount,
      parcelMaxReward,
      uni: { getStorageSync: (k) => storage.get(k) || "" },
      useSessionStore: () => ({
        ensureLogin: async () => {
          await login.promise;
          storage.set("token", "user-a");
        },
      }),
      parcelApi: {
        entry: (silent) => {
          assert.equal(silent, true);
          assert.equal(storage.get("token"), "user-a");
          entryCalls++;
          return entryReply.promise;
        },
      },
    },
  );
  const running = exports.loadParcelEntry();
  await tick();
  assert.equal(entryCalls, 0);
  login.resolve();
  await tick();
  await tick();
  assert.equal(entryCalls, 1);
  entryReply.resolve({ enabled: true, waitingCount: 3, maxReward: 420 });
  await running;
  assert.equal(parcelEntryEnabled.value, true);
  assert.equal(parcelWaitingCount.value, 3);
  assert.equal(parcelMaxReward.value, 420);

  // 切号后晚到响应不能覆盖当前态
  const stale = deferred();
  const staleBox = { value: false };
  const staleWaiting = { value: 0 };
  const staleReward = { value: 0 };
  const staleExports = {};
  const staleStorage = new Map([["token", "user-a"]]);
  vm.runInNewContext(
    ts.transpileModule(
      `let parcelEntryRequest = 0;\n${loader}\nexport { loadParcelEntry };`,
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    {
      exports: staleExports,
      parcelEntryEnabled: staleBox,
      parcelWaitingCount: staleWaiting,
      parcelMaxReward: staleReward,
      uni: { getStorageSync: (k) => staleStorage.get(k) || "" },
      useSessionStore: () => ({ ensureLogin: async () => {} }),
      parcelApi: { entry: () => stale.promise },
    },
  );
  const oldRun = staleExports.loadParcelEntry();
  await tick();
  staleStorage.set("token", "user-b");
  stale.resolve({ enabled: true, waitingCount: 5, maxReward: 500 });
  await oldRun;
  assert.equal(staleBox.value, false);
  assert.equal(staleWaiting.value, 0);
  assert.equal(staleReward.value, 0);
});

test("下单页自动预填用户默认收货地址的楼栋、楼层、寝室与联系方式", async () => {
  const p = page(
    "create",
    "form,load",
    {
      entry: async () => ({
        enabled: true,
        open: true,
        verified: true,
        agreed: true,
        service: {
          stations: [{ id: "st1", name: "东门驿站", open: true }],
          buildings: [
            { id: "b1", name: "西区5栋", downstairs: true, room: true, point: "楼下门口" },
            { id: "b2", name: "西区6栋", downstairs: true, room: true, point: "楼下门口" },
          ],
          prices: {
            small: { downstairs: 300, room: 500 },
            medium: { downstairs: 500, room: 700 },
            large: { downstairs: 800, room: 1000 },
          },
          tips: [100, 200, 300],
        },
      }),
      coupons: async () => ({ available: [], owned: [] }),
      quote: async () => ({ fee: 300, discount: 0, payAmount: 300 }),
    },
    {
      "../../api": {
        api: {
          addresses: async () => [
            {
              id: "addr-1",
              buildingId: "b2",
              buildingName: "西区6栋",
              floor: 4,
              room: "408",
              contactName: "张三",
              phone: "13800138000",
              isDefault: true,
            },
          ],
        },
      },
    },
  );
  await p.load();
  assert.equal(p.form.stationId, "st1");
  assert.equal(p.form.buildingId, "b2");
  assert.equal(p.form.contactName, "张三");
  assert.equal(p.form.contactPhone, "13800138000");
  assert.equal(p.form.floor, "4");
  assert.equal(p.form.room, "408");
});

test("抢单大厅区分无筛选空态与筛选后为空，清空筛选会重新加载列表", async () => {
  const filters = [];
  const p = page("hall", "refresh,changeFilter,resetFilters,hasFilter,station,mode,building", {
    entry: async () => entry,
    hall: async (_page, filter) => {
      filters.push({ ...filter });
      return { list: [], total: 0 };
    },
  });
  await p.refresh();
  assert.equal(p.hasFilter.value, false);
  await p.changeFilter("station", "s");
  assert.equal(p.hasFilter.value, true);
  await p.resetFilters();
  assert.equal(p.hasFilter.value, false);
  assert.equal(p.station.value, "");
  assert.equal(p.mode.value, "");
  assert.equal(p.building.value, "");
  assert.equal(filters.at(-1).stationId, "");
});

test("下单页支持最多 10 个取件码独立选规格按件计费，详情页支持多张取件凭证鉴权查看", async () => {
  const created = [];
  const p = page("create", "form,shot,setPackageShot,addPackage,setPackageSize,onPackageCodeInput,fullPrice,packageCount,submit", {
    ...initial,
    quote: async () => ({ fee: 1500, discount: 0, payable: 1500 }),
    create: async (payload) => {
      created.push(payload);
      return { id: "multi-1", status: "waiting" };
    },
  });
  p.onLoad({});
  await tick();
  p.shot.value = "/tmp/shot-m0.jpg";
  Object.assign(p.form, {
    buildingId: "b",
    size: "small",
    mode: "downstairs",
    pickupCode: "1-1-101",
    contactName: "王同学",
    contactPhone: "13900139001",
    authorized: true,
  });
  p.addPackage();
  p.setPackageSize(1, "large");
  p.onPackageCodeInput(1, { detail: { value: "2-2-202" } });
  p.setPackageShot(1, "/tmp/shot-m1.jpg");
  await nextTick();
  await tick();
  assert.equal(p.packageCount.value, 2);
  assert.equal(p.fullPrice.value, 1500);
  await p.submit();
  assert.equal(created.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(created[0].items)), [
    { size: "small", code: "1-1-101", screenshotId: "photo-id" },
    { size: "large", code: "2-2-202", screenshotId: "photo-id" },
  ]);

  // 未先选规格直接点「多件同取」时应自动初始化默认小件，不能导致选规格死锁；且最多添加至 10 件
  const pCap = page("create", "form,addPackage,packageCount,selection", initial);
  pCap.onLoad({});
  await tick();
  assert.equal(pCap.form.size, "");
  pCap.addPackage();
  assert.equal(pCap.form.size, "small");
  pCap.form.buildingId = "b";
  pCap.form.mode = "downstairs";
  assert.ok(pCap.selection.value);
  for (let i = 0; i < 15; i++) pCap.addPackage();
  assert.equal(pCap.packageCount.value, 10);

  // 详情页支持 pickupPhotos 多图凭证鉴权
  const d = page(
    "detail",
    "order,canReadPhoto,pickupProofButtons",
    {},
    { "../../stores/session": { useSessionStore: () => ({ user: { id: "buyer" } }) } },
  );
  d.order.value = {
    id: "multi-1",
    size: "large",
    pickupPhotos: [
      { kind: "overview", photoId: "p-ov" },
      { kind: "waybill", photoId: "p-w0", packageIndex: 0 },
      { kind: "waybill", photoId: "p-w1", packageIndex: 1 },
    ],
  };
  assert.equal(d.canReadPhoto(d.order.value, "p-ov"), true);
  assert.equal(d.canReadPhoto(d.order.value, "p-w1"), true);
  assert.equal(d.canReadPhoto(d.order.value, "p-other"), false);
  assert.deepEqual(
    JSON.parse(JSON.stringify(d.pickupProofButtons.value.map((b) => b.label))),
    ["取件全景图", "面单 #1", "面单 #2"],
  );
});

test("加急开关透传报价与下单、每件可独立传截图，大厅支持全部/待接单/已接单三态切换", async () => {
  const quotes = [];
  const created = [];
  const p = page(
    "create",
    "form,onUrgentChange,addPackage,setPackageSize,onPackageCodeInput,pickPackageShot,submit",
    {
      ...initial,
      entry: async () => ({
        ...entry,
        service: { ...entry.service, urgentFee: 200 },
      }),
      quote: async (q) => {
        quotes.push(JSON.parse(JSON.stringify(q)));
        return { fee: 600, urgent: !!q.urgent, urgentFee: q.urgent ? 200 : 0, discount: 0, payable: q.urgent ? 800 : 600 };
      },
      create: async (payload) => {
        created.push(JSON.parse(JSON.stringify(payload)));
        return { id: "u-1", status: "waiting" };
      },
    },
    {
      "./media": {
        choosePhoto: async () => "/tmp/pkg1.jpg",
        uploadParcelPhoto: async (_oid, path) => `id:${path}`,
        ocrPickupPhoto: async () => ({ available: true, pickupCode: "8-2-901", pickupCodes: ["8-2-901"], phoneTail: "", phone: "" }),
      },
    },
  );
  p.onLoad({});
  await tick();
  Object.assign(p.form, {
    buildingId: "b",
    mode: "downstairs",
    size: "small",
    contactName: "陈同学",
    contactPhone: "13900139002",
    authorized: true,
  });
  p.onUrgentChange({ detail: { value: true } });
  await p.pickPackageShot(0);
  await nextTick();
  await tick();
  assert.equal(p.form.pickupCode, "8-2-901");
  assert.equal(quotes.at(-1).urgent, true);
  await p.submit();
  assert.equal(created.length, 1);
  assert.equal(created[0].urgent, true);
  assert.equal(created[0].quotedUrgentFee, 200);
  assert.equal(created[0].items[0].screenshotId, "id:/tmp/pkg1.jpg");

  // 大厅三态切换：默认 all，切到 waiting / accepted 透传 tab 参数
  const hallCalls = [];
  const h = page("hall", "refresh,changeTab,statusTab,waitingCount,acceptedCount", {
    entry: async () => entry,
    hall: async (_page, filter) => {
      hallCalls.push({ ...filter });
      return { list: [], total: 0, waitingCount: 3, acceptedCount: 5 };
    },
  });
  await h.refresh();
  assert.equal(h.statusTab.value, "all");
  assert.equal(hallCalls.at(-1).tab, "all");
  assert.equal(h.waitingCount.value, 3);
  assert.equal(h.acceptedCount.value, 5);
  await h.changeTab("waiting");
  assert.equal(hallCalls.at(-1).tab, "waiting");
  await h.changeTab("accepted");
  assert.equal(hallCalls.at(-1).tab, "accepted");
});

test("下单页不显示已使用优惠券，且隐藏已用券不影响未达门槛券展示", async () => {
  const p = page("create", "form,unavailableCoupons", {
    ...initial,
    coupons: async () => ({
      available: [],
      owned: [
        { id: "c-used", name: "已用2元券", amount: 200, minSpend: 0, status: "used" },
        { id: "c-min", name: "满10减3券", amount: 300, minSpend: 1000, status: "available" },
      ],
    }),
  });
  p.onLoad({});
  await tick();
  Object.assign(p.form, { buildingId: "b", mode: "downstairs", size: "small" });
  await nextTick();
  const ids = p.unavailableCoupons.value.map((c) => c.id);
  assert.deepEqual(JSON.parse(JSON.stringify(ids)), ["c-min"]);
});
