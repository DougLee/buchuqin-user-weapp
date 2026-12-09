<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  onHide,
  onLoad,
  onPageScroll,
  onPullDownRefresh,
  onShareAppMessage,
  onShareTimeline,
  onShow,
  onUnload,
} from "@dcloudio/uni-app";
import { parcelApi, type Entry, type ParcelOrder } from "../../api/parcel";
import { useSessionStore } from "../../stores/session";
import {
  ask,
  detail,
  modeLabels,
  money,
  sizeLabels,
  timeText,
  toast,
  visit,
} from "./ui";
import ParcelDock from "./ParcelDock.vue";

const session = useSessionStore();
const entry = ref<Entry>();
const rows = ref<ParcelOrder[]>([]);
const lastAccepted = ref<ParcelOrder>();
const pending = ref<ParcelOrder>();
const station = ref("");
const building = ref("");
const mode = ref("");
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
const userBuildingName = ref("");
const qualified = computed(() => entry.value?.verified && entry.value.agreed);
const allStations = computed(() => [
  { id: "", name: "取件地点" },
  ...(entry.value?.service.stations || []),
]);
const allBuildings = computed(() => [
  { id: "", name: "所有楼栋" },
  ...(entry.value?.service.buildings || []),
]);
const allModes = [
  { id: "", name: "配送方式" },
  { id: "downstairs", name: "送到楼下" },
  { id: "room", name: "送到寝室" },
];
const hasFilter = computed(
  () => !!(station.value || building.value || mode.value),
);
async function resetFilters() {
  if (!hasFilter.value) {
    await list();
    return;
  }
  station.value = "";
  building.value = "";
  mode.value = "";
  page.value = 1;
  total.value = 0;
  rows.value = [];
  hasList.value = updatesAvailable.value = failed.value = false;
  await list();
}
const stationIndex = computed(() =>
  allStations.value.findIndex((o) => o.id === station.value),
);
const buildingIndex = computed(() =>
  allBuildings.value.findIndex((o) => o.id === building.value),
);
const modeIndex = computed(() =>
  allModes.findIndex((o) => o.id === mode.value),
);
const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const TOP_THRESHOLD = 40;
let visible = true;
let hadOwner = !!session.user;
let scrollTop = 0;
let viewRevision = 0;
let listRevision = 0;
let refreshRevision = 0;
let focusId = "";
let pollTimer: ReturnType<typeof setInterval> | undefined;
onLoad((q) => {
  focusId = String(q?.focus || "");
});

function unique(orders: ParcelOrder[]) {
  return [...new Map(orders.map((order) => [order.id, order])).values()];
}
function headChanged(first: ParcelOrder[], count: number) {
  if (
    count !== total.value ||
    first.length !== Math.min(PAGE_SIZE, rows.value.length)
  )
    return true;
  return first.some((o, i) => {
    const before = rows.value[i];
    return (
      o.id !== before?.id || o.tip !== before.tip || o.reward !== before.reward
    );
  });
}

