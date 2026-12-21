<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { onHide, onLoad, onPageScroll, onPullDownRefresh, onShareAppMessage, onShareTimeline, onShow, onUnload } from "@dcloudio/uni-app";
import { parcelApi, type Entry, type ParcelOrder } from "../../api/parcel";
import { useSessionStore } from "../../stores/session";
import ParcelDock from "./ParcelDock.vue";
import ParcelTakeBar from "./ParcelTakeBar.vue";
import { ask, detail, modeLabels, money, pickParcelShareImage, sizeLabels, statuses, timeText, toast } from "./ui";

const session = useSessionStore();
const entry = ref<Entry>();
const rows = ref<ParcelOrder[]>([]);
const lastAccepted = ref<ParcelOrder>();
const pending = ref<ParcelOrder>();
const station = ref("");
const building = ref("");
const mode = ref("");
const statusTab = ref<"all" | "waiting" | "accepted">("all");
const waitingCount = ref(0);
const acceptedCount = ref(0);
const runnerActiveCount = ref(0);
const runnerMaxLimit = ref(5);
const latestActiveOrder = ref<{
  id: string;
  stationName: string;
  buildingName: string;
  status: ParcelOrder["status"];
  pickupBy?: string | null;
} | null>(null);
const activeBannerOrder = computed(() => lastAccepted.value || latestActiveOrder.value);
const displayActiveCount = computed(() => Math.max(runnerActiveCount.value, lastAccepted.value ? 1 : 0));
const openRunnerOrders = () => uni.redirectTo({ url: "/pages/parcel/orders?role=runner" });
const page = ref(1);
const total = ref(0);
const busy = ref(false);
const more = ref(false);
const loading = ref(true);
const failed = ref(false);
const hasList = ref(false);
const updatesAvailable = ref(false);
const notice = ref("");
const userBuildingId = ref<string | null | undefined>(undefined);

const qualified = computed(() => entry.value?.verified && entry.value.agreed);
const allStations = computed(() => [{ id: "", name: "取件地点" }, ...(entry.value?.service.stations || [])]);
const allBuildings = computed(() => [{ id: "", name: "所有楼栋" }, ...(entry.value?.service.buildings || [])]);
const allModes = [{ id: "", name: "配送方式" }, { id: "downstairs", name: "送到楼下" }, { id: "room", name: "送到寝室" }];
const allStatusTabs = computed(() => [
  { id: "all" as const, name: "全部订单" },
  { id: "waiting" as const, name: waitingCount.value > 0 ? `待接单(${waitingCount.value})` : "待接单" },
  { id: "accepted" as const, name: acceptedCount.value > 0 ? `已接单(${acceptedCount.value})` : "已接单" },
]);
const statusTabIndex = computed(() => Math.max(0, allStatusTabs.value.findIndex((o) => o.id === statusTab.value)));
const hasFilter = computed(() => !!(station.value || building.value || mode.value));
const stationIndex = computed(() => allStations.value.findIndex((o) => o.id === station.value));
const buildingIndex = computed(() => allBuildings.value.findIndex((o) => o.id === building.value));
const modeIndex = computed(() => allModes.findIndex((o) => o.id === mode.value));
const selected = (opts: { id: string; name: string }[], id: string) => opts.find((o) => o.id === id)?.name;

const PAGE_SIZE = 20, MAX_PAGE_SIZE = 100, TOP_THRESHOLD = 40;
let visible = true, hadOwner = !!session.user, scrollTop = 0;
let viewRevision = 0, listRevision = 0, refreshRevision = 0, focusId = "";
let pollTimer: ReturnType<typeof setInterval> | undefined;

onLoad((q) => { focusId = String(q?.focus || ""); });

const unique = (orders: ParcelOrder[]) => [...new Map(orders.map((o) => [o.id, o])).values()];
const headChanged = (first: ParcelOrder[], count: number) =>
  count !== total.value ||
  first.length !== Math.min(PAGE_SIZE, rows.value.length) ||
  first.some((o, i) => o.id !== rows.value[i]?.id || o.reward !== rows.value[i]?.reward);

const gone = (e: unknown) => {
  const err = e as { status?: number; message?: string };
  return err?.status === 404 || /不在可见范围/.test(err?.message || "");
};
const unavailable = (id: string) => {
  if (pending.value?.id === id) pending.value = undefined;
  rows.value = rows.value.filter((o) => o.id !== id);
  notice.value = "刚才选中的订单已被接走或已失效，大厅已更新。";
};

