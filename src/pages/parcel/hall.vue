<script setup lang="ts">
import { computed, ref } from "vue";
import { onLoad } from "@dcloudio/uni-app";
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
  useRefresh,
} from "./ui";
const session = useSessionStore(),
  entry = ref<Entry>(),
  rows = ref<ParcelOrder[]>([]),
  lastAccepted = ref<ParcelOrder>(),
  pending = ref<ParcelOrder>();
const station = ref(""),
  building = ref(""),
  mode = ref(""),
  page = ref(1),
  total = ref(0),
  busy = ref(false),
  more = ref(false);
const allStations = computed(() => [
  { id: "", name: "所有驿站" },
  ...(entry.value?.service.stations || []),
]);
const allBuildings = computed(() => [
  { id: "", name: "所有楼栋" },
  ...(entry.value?.service.buildings || []),
]);
const allModes = [
  { id: "", name: "全部送法" },
  { id: "downstairs", name: "送到楼下" },
  { id: "room", name: "送到寝室" },
];
const bound = computed(
  () =>
    entry.value?.service.buildings.find(
      (b) => b.id === entry.value?.boundBuildingId,
    )?.name,
);
let generation = 0;
let focusId = "";
onLoad((q) => {
  focusId = String(q?.focus || "");
});
async function list(append = false) {
  const ticket = ++generation;
  more.value = true;
  const next = append ? page.value + 1 : 1;
  try {
    const res = await parcelApi.hall(next, {
      stationId: station.value,
      buildingId: building.value,
      mode: mode.value,
    });
    if (ticket === generation) {
      rows.value = append
        ? [
            ...rows.value,
            ...res.list.filter((o) => !rows.value.some((p) => p.id === o.id)),
          ]
        : res.list;
      total.value = res.total;
      page.value = next;
    }
  } finally {
    if (ticket === generation) more.value = false;
  }
}
const { loading, failed, refresh } = useRefresh(
  async (current) => {
    const e = await parcelApi.entry();
    if (!current()) return;
    entry.value = e;
    await list();
    if (focusId && current()) {
      const focused = await parcelApi.order(focusId);
      if (current() && focused.actions.includes("accept")) {
        rows.value = [
          focused,
          ...rows.value.filter((r) => r.id !== focused.id),
        ];
        pending.value = focused;
      }
      focusId = "";
    }
  },
  () => {
    generation++;
    rows.value = [];
    entry.value = undefined;
    pending.value = undefined;
    lastAccepted.value = undefined;
  },
);
async function changeFilter(kind: string, id: string) {
  if (kind === "station") station.value = id;
  else if (kind === "building") building.value = id;
  else mode.value = id;
  rows.value = [];
  try {
    await list();
  } catch {
    failed.value = true;
  }
}
async function bind(index: number) {
  const selected = entry.value?.service.buildings[index];
  if (
    !selected ||
    busy.value ||
    !(await ask(
      "绑定接单楼栋",
      "在本校区绑定「" + selected.name + "」，用于抢受限楼栋的寝室单。",
      "确认绑定",
    ))
  )
    return;
  busy.value = true;
  try {
    await parcelApi.bind(selected.id);
    await refresh();
  } catch {
  } finally {
    busy.value = false;
  }
}
async function agree() {
  if (busy.value || !entry.value) return;
  if (
    !(await ask(
      "代拿接单规则",
      "每次只接一个包裹。取出后由你保管，逐单拍照、当面交付，不提前索取收货码；遇异常联系校区运营。",
      "同意规则",
    ))
  )
    return;
  busy.value = true;
  try {
    await parcelApi.agree();
    entry.value = await parcelApi.entry();
  } catch {
  } finally {
    busy.value = false;
  }
}
async function phone(event: { detail: { code?: string } }) {
  if (!event.detail.code) {
    toast("接单需要微信验证手机号");
    return;
  }
  busy.value = true;
  try {
    await session.bindPhoneByCode(event.detail.code);
    entry.value = await parcelApi.entry();
  } catch {
  } finally {
    busy.value = false;
  }
}
async function accept(order: ParcelOrder) {
  pending.value = order;
  if (!entry.value?.verified || !entry.value.agreed || busy.value) return;
  const room = order.mode === "room";
  if (
    !(await ask(
      "确认接单",
      room
        ? "请确认你能进入" + order.buildingName + "并直接送到寝室。"
        : "请在取件时限内到" + order.stationName + "取件，并当面交付。",
      "确认抢单",
    ))
  )
    return;
  busy.value = true;
  try {
    const result = await parcelApi.act(order.id, "accept", { canEnter: room });
    lastAccepted.value = result;
    pending.value = undefined;
    await list();
    toast("接单成功");
  } catch {
    await list().catch(() => {});
  } finally {
    busy.value = false;
  }
}
const selected = (opts: { id: string; name: string }[], id: string) =>
  opts.find((o) => o.id === id)?.name;