async function list(kind: "refresh" | "poll" | "append" = "refresh") {
  if (!visible || (kind !== "refresh" && more.value)) return;
  const ticket = ++listRevision;
  const current = () => visible && ticket === listRevision;
  const filters = {
    stationId: station.value,
    buildingId: building.value,
    mode: mode.value,
  };
  const read = (n: number, pageSize: number) =>
    parcelApi.hall(n, filters, { pageSize, silent: kind === "poll" });
  more.value = true;
  try {
    if (kind === "append") {
      const nextPage = page.value + 1;
      const result = await read(nextPage, PAGE_SIZE);
      if (!current()) return;
      rows.value = unique([...rows.value, ...result.list]);
      total.value = result.total;
      page.value = nextPage;
      return;
    }
    const wanted = page.value * PAGE_SIZE;
    const batch = Math.min(wanted, MAX_PAGE_SIZE);
    let result;
    if (kind === "poll") {
      // 阅读中只查第一页，保留屏幕上的卡片顺序。
      const first = await read(1, PAGE_SIZE);
      if (!current()) return;
      const changed =
        headChanged(first.list, first.total) || updatesAvailable.value;
      if (scrollTop > TOP_THRESHOLD) {
        updatesAvailable.value = changed;
        return;
      }
      if (page.value > 1 && !changed) return;
      result = page.value === 1 ? first : await read(1, batch);
    } else {
      result = await read(1, batch);
    }
    if (!current()) return;
    const items = [...result.list];
    for (
      let offset = batch;
      offset < Math.min(wanted, result.total);
      offset += MAX_PAGE_SIZE
    ) {
      const chunk = await read(1 + offset / MAX_PAGE_SIZE, MAX_PAGE_SIZE);
      if (!current()) return;
      items.push(...chunk.list);
    }
    if (kind === "poll" && scrollTop > TOP_THRESHOLD) {
      updatesAvailable.value = true;
      return;
    }
    rows.value = unique(items.slice(0, wanted));
    total.value = result.total;
    if ("userBuildingId" in result) {
      userBuildingId.value = result.userBuildingId ?? null;
      userBuildingName.value = result.userBuildingName || "";
    }
    page.value = Math.max(
      1,
      Math.min(page.value, Math.ceil(result.total / PAGE_SIZE)),
    );
    updatesAvailable.value = false;
    hasList.value = true;
    failed.value = false;
  } catch {
    if (current() && !hasList.value) failed.value = true;
  } finally {
    if (current()) more.value = false;
  }
}

const unavailableText =
  "这单已被接走、已到期或已不在可接范围，请选择其他订单。";
function unavailable(id: string) {
  if (pending.value?.id === id) pending.value = undefined;
  if (rows.value.some((o) => o.id === id)) {
    rows.value = rows.value.filter((o) => o.id !== id);
    total.value = Math.max(0, total.value - 1);
  }
  notice.value = unavailableText;
}
function gone(error: unknown) {
  const status = (error as { status?: number } | null)?.status;
  return status === 404 || status === 403;
}
async function checkSelection(current: () => boolean) {
  const shared = focusId;
  const id = shared || pending.value?.id;
  if (!id) return;
  const stillSelected = () =>
    current() && (shared ? focusId === shared : pending.value?.id === id);
  try {
    const order = await parcelApi.order(id, true);
    if (!stillSelected()) return;
    if (shared) focusId = "";
    if (!order.actions.includes("accept")) {
      unavailable(id);
      return "unavailable";
    }
    pending.value = order;
    notice.value = "";
  } catch (error) {
    if (!stillSelected()) return;
    if (gone(error)) {
      unavailable(id);
      if (shared) focusId = "";
      return "unavailable";
    }
    if (shared) notice.value = "暂时无法读取分享的订单，下拉可重试。";
    else if (qualified.value)
      notice.value = "订单状态暂未更新，可点「继续接这单」重试。";
  }
}
async function refresh(keepPosition = false) {
  if (!visible) return;
  const ticket = ++refreshRevision;
  const current = () => visible && ticket === refreshRevision;
  ++listRevision;
  more.value = true;
  loading.value = !hasList.value;
  try {
    const result = await parcelApi.entry();
    if (!current()) return;
    entry.value = result;
    more.value = false;
    await list(
      keepPosition && hasList.value && scrollTop > TOP_THRESHOLD
        ? "poll"
        : "refresh",
    );
    if (current()) await checkSelection(current);
  } catch {
    if (current()) {
      more.value = false;
      if (!hasList.value) failed.value = true;
    }
  } finally {
    if (current()) {
      loading.value = false;
    }
  }
}