async function list(kind: "refresh" | "poll" | "append" = "refresh") {
  if (!visible || (kind !== "refresh" && more.value)) return;
  const ticket = ++listRevision;
  const current = () => visible && ticket === listRevision;
  const filters = { stationId: station.value, buildingId: building.value, mode: mode.value, tab: statusTab.value };
  const read = (n: number, pageSize: number) => parcelApi.hall(n, filters, { pageSize, silent: kind === "poll" });
  more.value = true;
  try {
    if (kind === "append") {
      const nextPage = page.value + 1;
      const res = await read(nextPage, PAGE_SIZE);
      if (!current()) return;
      rows.value = unique([...rows.value, ...res.list]);
      total.value = res.total;
      page.value = nextPage;
      return;
    }
    const wanted = page.value * PAGE_SIZE;
    const batch = Math.min(wanted, MAX_PAGE_SIZE);
    let result;
    if (kind === "poll") {
      const first = await read(1, PAGE_SIZE);
      if (!current()) return;
      const changed = headChanged(first.list, first.total) || updatesAvailable.value;
      if (scrollTop > TOP_THRESHOLD) { updatesAvailable.value = changed; return; }
      if (page.value > 1 && !changed) return;
      result = page.value === 1 ? first : await read(1, batch);
    } else {
      result = await read(1, batch);
    }
    if (!current()) return;
    const items = [...result.list];
    for (let offset = batch; offset < Math.min(wanted, result.total); offset += MAX_PAGE_SIZE) {
      const chunk = await read(1 + offset / MAX_PAGE_SIZE, MAX_PAGE_SIZE);
      if (!current()) return;
      items.push(...chunk.list);
    }
    if (kind === "poll" && scrollTop > TOP_THRESHOLD) { updatesAvailable.value = true; return; }
    rows.value = unique(items.slice(0, wanted));
    total.value = result.total;
    if (typeof result.waitingCount === "number") waitingCount.value = result.waitingCount;
    else if (statusTab.value === "waiting") waitingCount.value = result.total;
    else waitingCount.value = rows.value.filter((o) => !o.taken).length;
    if (typeof result.acceptedCount === "number") acceptedCount.value = result.acceptedCount;
    else if (statusTab.value === "accepted") acceptedCount.value = result.total;
    else acceptedCount.value = rows.value.filter((o) => !!o.taken).length;
    if (typeof result.runnerActiveCount === "number") runnerActiveCount.value = result.runnerActiveCount;
    if (typeof result.runnerMaxLimit === "number") runnerMaxLimit.value = result.runnerMaxLimit;
    if ("latestActiveOrder" in result) latestActiveOrder.value = result.latestActiveOrder ?? null;
    if ("userBuildingId" in result) userBuildingId.value = result.userBuildingId ?? null;
    page.value = Math.max(1, Math.min(page.value, Math.ceil(result.total / PAGE_SIZE)));
    updatesAvailable.value = false;
    failed.value = false;
    hasList.value = true;
  } catch {
    if (current() && kind === "refresh" && !hasList.value) failed.value = true;
  } finally {
    if (current()) more.value = false;
  }
}

async function checkSelection(current: () => boolean) {
  const id = pending.value?.id || focusId;
  if (!id) return "none";
  try {
    const order = await parcelApi.order(id, true);
    if (!current()) return "stale";
    focusId = "";
    if (!order.actions.includes("accept")) { unavailable(id); return "unavailable"; }
    pending.value = order;
    return "available";
  } catch (e) {
    if (!current()) return "stale";
    if (gone(e)) { focusId = ""; unavailable(id); return "unavailable"; }
    return "error";
  }
}

async function refresh(keepPosition = false) {
  if (!visible) return;
  const ticket = ++refreshRevision;
  const revision = viewRevision;
  const current = () => visible && ticket === refreshRevision && revision === viewRevision;
  if (!hasList.value) { loading.value = true; failed.value = false; }
  try {
    const res = await parcelApi.entry(hasList.value);
    if (!current()) return;
    entry.value = res;
    if (station.value && !res.service.stations.some((s) => s.id === station.value)) station.value = "";
    if (building.value && !res.service.buildings.some((b) => b.id === building.value)) building.value = "";
    await list(keepPosition && hasList.value && scrollTop > TOP_THRESHOLD ? "poll" : "refresh");
    if (current()) await checkSelection(current);
  } catch {
    if (current()) { more.value = false; if (!hasList.value) failed.value = true; }
  } finally {
    if (current()) loading.value = false;
  }
}

function hide() {
  visible = false; ++viewRevision; ++refreshRevision; ++listRevision;
  clearInterval(pollTimer); pollTimer = undefined;
  busy.value = more.value = false; lastAccepted.value = undefined;
}
onHide(hide);
onUnload(hide);
onShow(async () => {
  visible = true;
  const revision = viewRevision;
  clearInterval(pollTimer);
  pollTimer = setInterval(() => { if (visible && hasList.value && !busy.value) void list("poll"); }, 30_000);
  try {
    await session.ensureLogin();
    if (visible && revision === viewRevision) await refresh(true);
  } catch {
    if (visible && revision === viewRevision) { loading.value = false; failed.value = true; }
  }
});
onPageScroll((e) => { scrollTop = e.scrollTop; });
onPullDownRefresh(async () => { try { await refresh(); } finally { uni.stopPullDownRefresh(); } });