</script>
<template>
  <view class="page parcel-page">
    <view v-if="failed" class="card parcel-empty" @tap="refresh">
      大厅暂时无法加载，点击重试
    </view>
    <view v-else-if="loading" class="parcel-empty">正在加载可接订单…</view>
    <template v-else-if="entry">
      <view class="card parcel-card">
        <view class="parcel-row">
          <text>接单楼栋</text>
          <picker
            :range="entry.service.buildings"
            range-key="name"
            @change="bind(Number($event.detail.value))"
          >
            <text class="link-chip">{{ bound || "绑定楼栋" }}</text>
          </picker>
        </view>
        <view class="parcel-nav">
          <picker
            :range="allStations"
            range-key="name"
            @change="
              changeFilter(
                'station',
                allStations[Number($event.detail.value)]!.id,
              )
            "
          >
            <text class="parcel-chip">
              {{ selected(allStations, station) }}
            </text>
          </picker>
          <picker
            :range="allBuildings"
            range-key="name"
            @change="
              changeFilter(
                'building',
                allBuildings[Number($event.detail.value)]!.id,
              )
            "
          >
            <text class="parcel-chip">
              {{ selected(allBuildings, building) }}
            </text>
          </picker>
          <picker
            :range="allModes"
            range-key="name"
            @change="
              changeFilter('mode', allModes[Number($event.detail.value)]!.id)
            "
          >
            <text class="parcel-chip">{{ selected(allModes, mode) }}</text>
          </picker>
        </view>
      </view>
      <view v-if="lastAccepted" class="card parcel-card">
        <text class="parcel-title">
          已接单 · {{ lastAccepted.stationName }}
        </text>
        <text class="parcel-note">
          取件截止 {{ timeText(lastAccepted.pickupBy) }}
        </text>
        <button class="parcel-secondary" @tap="detail(lastAccepted.id)">
          去取件
        </button>
      </view>
      <view
        v-if="pending && (!entry.verified || !entry.agreed)"
        class="card parcel-card"
      >
        <text class="parcel-title">首次接单</text>
        <text class="parcel-note">
          接单前请完成微信手机号验证并同意取送规则。
        </text>
        <view class="parcel-actions">
          <!-- #ifdef MP-WEIXIN -->
          <button
            v-if="!entry.verified"
            class="parcel-secondary"
            open-type="getPhoneNumber"
            :disabled="busy"
            @getphonenumber="phone"
          >
            微信手机号验证
          </button>
          <!-- #endif -->
          <!-- #ifndef MP-WEIXIN -->
          <text v-if="!entry.verified" class="parcel-note">
            请在微信小程序中完成手机号验证
          </text>
          <!-- #endif -->
          <button
            v-if="!entry.agreed"
            class="parcel-secondary"
            :disabled="busy"
            @tap="agree"
          >
            查看并同意规则
          </button>
        </view>
      </view>
      <view v-for="o in rows" :key="o.id" class="card parcel-card">
        <view class="parcel-head">
          <text class="parcel-title">{{ o.stationName }}</text>
          <text class="price">报酬 ¥{{ money(o.reward + o.tip) }}</text>
        </view>
        <text class="parcel-line">
          {{ o.buildingName }} · {{ modeLabels[o.mode] }} ·
          {{ sizeLabels[o.size] }}
        </text>
        <text v-if="o.mode === 'room'" class="parcel-sub">
          {{ o.requirement || "请确认符合该楼栋入楼条件" }}
        </text>
        <text v-if="o.pickupBy" class="parcel-note">
          取件截止 {{ timeText(o.pickupBy) }}
        </text>
        <text v-else-if="entry.service.pickupMinutes" class="parcel-note">
          接单后 {{ entry.service.pickupMinutes }} 分钟内取件
        </text>
        <text v-if="o.tip > 0" class="parcel-sub">
          原报酬 ¥{{ money(o.reward) }} ＋ 加价 ¥{{ money(o.tip) }}
        </text>
        <view class="parcel-actions">
          <button class="primary-btn" :disabled="busy" @tap="accept(o)">
            抢这单
          </button>
        </view>
      </view>
      <view v-if="!rows.length" class="card parcel-empty">
        当前筛选下暂无可接订单
      </view>
      <button
        v-if="rows.length < total"
        class="parcel-secondary"
        :disabled="more"
        @tap="list(true).catch(() => {})"
      >
        加载更多
      </button>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
</style>