function hide() {
  visible = false;
  ++viewRevision;
  ++refreshRevision;
  ++listRevision;
  if (pollTimer !== undefined) clearInterval(pollTimer);
  pollTimer = undefined;
  busy.value = more.value = false;
  lastAccepted.value = undefined;
}
onHide(hide);
onUnload(hide);
onShow(async () => {
  visible = true;
  const revision = viewRevision;
  if (pollTimer !== undefined) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (visible && hasList.value && !busy.value) void list("poll");
  }, 30_000);
  try {
    await session.ensureLogin();
    if (visible && revision === viewRevision) await refresh(true);
  } catch {
    if (visible && revision === viewRevision) {
      loading.value = false;
      failed.value = true;
    }
  }
});
onPageScroll((event) => {
  scrollTop = event.scrollTop;
});
onPullDownRefresh(async () => {
  try {
    await refresh();
  } finally {
    uni.stopPullDownRefresh();
  }
});
function openAddress() {
  uni.navigateTo({ url: "/pages/address/index" });
}
function openMyPublished() {
  visit("orders", "role=buyer");
}
onShareAppMessage(() => {
  const campusId = session.user?.campusId;
  return {
    title:
      total.value > 0
        ? `校园跑腿抢单大厅 · ${total.value} 单待抢，顺手赚零花`
        : "校园跑腿抢单大厅 · 顺手带一件，轻松赚零花",
    path: campusId
      ? `/pages/parcel/hall?campus=${encodeURIComponent(campusId)}`
      : "/pages/parcel/hall",
  };
});
onShareTimeline(() => {
  const campusId = session.user?.campusId;
  return {
    title:
      total.value > 0
        ? `校园跑腿抢单大厅 · ${total.value} 单待抢`
        : "校园跑腿抢单大厅 · 顺手带一件，轻松赚零花",
    query: campusId ? `campus=${encodeURIComponent(campusId)}` : "",
  };
});
function seeUpdates() {
  uni.pageScrollTo({ scrollTop: 0, duration: 0 });
  scrollTop = 0;
  void list();
}
watch(
  () =>
    session.user &&
    JSON.stringify([session.user.id, session.user.campusId, session.user.role]),
  (owner, before) => {
    if (!before && !hadOwner && !entry.value && !hasList.value) {
      hadOwner = !!owner;
      return; // 首次登录由正在等待的 onShow 加载。
    }
    if (owner) hadOwner = true;
    ++viewRevision;
    ++refreshRevision;
    ++listRevision;
    busy.value =
      more.value =
      failed.value =
      updatesAvailable.value =
      hasList.value =
        false;
    entry.value = pending.value = lastAccepted.value = undefined;
    userBuildingId.value = undefined;
    userBuildingName.value = "";
    station.value = building.value = mode.value = focusId = notice.value = "";
    rows.value = [];
    page.value = 1;
    total.value = scrollTop = 0;
    loading.value = true;
    if (visible) {
      uni.pageScrollTo({ scrollTop: 0, duration: 0 });
      if (owner) void refresh();
    }
  },
  { flush: "sync" },
);

async function changeFilter(kind: string, id: string) {
  const filter =
    kind === "station" ? station : kind === "building" ? building : mode;
  if (filter.value === id) return;
  filter.value = id;
  page.value = 1;
  total.value = 0;
  rows.value = [];
  hasList.value = updatesAvailable.value = failed.value = false;
  await list();
}