const openAddress = () => uni.navigateTo({ url: "/pages/address/index" });
const seeUpdates = () => { uni.pageScrollTo({ scrollTop: 0, duration: 0 }); scrollTop = 0; void list(); };
const takenStatusText = (status: ParcelOrder["status"]) =>
  status === "completed" ? "服务完成" : status === "delivered" ? "已送达" : status === "delivering" ? "配送中" : "已被抢";
async function changeTab(nextTab: "all" | "waiting" | "accepted") {
  if (statusTab.value === nextTab) return;
  statusTab.value = nextTab;
  page.value = 1; total.value = 0; rows.value = []; hasList.value = updatesAvailable.value = failed.value = false;
  await list();
}

onShareAppMessage(() => {
  const campusId = session.user?.campusId;
  return {
    title: waitingCount.value > 0 ? `校园跑腿抢单大厅 · ${waitingCount.value} 单待抢，顺手赚零花` : "校园跑腿抢单大厅 · 顺手带一件，轻松赚零花",
    imageUrl: pickParcelShareImage(),
    path: campusId ? `/pages/parcel/hall?campus=${encodeURIComponent(campusId)}` : "/pages/parcel/hall",
  };
});
onShareTimeline(() => {
  const campusId = session.user?.campusId;
  return {
    title: waitingCount.value > 0 ? `校园跑腿抢单大厅 · ${waitingCount.value} 单待抢` : "校园跑腿抢单大厅 · 顺手带一件，轻松赚零花",
    imageUrl: pickParcelShareImage(),
    query: campusId ? `campus=${encodeURIComponent(campusId)}` : "",
  };
});

watch(
  () => session.user && JSON.stringify([session.user.id, session.user.campusId, session.user.role]),
  (owner, before) => {
    if (!before && !hadOwner && !entry.value && !hasList.value) { hadOwner = !!owner; return; }
    if (owner) hadOwner = true;
    ++viewRevision; ++refreshRevision; ++listRevision;
    busy.value = more.value = failed.value = updatesAvailable.value = hasList.value = false;
    entry.value = pending.value = lastAccepted.value = undefined;
    userBuildingId.value = undefined;
    station.value = building.value = mode.value = focusId = notice.value = "";
    statusTab.value = "all"; waitingCount.value = acceptedCount.value = 0;
    runnerActiveCount.value = 0; runnerMaxLimit.value = 5; latestActiveOrder.value = null;
    rows.value = []; page.value = 1; total.value = scrollTop = 0; loading.value = true;
    if (visible) { uni.pageScrollTo({ scrollTop: 0, duration: 0 }); if (owner) void refresh(); }
  },
  { flush: "sync" },
);

async function changeFilter(kind: string, id: string) {
  const filter = kind === "station" ? station : kind === "building" ? building : mode;
  if (filter.value === id) return;
  filter.value = id; page.value = 1; total.value = 0; rows.value = []; hasList.value = updatesAvailable.value = failed.value = false;
  await list();
}

async function resetFilters() {
  if (!hasFilter.value) return list();
  station.value = building.value = mode.value = "";
  page.value = 1; total.value = 0; rows.value = []; hasList.value = updatesAvailable.value = failed.value = false;
  await list();
}

async function withAction(fn: (current: () => boolean) => Promise<void>) {
  if (busy.value || !visible) return;
  const revision = viewRevision;
  const current = () => visible && revision === viewRevision;
  busy.value = true;
  try { await fn(current); } catch {} finally { if (current()) busy.value = false; }
}

async function reloadQualifications(current: () => boolean) {
  if (!current()) return;
  const res = await parcelApi.entry();
  if (!current()) return;
  entry.value = res;
  if (qualified.value && (await checkSelection(current)) === "unavailable" && current()) await list();
}

async function agree() {
  if (!pending.value) return;
  await withAction(async (current) => {
    const ok = await ask("跑腿接单规则", "取件后由你妥善保管，按要求拍照取件并当面交付，不提前索取收货码；遇异常联系校区运营。", "同意规则");
    if (!current() || !ok) return;
    await parcelApi.agree();
    await reloadQualifications(current);
  });
}

async function phone(e: { detail: { code?: string } }) {
  if (!pending.value || busy.value) return;
  if (!e.detail.code) return toast("接单需要微信验证手机号");
  await withAction(async (current) => {
    await session.bindPhoneByCode(e.detail.code!);
    await reloadQualifications(current);
  });
}