async function withAction(action: (current: () => boolean) => Promise<void>) {
  if (busy.value || !visible) return;
  const revision = viewRevision;
  const current = () => visible && revision === viewRevision;
  busy.value = true;
  try {
    await action(current);
  } catch {
    // request 层统一展示接口失败原因。
  } finally {
    if (current()) busy.value = false;
  }
}
async function bind(index: number) {
  const selected = entry.value?.service.buildings[index];
  if (!selected) return;
  await withAction(async (current) => {
    const confirmed = await ask(
      "绑定接单楼栋",
      "在本校区绑定「" + selected.name + "」，用于抢受限楼栋的寝室单。",
      "确认绑定",
    );
    if (!current() || !confirmed) return;
    await parcelApi.bind(selected.id);
    if (current()) await refresh();
  });
}
async function reloadQualifications(current: () => boolean) {
  if (!current()) return;
  const result = await parcelApi.entry();
  if (!current()) return;
  entry.value = result;
  if (
    qualified.value &&
    (await checkSelection(current)) === "unavailable" &&
    current()
  ) {
    await list();
  }
}
async function agree() {
  if (!pending.value) return;
  await withAction(async (current) => {
    const confirmed = await ask(
      "跑腿接单规则",
      "每次只接一个包裹。取出后由你保管，逐单拍照、当面交付，不提前索取收货码；遇异常联系校区运营。",
      "同意规则",
    );
    if (!current() || !confirmed) return;
    await parcelApi.agree();
    await reloadQualifications(current);
  });
}
async function phone(event: { detail: { code?: string } }) {
  if (!pending.value || busy.value) return;
  const code = event.detail.code;
  if (!code) return toast("接单需要微信验证手机号");
  await withAction(async (current) => {
    await session.bindPhoneByCode(code);
    await reloadQualifications(current);
  });
}
async function accept(order: ParcelOrder) {
  if (!entry.value || busy.value) return;
  notice.value = "";
  if (!qualified.value) {
    pending.value = order;
    return;
  }
  const revision = viewRevision;
  const room = order.mode === "room";
  busy.value = true;
  try {
    const confirmed = await ask(
      "确认接单",
      room
        ? "本单需送至【" +
          order.buildingName +
          "】寝室，请确认你能进入该楼并直接交付。"
        : "请在取件时限内到" + order.stationName + "取件，并当面交付。",
      "确认抢单",
    );
    if (revision !== viewRevision || !confirmed) return;
    // 服务端在同一事务内复核当前接单资格及订单状态。
    const result = await parcelApi.act(order.id, "accept", { canEnter: room });
    if (revision !== viewRevision) return;
    lastAccepted.value = result;
    pending.value = undefined;
    rows.value = rows.value.filter((o) => o.id !== order.id);
    toast("接单成功");
    await list();
  } catch (error) {
    if (revision !== viewRevision) return;
    const failure = error as { kind?: string; message?: string };
    if (
      gone(error) ||
      /已被接走|已失效|已过驿站取件时间/.test(failure.message || "")
    ) {
      unavailable(order.id);
    } else if (failure.kind === "business" && pending.value?.id === order.id) {
      // 在手单量等资质原因也可能拒单，查询原单后决定是否保留。
      await checkSelection(() => revision === viewRevision);
    }
    if (revision === viewRevision) await list();
  } finally {
    if (revision === viewRevision) busy.value = false;
  }
}
const selected = (opts: { id: string; name: string }[], id: string) =>
  opts.find((o) => o.id === id)?.name;
function openCreate() {
  if (!entry.value?.enabled || !entry.value?.open) {
    toast("当前暂未开放新单");
    return;
  }
  visit("create");
}
</script>
<template>
  <view class="page parcel-page parcel-page--hero parcel-page--dock">
    <view class="p-hero hall-hero">
      <view class="p-hero__glow" />
      <view class="p-hero__top">
        <view>
          <text class="p-hero__title">
            {{ total > 0 ? `${total} 单待抢` : "抢单大厅" }}
          </text>
          <text class="p-hero__sub">
            {{
              entry && (!entry.enabled || !entry.open)
                ? "已接订单可继续完成交付与核验"
                : "回寝室顺手带一件，同学互助赚零花"
            }}
          </text>
        </view>
        <view class="hall-hero-actions">
          <button class="hall-hero-share" open-type="share">分享</button>
          <view class="hall-hero-subbtn" @tap="openMyPublished">
            <text>我发布的</text>
          </view>
          <view
            class="hall-hero-cta"
            :class="{ 'hall-hero-cta--off': entry && (!entry.enabled || !entry.open) }"
            @tap="openCreate"
          >
            <text>+ 下单</text>
          </view>
        </view>
      </view>
    </view>

    <view class="parcel-body p-hero-overlap">
      <view v-if="failed && !hasList" class="parcel-card parcel-empty" @tap="refresh()">
        <view class="parcel-empty__badge">!</view>
        <text class="parcel-empty__title">大厅暂时无法加载</text>
        <text class="parcel-sub">请检查网络后点击重试</text>
      </view>
      <view v-else-if="loading" class="parcel-card parcel-empty">
        <text class="parcel-sub">正在加载可接订单…</text>
      </view>
      <template v-else-if="entry">
        <view class="hall-filter-bar">
          <picker
            class="hall-filter-item"
            :range="allStations"
            :value="stationIndex"
            range-key="name"
            @change="
              changeFilter(
                'station',
                allStations[Number($event.detail.value)]!.id,
              )
            "
          >
            <view class="hall-filter-pill" :class="{ active: !!station }">
              <text class="hall-filter-text">{{ selected(allStations, station) }}</text>
              <text class="hall-filter-caret">▾</text>
            </view>
          </picker>
          <picker
            class="hall-filter-item"
            :range="allBuildings"
            :value="buildingIndex"
            range-key="name"
            @change="
              changeFilter(
                'building',
                allBuildings[Number($event.detail.value)]!.id,
              )
            "
          >
            <view class="hall-filter-pill" :class="{ active: !!building }">
              <text class="hall-filter-text">{{ selected(allBuildings, building) }}</text>
              <text class="hall-filter-caret">▾</text>
            </view>
          </picker>
          <picker
            class="hall-filter-item"
            :range="allModes"
            :value="modeIndex"
            range-key="name"
            @change="
              changeFilter('mode', allModes[Number($event.detail.value)]!.id)
            "
          >
            <view class="hall-filter-pill" :class="{ active: !!mode }">
              <text class="hall-filter-text">{{ selected(allModes, mode) }}</text>
              <text class="hall-filter-caret">▾</text>
            </view>
          </picker>
        </view>

        <view v-if="userBuildingId === null" class="hall-room-tip" @tap="openAddress">
          <text class="hall-room-tip__text">送到寝室订单仅同楼栋可见，完善寝室地址可查看本楼寝室单</text>
          <text class="hall-room-tip__link">去设置 ›</text>
        </view>

        <view v-if="lastAccepted" class="hall-accepted">
          <view class="hall-accepted__info">
            <text class="hall-accepted__tag">已抢单成功</text>
            <text class="hall-accepted__title">{{ lastAccepted.stationName }} → {{ lastAccepted.buildingName }}</text>
            <text class="hall-accepted__sub">取件截止 {{ timeText(lastAccepted.pickupBy) }}</text>
          </view>
          <button class="hall-accepted__btn" @tap="detail(lastAccepted.id)">
            去取件 ›
          </button>
        </view>

        <view v-if="notice" class="hall-notice">
          <text>{{ notice }}</text>
        </view>

        <view v-for="o in rows" :key="o.id" class="p-ticket">
          <view class="p-ticket__main">
            <view class="p-route">
              <view class="p-stop">
                <view class="p-stop__dot p-stop__dot--pick" />
                <text class="p-stop__name p-stop__name--origin">{{ o.stationName }}</text>
              </view>
              <view class="p-stop">
                <view class="p-stop__dot p-stop__dot--drop" />
                <text class="p-stop__name">{{ o.buildingName }}</text>
              </view>
            </view>
            <view class="p-tags">
              <text class="p-tag p-tag--accent">{{ sizeLabels[o.size] }}</text>
              <text
                class="p-tag"
                :class="{ 'p-tag--room': o.mode === 'room' }"
              >
                {{
                  o.mode === "room"
                    ? "送寝室"
                    : "送楼下"
                }}
              </text>
              <text v-if="o.tip > 0" class="p-tag p-tag--tip">
                加价 +¥{{ money(o.tip) }}
              </text>
            </view>
            <text v-if="o.pickupBy" class="parcel-sub">
              取件截止 {{ timeText(o.pickupBy) }}
            </text>
            <text v-else-if="entry.service.pickupMinutes" class="parcel-sub">
              接单后 {{ entry.service.pickupMinutes }} 分钟内取件
            </text>
          </view>
          <view class="p-ticket__cut" />
          <view class="p-ticket__stub">
            <text class="p-ticket__stub-label">跑腿收益</text>
            <text class="p-ticket__amount">
              <text class="p-ticket__yen">¥</text>{{ money(o.reward + o.tip) }}
            </text>
            <button
              class="p-stub-btn"
              :disabled="busy || pending?.id === o.id"
              @tap="accept(o)"
            >
              {{ pending?.id === o.id ? "已选" : "抢单" }}
            </button>
          </view>
        </view>

        <view v-if="!rows.length && !hasList" class="parcel-card parcel-empty">
          <text class="parcel-sub">正在加载可接订单…</text>
        </view>
        <view v-else-if="!rows.length && hasFilter" class="parcel-card parcel-empty">
          <view class="parcel-empty__badge">筛</view>
          <text class="parcel-empty__title">没有符合条件的订单</text>
          <text class="parcel-sub">换个取件地点或配送方式试试</text>
          <view class="hall-empty-ops">
            <button
              class="parcel-secondary"
              :disabled="more"
              @tap="resetFilters"
            >
              清空筛选
            </button>
          </view>
        </view>
        <view v-else-if="!rows.length" class="parcel-card parcel-empty">
          <view class="parcel-empty__badge">单</view>
          <text class="parcel-empty__title">暂时没有可接的订单</text>
          <view class="hall-empty-ops">
            <button
              class="parcel-secondary"
              :disabled="more"
              @tap="list()"
            >
              刷新
            </button>
          </view>
        </view>

        <button
          v-if="page * PAGE_SIZE < total"
          class="parcel-secondary hall-more"
          :disabled="more"
          @tap="list('append')"
        >
          {{ more ? "加载中…" : "加载更多订单" }}
        </button>
      </template>
    </view>

    <button
      v-if="updatesAvailable"
      class="hall-updates"
      @tap="seeUpdates"
    >
      ↑ 有新订单更新，回顶部查看
    </button>

    <ParcelDock v-if="entry" active="hall" />

    <view
      v-if="pending && entry"
      class="pending-mask"
      @tap="!busy && (pending = undefined)"
    />
    <view v-if="pending && entry" id="parcel-pending" class="pending-sheet">
      <view class="pending-sheet__handle" />
      <view class="pending-sheet__head">
        <text class="pending-sheet__title">
          {{ qualified ? "待确认接单" : "首次接单认证" }}
        </text>
        <view class="pending-sheet__right">
          <text class="p-money pending-sheet__reward">
            报酬 ¥{{ money(pending.reward + pending.tip) }}
          </text>
          <text
            class="pending-sheet__close"
            @tap="!busy && (pending = undefined)"
          >
            ✕
          </text>
        </view>
      </view>

      <view class="pending-sheet__order">
        <view class="p-route">
          <view class="p-stop">
            <view class="p-stop__dot p-stop__dot--pick" />
            <text class="p-stop__name p-stop__name--origin">{{ pending.stationName }}</text>
          </view>
          <view class="p-stop">
            <view class="p-stop__dot p-stop__dot--drop" />
            <text class="p-stop__name">{{ pending.buildingName }}</text>
          </view>
        </view>
        <view class="p-tags" style="margin-top: 14rpx">
          <text class="p-tag p-tag--accent">{{ sizeLabels[pending.size] }}</text>
          <text
            class="p-tag"
            :class="{ 'p-tag--room': pending.mode === 'room' }"
          >
            {{ modeLabels[pending.mode] }}
          </text>
        </view>
        <text
          v-if="pending.mode === 'room' && pending.requirement"
          class="parcel-note"
        >
          {{ pending.requirement }}
        </text>
      </view>

      <text v-if="!qualified" class="pending-sheet__tip">
        首次抢单需完成以下两项，完成后即可立即接单：
      </text>

      <view class="pending-sheet__actions">
        <template v-if="!qualified">
          <!-- #ifdef MP-WEIXIN -->
          <button
            v-if="!entry.verified"
            class="primary-btn pending-sheet__btn"
            open-type="getPhoneNumber"
            :disabled="busy"
            @getphonenumber="phone"
          >
            1. 微信手机号验证
          </button>
          <!-- #endif -->
          <!-- #ifndef MP-WEIXIN -->
          <text v-if="!entry.verified" class="parcel-note">
            请在微信小程序中完成手机号验证
          </text>
          <!-- #endif -->
          <view v-else class="pending-step-done">
            <text>✓ 已完成微信手机号验证</text>
          </view>

          <button
            v-if="!entry.agreed"
            :class="[
              entry.verified ? 'primary-btn' : 'parcel-secondary',
              'pending-sheet__btn',
            ]"
            :disabled="busy"
            @tap="agree"
          >
            2. 查看并同意接单规则
          </button>
          <view v-else class="pending-step-done">
            <text>✓ 已同意跑腿接单规则</text>
          </view>
        </template>

        <button
          v-if="qualified"
          class="primary-btn pending-sheet__btn"
          :disabled="busy"
          @tap="accept(pending)"
        >
          确认抢单
        </button>

        <button
          class="pending-sheet__cancel"
          :disabled="busy"
          @tap="pending = undefined"
        >
          暂不接
        </button>
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";