async function openAcceptSheet(order: ParcelOrder) {
  if (!entry.value || busy.value) return;
  if (order.taken) {
    toast("该订单已被其他同学接单啦");
    return;
  }
  if (order.canAccept === false) {
    const goSet = await ask(
      "仅同楼栋同学可接",
      `本单需送至【${order.buildingName}】寝室，仅该楼同学可接单。如你住在该楼，可前往修改默认寝室地址。`,
      "去修改地址",
    );
    if (goSet) openAddress();
    return;
  }
  notice.value = "";
  pending.value = order;
}

async function accept(order: ParcelOrder) {
  if (!entry.value || busy.value) return;
  if (order.canAccept === false) {
    const goSet = await ask(
      "仅同楼栋同学可接",
      `本单需送至【${order.buildingName}】寝室，仅该楼同学可接单。如你住在该楼，可前往修改默认寝室地址。`,
      "去修改地址",
    );
    if (goSet) openAddress();
    return;
  }
  notice.value = "";
  if (!qualified.value) { pending.value = order; return; }
  const revision = viewRevision;
  const room = order.mode === "room";
  busy.value = true;
  try {
    const result = await parcelApi.act(order.id, "accept", { canEnter: room });
    if (revision !== viewRevision) return;
    lastAccepted.value = result; pending.value = undefined;
    latestActiveOrder.value = {
      id: result.id,
      stationName: result.stationName,
      buildingName: result.buildingName,
      status: result.status,
      pickupBy: result.pickupBy,
    };
    runnerActiveCount.value = Math.max(runnerActiveCount.value + 1, 1);
    rows.value = rows.value.filter((o) => o.id !== order.id);
    toast("接单成功");
    await list();
    if (revision === viewRevision) {
      uni.redirectTo({
        url: `/pages/parcel/orders?role=runner&justAccepted=${encodeURIComponent(result.id)}`,
      });
    }
  } catch (error) {
    if (revision !== viewRevision) return;
    const failure = error as { kind?: string; message?: string };
    if (gone(error) || /已被接走|已失效|已过驿站取件时间/.test(failure.message || "")) unavailable(order.id);
    else if (failure.kind === "business" && pending.value?.id === order.id) await checkSelection(() => revision === viewRevision);
    if (revision === viewRevision) await list();
  } finally {
    if (revision === viewRevision) busy.value = false;
  }
}
</script>
<template>
  <view class="page parcel-page parcel-page--hero parcel-page--dock">
    <view class="p-hero hall-hero">
      <view class="p-hero__glow" />
      <view class="p-hero__top">
        <view>
          <text class="p-hero__title">抢单大厅</text>
          <text class="p-hero__sub">
            {{
              entry && (!entry.enabled || !entry.open)
                ? "已接订单可继续完成交付与核验"
                : waitingCount > 0
                  ? `当前 ${waitingCount} 单待抢 · 回寝室顺手带一件，同学互助赚零花`
                  : "回寝室顺手带一件，同学互助赚零花"
            }}
          </text>
        </view>
      </view>
    </view>

    <view class="parcel-body p-hero-overlap">
      <view class="hall-takebar">
        <ParcelTakeBar active="hall" :active-count="displayActiveCount" />
      </view>
      <view v-if="failed && !hasList" class="parcel-card parcel-empty" @tap="refresh()"><view class="parcel-empty__badge">!</view><text class="parcel-empty__title">大厅暂时无法加载</text><text class="parcel-sub">请检查网络后点击重试</text></view>
      <view v-else-if="loading" class="parcel-card parcel-empty"><text class="parcel-sub">正在加载订单…</text></view>
      <template v-else-if="entry">
        <!-- 精简为单排 4 项筛选（配合顶部三段切换，整体仅 2 排） -->
        <view class="hall-filter-bar">
          <picker class="hall-filter-item" :range="allStatusTabs" :value="statusTabIndex" range-key="name" @change="changeTab(allStatusTabs[Number($event.detail.value)]!.id)">
            <view class="hall-filter-pill" :class="{ active: statusTab !== 'all' }">
              <text class="hall-filter-text">{{ allStatusTabs[statusTabIndex]?.name || "全部订单" }}</text>
              <text class="hall-filter-caret">▾</text>
            </view>
          </picker>
          <picker class="hall-filter-item" :range="allStations" :value="stationIndex" range-key="name" @change="changeFilter('station', allStations[Number($event.detail.value)]!.id)">
            <view class="hall-filter-pill" :class="{ active: !!station }"><text class="hall-filter-text">{{ selected(allStations, station) }}</text><text class="hall-filter-caret">▾</text></view>
          </picker>
          <picker class="hall-filter-item" :range="allBuildings" :value="buildingIndex" range-key="name" @change="changeFilter('building', allBuildings[Number($event.detail.value)]!.id)">
            <view class="hall-filter-pill" :class="{ active: !!building }"><text class="hall-filter-text">{{ selected(allBuildings, building) }}</text><text class="hall-filter-caret">▾</text></view>
          </picker>
          <picker class="hall-filter-item" :range="allModes" :value="modeIndex" range-key="name" @change="changeFilter('mode', allModes[Number($event.detail.value)]!.id)">
            <view class="hall-filter-pill" :class="{ active: !!mode }"><text class="hall-filter-text">{{ selected(allModes, mode) }}</text><text class="hall-filter-caret">▾</text></view>
          </picker>
        </view>

        <view v-if="userBuildingId === null" class="hall-room-tip" @tap="openAddress">
          <text class="hall-room-tip__text">送到寝室订单仅同楼栋同学可接，完善寝室地址后即可抢本楼寝室单</text>
          <text class="hall-room-tip__link">去设置 ›</text>
        </view>

        <!-- 配送端顶部：正在配送 X 单 / 最大接单数 + 最近一单直达 -->
        <view v-if="displayActiveCount > 0" class="hall-active-banner">
          <view class="hall-active-banner__top" @tap="openRunnerOrders">
            <view class="hall-active-banner__left">
              <view class="hall-active-banner__dot" />
              <text class="hall-active-banner__count">您当前正在配送 {{ displayActiveCount }} 单 / {{ runnerMaxLimit }} 单</text>
            </view>
            <text class="hall-active-banner__all">查看全部 ›</text>
          </view>
          <view v-if="activeBannerOrder" class="hall-active-banner__last" @tap="detail(activeBannerOrder.id)">
            <view class="hall-active-banner__info">
              <text class="hall-active-banner__tag">{{ statuses[activeBannerOrder.status] || "进行中" }}</text>
              <text class="hall-active-banner__route">{{ activeBannerOrder.stationName }} → {{ activeBannerOrder.buildingName }}</text>
              <text v-if="activeBannerOrder.pickupBy && activeBannerOrder.status === 'accepted'" class="hall-active-banner__sub">取件截止 {{ timeText(activeBannerOrder.pickupBy) }}</text>
            </view>
            <view class="hall-active-banner__go"><text>{{ activeBannerOrder.status === "accepted" ? "去取件 ›" : "去处理 ›" }}</text></view>
          </view>
        </view>

        <view v-if="notice" class="hall-notice"><text>{{ notice }}</text></view>

        <view v-for="o in rows" :key="o.id" class="p-ticket" :class="{ 'p-ticket--locked': o.canAccept === false && !o.taken, 'p-ticket--taken': !!o.taken }">
          <view class="p-ticket__main">
            <view class="p-route">
              <view class="p-stop"><view class="p-stop__dot p-stop__dot--pick" /><text class="p-stop__name p-stop__name--origin">{{ o.stationName }}</text></view>
              <view class="p-stop"><view class="p-stop__dot p-stop__dot--drop" /><text class="p-stop__name">{{ o.buildingName }}</text></view>
            </view>
            <view class="p-tags">
              <text v-if="o.urgent || o.tip > 0" class="p-tag p-tag--urgent">加急</text>
              <text class="p-tag p-tag--accent">
                {{
                  (o.packageCount ?? 1) > 1
                    ? `共 ${o.packageCount} 件`
                    : sizeLabels[o.size]
                }}
              </text>
              <text class="p-tag" :class="{ 'p-tag--room': o.mode === 'room' }">{{ modeLabels[o.mode] }}</text>
              <text v-if="o.taken" class="p-tag p-tag--taken">{{ takenStatusText(o.status) }}</text>
              <text v-else-if="o.canAccept === false" class="p-tag">仅本栋可接</text>
            </view>
            <text class="p-meta">
              {{ o.taken ? (o.acceptedAt ? `接单于 ${timeText(o.acceptedAt)}` : "已有同学接单") : `取件截止 ${timeText(o.pickupBy)}` }}
            </text>
          </view>
          <view class="p-ticket__cut" />
          <view class="p-ticket__stub">
            <text class="p-ticket__amt-lbl">本单接单收益</text>
            <text class="p-ticket__amt" :class="{ 'p-ticket__amt--taken': !!o.taken }">¥{{ money(o.reward) }}</text>
            <text v-if="(o.tip || 0) > 0 && !o.taken" class="p-ticket__urgent-tip">含加急 ¥{{ money(o.tip) }}</text>
            <button
              class="p-ticket__cta"
              :class="{ 'is-selected': pending?.id === o.id, 'p-ticket__cta--locked': o.canAccept === false || !!o.taken }"
              :disabled="busy || !!o.taken"
              @tap="openAcceptSheet(o)"
            >
              {{ o.taken ? "已被抢" : o.canAccept === false ? "仅本栋可接" : pending?.id === o.id ? "已选" : "立即抢单" }}
            </button>
          </view>
        </view>

        <view v-if="!rows.length && hasFilter" class="parcel-card parcel-empty">
          <view class="parcel-empty__badge">单</view>
          <text class="parcel-empty__title">没有符合条件的订单</text>
          <text class="parcel-sub">换个取件地点或配送方式试试</text>
          <view class="hall-empty-ops"><button class="parcel-secondary" :disabled="more" @tap="resetFilters">清空筛选</button></view>
        </view>
        <view v-else-if="!rows.length" class="parcel-card parcel-empty">
          <view class="parcel-empty__badge">单</view>
          <text class="parcel-empty__title">{{ statusTab === "accepted" ? "暂无近期已接订单" : "暂时没有新订单" }}</text>
          <text class="parcel-sub">新订单发布后会实时展示在这里，可随时刷新查看</text>
          <view class="hall-empty-ops">
            <button class="parcel-secondary" :disabled="more" @tap="list()">刷新</button>
          </view>
        </view>

        <button v-if="page * PAGE_SIZE < total" class="parcel-secondary hall-more" :disabled="more" @tap="list('append')">{{ more ? "加载中…" : "加载更多订单" }}</button>
      </template>
    </view>

    <button v-if="updatesAvailable" class="hall-updates" @tap="seeUpdates">↑ 有新订单更新，回顶部查看</button>
    <ParcelDock v-if="entry" active="take" :badge="displayActiveCount" :can-publish="entry.enabled && entry.open" />

    <view v-if="pending && entry" class="p-mask" @tap="!busy && (pending = undefined)" />
    <view v-if="pending && entry" id="parcel-pending" class="pending-sheet">
      <view class="pending-sheet__handle" />
      <view class="pending-sheet__head">
        <view>
          <text class="pending-sheet__title">{{ qualified ? "确认接单" : "首次接单认证" }}</text>
          <text class="pending-sheet__subtitle">{{ qualified ? "核对路线与取件截止时间后立即抢单" : "首次抢单需完成认证后接单" }}</text>
        </view>
        <view class="pending-sheet__right">
          <view class="pending-sheet__reward-pill">
            <text class="pending-sheet__reward-lbl">本单接单收益</text>
            <text class="p-money pending-sheet__reward">¥{{ money(pending.reward) }}</text>
          </view>
          <text class="pending-sheet__close" @tap="!busy && (pending = undefined)">✕</text>
        </view>
      </view>
      <view class="pending-sheet__order">
        <view class="p-route">
          <view class="p-stop"><view class="p-stop__dot p-stop__dot--pick" /><text class="p-stop__name p-stop__name--origin">{{ pending.stationName }}</text></view>
          <view class="p-stop"><view class="p-stop__dot p-stop__dot--drop" /><text class="p-stop__name">{{ pending.buildingName }}</text></view>
        </view>
        <view class="p-tags" style="margin-top: 14rpx">
          <text v-if="pending.urgent || pending.tip > 0" class="p-tag p-tag--urgent">加急 +¥{{ money(pending.tip) }}</text>
          <text class="p-tag p-tag--accent">{{ (pending.packageCount ?? 1) > 1 ? `共 ${pending.packageCount} 件` : sizeLabels[pending.size] }}</text>
          <text class="p-tag" :class="{ 'p-tag--room': pending.mode === 'room' }">{{ modeLabels[pending.mode] }}</text>
          <text v-if="pending.pickupBy" class="p-tag">截止 {{ timeText(pending.pickupBy) }}</text>
        </view>
        <text v-if="pending.mode === 'room' && pending.requirement" class="parcel-note">{{ pending.requirement }}</text>
      </view>
      <view v-if="qualified" class="pending-sheet__notice">
        <text class="pending-sheet__notice-dot">●</text>
        <text class="pending-sheet__notice-text">
          {{
            pending.mode === "room"
              ? `本单需送至【${pending.buildingName}】寝室，请确认你能进入该楼，按要求拍照取件并当面交付。`
              : `请在取件截止前到【${pending.stationName}】拍照取件，送达楼下交接点后当面核验收货码。`
          }}
        </text>
      </view>
      <text v-else class="pending-sheet__tip">首次抢单需完成以下两项，完成后即可立即接单：</text>
      <view class="pending-sheet__actions">
        <template v-if="!qualified">
          <!-- #ifdef MP-WEIXIN -->
          <button v-if="!entry.verified" class="primary-btn pending-sheet__btn" open-type="getPhoneNumber" :disabled="busy" @getphonenumber="phone">1. 微信手机号验证</button>
          <!-- #endif -->
          <!-- #ifndef MP-WEIXIN -->
          <text v-if="!entry.verified" class="parcel-note">请在微信小程序中完成手机号验证</text>
          <!-- #endif -->
          <view v-else class="pending-step-done"><text>✓ 已完成微信手机号验证</text></view>
          <button v-if="!entry.agreed" :class="[entry.verified ? 'primary-btn' : 'parcel-secondary', 'pending-sheet__btn']" :disabled="busy" @tap="agree">2. 查看并同意接单规则</button>
          <view v-else class="pending-step-done"><text>✓ 已同意跑腿接单规则</text></view>
        </template>
        <button v-if="qualified" class="primary-btn pending-sheet__btn" :disabled="busy" @tap="accept(pending)">
          {{ busy ? "正在抢单…" : `确认抢单 · 赚 ¥${money(pending.reward)}` }}
        </button>
        <button class="pending-sheet__cancel" :disabled="busy" @tap="pending = undefined">先看看</button>
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.hall-hero { padding-top: 24rpx; padding-bottom: 48rpx; }
.hall-status-tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8rpx; padding: 8rpx; margin-bottom: 16rpx; border-radius: 22rpx; background: #fff; border: 1px solid $p-border; box-shadow: 0 8rpx 22rpx rgba(16, 42, 27, 0.05); }
.hall-status-tab { min-height: 68rpx; border-radius: 16rpx; display: flex; align-items: center; justify-content: center; gap: 6rpx; font-size: 25rpx; font-weight: 700; color: $p-sub; }
.hall-status-tab.active { background: #e8f7ee; color: $p-brand; }
.hall-status-tab__num { padding: 2rpx 10rpx; border-radius: 999rpx; background: $p-brand; color: #fff; font-size: 20rpx; font-weight: 800; line-height: 1.25; }
.hall-status-tab__num--muted { background: #e6eee9; color: $p-sub; }
.p-ticket--taken { opacity: 0.72; background: #fafcfb; }
.p-ticket__amt--taken { color: #8c9c92; }
.p-ticket__urgent-tip { font-size: 19rpx; font-weight: 700; color: #d9461e; margin-top: 2rpx; }
.p-tag--urgent { background: #fff0eb; color: #d9461e; border: 1px solid #f9c8b8; font-weight: 800; }
.p-tag--taken { background: #eef2f0; color: #6c7c73; }
.hall-filter-bar { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8rpx; padding: 10rpx; border-radius: 22rpx; background: #fff; border: 1px solid $p-border; box-shadow: 0 10rpx 26rpx rgba(16, 42, 27, 0.06); margin-bottom: 18rpx; }
.hall-filter-item { min-width: 0; }
.hall-filter-pill { display: flex; align-items: center; justify-content: center; gap: 4rpx; height: 64rpx; padding: 0 10rpx; border-radius: 14rpx; background: #f3f7f4; border: 1px solid transparent; font-size: 22rpx; font-weight: 700; color: $p-ink; box-sizing: border-box; }
.hall-filter-pill.active { background: #eaf7ef; border-color: #b7e3c6; color: $p-brand; }
.hall-filter-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hall-filter-caret { flex: none; font-size: 20rpx; opacity: 0.65; }
.hall-room-tip { display: flex; align-items: center; justify-content: space-between; gap: 14rpx; margin-bottom: 18rpx; padding: 16rpx 22rpx; border-radius: 20rpx; background: #f2f9f4; border: 1px solid $p-border; }
.hall-room-tip__text { flex: 1; font-size: 23rpx; color: $p-sub; line-height: 1.4; }
.hall-room-tip__link { flex: none; font-size: 23rpx; font-weight: 700; color: $p-brand; white-space: nowrap; }
.hall-active-banner { margin-bottom: 20rpx; border-radius: 24rpx; overflow: hidden; background: linear-gradient(135deg, #0d6e35 0%, #159449 100%); box-shadow: 0 12rpx 28rpx rgba(13, 110, 53, 0.22); }
.hall-active-banner__top { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; padding: 18rpx 24rpx; color: #fff; }
.hall-active-banner__left { display: flex; align-items: center; gap: 10rpx; }
.hall-active-banner__dot { width: 14rpx; height: 14rpx; border-radius: 50%; background: #86efac; box-shadow: 0 0 0 6rpx rgba(134, 239, 172, 0.25); }
.hall-active-banner__count { font-size: 26rpx; font-weight: 800; color: #fff; }
.hall-active-banner__all { font-size: 24rpx; font-weight: 700; color: #dcfce7; white-space: nowrap; }
.hall-active-banner__last { margin: 0 14rpx 14rpx; padding: 18rpx 20rpx; border-radius: 18rpx; background: rgba(255, 255, 255, 0.96); display: flex; align-items: center; justify-content: space-between; gap: 14rpx; }
.hall-active-banner__info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6rpx; }
.hall-active-banner__tag { align-self: flex-start; font-size: 20rpx; font-weight: 800; color: #ea580c; background: #fff0e6; padding: 3rpx 12rpx; border-radius: 999rpx; }
.hall-active-banner__route { font-size: 27rpx; font-weight: 800; color: $p-deep; }
.hall-active-banner__sub { font-size: 21rpx; color: $p-sub; }
.hall-active-banner__go { flex: none; padding: 12rpx 22rpx; border-radius: 999rpx; background: #ea580c; color: #fff; font-size: 24rpx; font-weight: 800; }
.hall-takebar { margin-bottom: 18rpx; }
.hall-updates::after, .pending-sheet__cancel::after { border: none; }
.hall-notice { padding: 18rpx 24rpx; margin-bottom: 18rpx; border-radius: 18rpx; background: #fff6e8; border: 1px solid #f7dec0; color: #9a4f0a; font-size: 25rpx; font-weight: 600; }
.hall-empty-ops { display: flex; gap: 16rpx; margin-top: 12rpx; }
.hall-more { width: 100%; margin-top: 6rpx; }
.hall-updates { position: fixed; z-index: 25; bottom: calc(176rpx + env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); white-space: nowrap; padding: 14rpx 28rpx; border-radius: 999rpx; background: $p-brand; color: #fff; font-size: 24rpx; font-weight: 700; box-shadow: 0 10rpx 26rpx rgba(22, 158, 75, 0.28); border: none; line-height: 1.4; }
.pending-sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 60; background: #fff; border-radius: 34rpx 34rpx 0 0; padding: 18rpx 30rpx calc(34rpx + env(safe-area-inset-bottom)); box-shadow: 0 -16rpx 48rpx rgba(15, 23, 42, 0.16); }
.pending-sheet__handle { width: 72rpx; height: 8rpx; border-radius: 999rpx; background: #d7e2db; margin: 0 auto 22rpx; }
.pending-sheet__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16rpx; }
.pending-sheet__title { display: block; font-size: 34rpx; font-weight: 800; color: $p-deep; }
.pending-sheet__subtitle { display: block; margin-top: 4rpx; font-size: 22rpx; color: $p-sub; }
.pending-sheet__right { display: flex; align-items: center; gap: 14rpx; flex-shrink: 0; }
.pending-sheet__reward-pill { display: flex; flex-direction: column; align-items: flex-end; padding: 6rpx 16rpx; border-radius: 16rpx; background: #fff5ec; border: 1px solid #f7d9bd; }
.pending-sheet__reward-lbl { font-size: 19rpx; font-weight: 700; color: #b45309; line-height: 1.2; }
.pending-sheet__reward { font-size: 32rpx; line-height: 1.2; }
.pending-sheet__close { width: 52rpx; height: 52rpx; border-radius: 999rpx; background: #f2f6f3; color: $p-sub; font-size: 26rpx; display: flex; align-items: center; justify-content: center; }
.pending-sheet__order { margin-top: 22rpx; padding: 22rpx 24rpx; border-radius: 22rpx; background: #f6faf7; border: 1px solid $p-border; }
.pending-sheet__notice { margin-top: 16rpx; padding: 16rpx 20rpx; border-radius: 18rpx; background: #f3faf5; border: 1px solid #d5ecdc; display: flex; align-items: flex-start; gap: 10rpx; }
.pending-sheet__notice-dot { font-size: 18rpx; color: $p-brand; margin-top: 6rpx; flex: none; }
.pending-sheet__notice-text { flex: 1; font-size: 23rpx; color: $p-deep-mid; line-height: 1.5; font-weight: 600; }
.pending-sheet__tip { display: block; margin-top: 20rpx; font-size: 24rpx; color: $p-sub; line-height: 1.5; }
.pending-sheet__actions { margin-top: 22rpx; display: flex; flex-direction: column; gap: 14rpx; }
.pending-sheet__btn { width: 100%; margin: 0; min-height: 92rpx; font-size: 30rpx; font-weight: 800; box-shadow: 0 10rpx 24rpx rgba(22, 158, 75, 0.22); }
.pending-step-done { padding: 18rpx 22rpx; border-radius: 18rpx; background: #edf8f1; color: $p-brand; font-size: 25rpx; font-weight: 700; text-align: center; }
.pending-sheet__cancel { width: 100%; margin: 4rpx 0 0; height: 76rpx; line-height: 76rpx; border-radius: 999rpx; background: #f2f5f3; color: $p-sub; font-size: 26rpx; font-weight: 600; border: none; }
</style>