.hall-hero {
  padding-top: 24rpx;
  padding-bottom: 48rpx;
}

.hall-hero-actions {
  display: flex;
  align-items: center;
  gap: 10rpx;
  flex-shrink: 0;
}

.hall-hero-share {
  flex: none;
  margin: 0;
  padding: 0 18rpx;
  height: 58rpx;
  line-height: 58rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.9);
  border: 1px solid $p-border-strong;
  color: $p-brand;
  font-size: 23rpx;
  font-weight: 700;
  white-space: nowrap;
}

.hall-hero-share::after {
  border: none;
}

.hall-hero-subbtn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 58rpx;
  padding: 0 18rpx;
  border-radius: 999rpx;
  background: rgba(255, 255, 255, 0.9);
  border: 1px solid $p-border-strong;
  color: $p-deep;
  font-size: 23rpx;
  font-weight: 700;
  white-space: nowrap;
}

.hall-hero-cta {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 58rpx;
  padding: 0 22rpx;
  border-radius: 999rpx;
  background: $p-brand;
  color: #ffffff;
  font-size: 24rpx;
  font-weight: 700;
  white-space: nowrap;
  box-shadow: 0 8rpx 20rpx rgba(22, 158, 75, 0.24);
}

.hall-hero-cta--off {
  background: #ffffff;
  color: $p-sub;
  border: 1px solid $p-border;
  box-shadow: none;
}

.hall-filter-bar {
  display: flex;
  gap: 12rpx;
  padding: 14rpx;
  border-radius: 24rpx;
  background: #ffffff;
  border: 1px solid $p-border;
  box-shadow: 0 10rpx 26rpx rgba(16, 42, 27, 0.06);
  margin-bottom: 22rpx;
}

.hall-filter-item {
  flex: 1;
  min-width: 0;
}

.hall-filter-pill {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6rpx;
  padding: 14rpx 16rpx;
  border-radius: 16rpx;
  background: #f3f7f4;
  border: 1px solid transparent;
  font-size: 24rpx;
  font-weight: 600;
  color: $p-ink;
}

.hall-filter-pill.active {
  background: #eaf7ef;
  border-color: #b7e3c6;
  color: $p-brand;
}

.hall-filter-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hall-filter-caret {
  flex: none;
  font-size: 20rpx;
  opacity: 0.65;
}

.hall-room-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14rpx;
  margin-bottom: 18rpx;
  padding: 16rpx 22rpx;
  border-radius: 20rpx;
  background: #f2f9f4;
  border: 1px solid $p-border;
}

.hall-room-tip__text {
  flex: 1;
  font-size: 23rpx;
  color: $p-sub;
  line-height: 1.4;
}

.hall-room-tip__link {
  flex: none;
  font-size: 23rpx;
  font-weight: 700;
  color: $p-brand;
  white-space: nowrap;
}

.hall-accepted {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  padding: 24rpx 26rpx;
  border-radius: 24rpx;
  margin-bottom: 20rpx;
  background: linear-gradient(135deg, #e7f8ed 0%, #f4fbf6 100%);
  border: 1px solid #bce4c9;
}

.hall-accepted__info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}

.hall-accepted__tag {
  display: inline-block;
  align-self: flex-start;
  font-size: 21rpx;
  font-weight: 700;
  color: $p-brand;
  background: #ffffff;
  padding: 4rpx 14rpx;
  border-radius: 999rpx;
}

.hall-accepted__title {
  font-size: 29rpx;
  font-weight: 800;
  color: $p-ink;
}

.hall-accepted__sub {
  font-size: 23rpx;
  color: $p-sub;
}

.hall-accepted__btn {
  flex: none;
  margin: 0;
  padding: 0 26rpx;
  min-height: 70rpx;
  border-radius: 999rpx;
  background: $p-brand;
  color: #ffffff;
  font-size: 25rpx;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
}

.hall-accepted__btn::after {
  border: none;
}

.hall-notice {
  padding: 18rpx 24rpx;
  margin-bottom: 18rpx;
  border-radius: 18rpx;
  background: #fff6e8;
  border: 1px solid #f7dec0;
  color: #9a4f0a;
  font-size: 25rpx;
  font-weight: 600;
}

.hall-empty-ops {
  display: flex;
  gap: 16rpx;
  margin-top: 12rpx;
}

.hall-more {
  width: 100%;
  margin-top: 6rpx;
}

.hall-updates {
  position: fixed;
  z-index: 25;
  bottom: calc(176rpx + env(safe-area-inset-bottom));
  left: 50%;
  transform: translateX(-50%);
  white-space: nowrap;
  padding: 14rpx 28rpx;
  border-radius: 999rpx;
  background: $p-brand;
  color: #ffffff;
  font-size: 24rpx;
  font-weight: 700;
  box-shadow: 0 10rpx 26rpx rgba(22, 158, 75, 0.28);
  border: none;
  line-height: 1.4;
}

.hall-updates::after {
  border: none;
}

.pending-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  z-index: 55;
}

.pending-sheet {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 60;
  background: #ffffff;
  border-radius: 34rpx 34rpx 0 0;
  padding: 18rpx 30rpx calc(34rpx + env(safe-area-inset-bottom));
  box-shadow: 0 -16rpx 48rpx rgba(15, 23, 42, 0.16);
}

.pending-sheet__handle {
  width: 72rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: #d7e2db;
  margin: 0 auto 22rpx;
}

.pending-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}

.pending-sheet__title {
  font-size: 32rpx;
  font-weight: 800;
  color: $p-deep;
}

.pending-sheet__right {
  display: flex;
  align-items: center;
  gap: 18rpx;
}

.pending-sheet__reward {
  font-size: 34rpx;
}

.pending-sheet__close {
  width: 52rpx;
  height: 52rpx;
  border-radius: 999rpx;
  background: #f2f6f3;
  color: $p-sub;
  font-size: 26rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}

.pending-sheet__order {
  margin-top: 22rpx;
  padding: 22rpx 24rpx;
  border-radius: 22rpx;
  background: #f6faf7;
  border: 1px solid $p-border;
}

.pending-sheet__tip {
  display: block;
  margin-top: 20rpx;
  font-size: 24rpx;
  color: $p-sub;
  line-height: 1.5;
}

.pending-sheet__actions {
  margin-top: 22rpx;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.pending-sheet__btn {
  width: 100%;
  margin: 0;
  min-height: 88rpx;
  font-size: 29rpx;
  font-weight: 700;
}

.pending-step-done {
  padding: 18rpx 22rpx;
  border-radius: 18rpx;
  background: #edf8f1;
  color: $p-brand;
  font-size: 25rpx;
  font-weight: 700;
  text-align: center;
}

.pending-sheet__cancel {
  width: 100%;
  margin: 4rpx 0 0;
  height: 76rpx;
  line-height: 76rpx;
  border-radius: 999rpx;
  background: #f2f5f3;
  color: $p-sub;
  font-size: 26rpx;
  font-weight: 600;
  border: none;
}

.pending-sheet__cancel::after {
  border: none;
}
</style>
