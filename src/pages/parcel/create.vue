<script setup lang="ts">
import { onLoad, onShow } from "@dcloudio/uni-app";
import { computed, reactive, ref, watch } from "vue";
import {
  parcelApi,
  type Entry,
  type ParcelMode,
  type ParcelSize,
  type ParcelCoupon,
  type ParcelQuote,
  type QuoteInput,
  type ParcelOrder,
} from "../../api/parcel";
import {
  sizeLabels,
  sizeLimits,
  modeLabels,
  money,
  payWechat,
  toast,
} from "./ui";
import { preloadPayTemplates, requestSubscribeAuth } from "../../utils/payment";
import { choosePhoto, uploadParcelPhoto } from "./media";
const entry = ref<Entry>(),
  owned = ref<ParcelCoupon[]>([]),
  loading = ref(true),
  failed = ref(false),
  quoting = ref(false),
  quote = ref<ParcelQuote>();
const form = reactive({
  stationId: "",
  buildingId: "",
  size: "" as ParcelSize | "",
  mode: "" as ParcelMode | "",
  couponId: "",
  pickupCode: "",
  pickupName: "",
  pickupPhone: "",
  contactName: "",
  contactPhone: "",
  floor: "",
  room: "",
  authorized: false,
});
const busy = ref(false),
  shot = ref(""),
  created = ref<ParcelOrder>(),
  submissionUncertain = ref(false);
let repeatId = "",
  quoteVersion = 0,
  requestId = "",
  screenshotId = "",
  context = "";
const token = () => String(uni.getStorageSync("token") || "");
const immutable = computed(
  () => busy.value || submissionUncertain.value || !!created.value,
);
const building = computed(() =>
  entry.value?.service.buildings.find((b) => b.id === form.buildingId),
);
const stations = computed(
  () => entry.value?.service.stations.filter((s) => s.open !== false) || [],
);
const station = computed(() =>
  stations.value.find((s) => s.id === form.stationId),
);
const modes = computed(() =>
  (["downstairs", "room"] as const).filter((m) => building.value?.[m]),
);
const sizes: ParcelSize[] = ["small", "medium", "large"];
const selection = computed<QuoteInput | undefined>(() =>
  form.stationId && form.buildingId && form.size && form.mode
    ? {
        stationId: form.stationId,
        buildingId: form.buildingId,
        size: form.size,
        mode: form.mode,
        ...(form.couponId ? { couponId: form.couponId } : {}),
      }
    : undefined,
);
const fullPrice = computed(() =>
  form.size && form.mode
    ? entry.value?.service.prices?.[form.size]?.[form.mode]
    : undefined,
);
function couponReason(c: ParcelCoupon) {
  if (c.status === "locked") return "被其他订单锁定";
  if (c.status === "used") return "已使用";
  if (c.endsAt && Date.parse(c.endsAt) <= Date.now()) return "已过期";
  if (c.startsAt && Date.parse(c.startsAt) > Date.now()) return "尚未生效";
  if (typeof fullPrice.value === "number" && c.minSpend > fullPrice.value)
    return "满 ¥" + money(c.minSpend) + " 可用";
  return c.reason || "";
}
const couponOptions = computed(() => [
  { id: "", name: "不使用优惠券" },
  ...owned.value
    .filter((c) => !couponReason(c))
    .map((c) => ({ id: c.id, name: c.name + " · 减 ¥" + money(c.amount) })),
]);
const unavailableCoupons = computed(() =>
  owned.value
    .map((c) => ({ id: c.id, name: c.name, reason: couponReason(c) }))
    .filter((c) => c.reason),
);
async function load() {
  loading.value = true;
  failed.value = false;
  try {
    entry.value = await parcelApi.entry();
    context = token();
    if (!entry.value.enabled || !entry.value.open) return;
    const [c, prior] = await Promise.all([
      parcelApi.coupons(),
      repeatId ? parcelApi.order(repeatId) : Promise.resolve(undefined),
    ]);
    owned.value = c.owned;
    if (prior) {
      if (stations.value.some((s) => s.id === prior.stationId))
        form.stationId = prior.stationId;
      if (
        entry.value.service.buildings.some((b) => b.id === prior.buildingId)
      ) {
        form.buildingId = prior.buildingId;
        form.floor = prior.floor || "";
        form.room = prior.room || "";
      }
    }
    if (!form.stationId && stations.value.length === 1)
      form.stationId = stations.value[0]!.id;
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}
onShow(() => {
  void preloadPayTemplates();
});
onLoad((q) => {
  repeatId = q?.repeat ? String(q.repeat) : "";
  void load();
});
watch(
  () => form.buildingId,
  () => {
    if (!modes.value.includes(form.mode as ParcelMode))
      form.mode = modes.value.length === 1 ? modes.value[0]! : "";
  },
);
watch(couponOptions, (opts) => {
  if (form.couponId && !opts.some((c) => c.id === form.couponId)) {
    form.couponId = "";
    toast("原优惠券不适用于当前选择");
  }
});
async function refreshQuote() {
  const version = ++quoteVersion;
  quote.value = undefined;
  quoting.value = false;
  if (!selection.value) return;
  quoting.value = true;
  try {
    const r = await parcelApi.quote(selection.value);
    if (version === quoteVersion) quote.value = r;
  } catch (e) {
    if (
      (e as { kind?: string }).kind === "business" &&
      version === quoteVersion &&
      form.couponId
    ) {
      form.couponId = "";
      toast("优惠券未生效，请重新选择");
    }
  } finally {
    if (version === quoteVersion) quoting.value = false;
  }
}
watch(selection, () => {
  void refreshQuote();
});
async function pickShot() {
  try {
    shot.value = await choosePhoto(false);
    screenshotId = "";
  } catch {}
}
function ready() {
  if (!form.pickupCode.trim()) return "请填写驿站取件码";
  if (!form.contactName.trim() || !/^1\d{10}$/.test(form.contactPhone))
    return "请填写收货人和有效手机号";
  if (station.value?.needName && !form.pickupName.trim())
    return "该驿站要求提供取件人姓名";
  if (station.value?.needPhone && !form.pickupPhone.trim())
    return "该驿站要求提供取件手机号";
  if (form.pickupPhone && !/^1\d{10}$/.test(form.pickupPhone))
    return "请检查取件手机号";
  if (form.mode === "room" && (!form.floor.trim() || !form.room.trim()))
    return "请填写楼层和寝室号";
  if (!form.authorized) return "请确认授权取件";
  return "";
}
function go(id: string) {
  uni.redirectTo({ url: "/pages/parcel/detail?id=" + encodeURIComponent(id) });
}
async function submit() {
  if (busy.value || !selection.value || !quote.value) return;
  if (token() !== context) {
    toast("账号或校区已变化，请重新下单");
    return;
  }
  const error = ready();
  if (error) {
    toast(error);
    return;
  }
  requestSubscribeAuth();
  busy.value = true;
  try {
    if (!created.value) {
      if (!requestId)
        requestId =
          "parcel-" +
          Date.now().toString(36) +
          "-" +
          Math.random().toString(36).slice(2, 12);
      if (shot.value && !screenshotId) {
        try {
          screenshotId = await uploadParcelPhoto(
            null,
            shot.value,
            "screenshot",
          );
        } catch {
          toast("截图上传失败，请重试");
          return;
        }
      }
      try {
        created.value = await parcelApi.create({
          ...form,
          ...selection.value,
          requestId,
          quotedFee: quote.value.fee,
          ...(screenshotId ? { pickupScreenshot: screenshotId } : {}),
        });
        submissionUncertain.value = false;
      } catch (e) {
        if ((e as { kind?: string }).kind === "business") {
          requestId = "";
          submissionUncertain.value = false;
          void refreshQuote();
        } else submissionUncertain.value = true;
        return;
      }
    }
    const id = created.value.id;
    if (created.value.status === "pending_payment") {
      try {
        const p = await parcelApi.pay(id);
        if (p.payment) await payWechat(p.payment);
      } catch {
        /* The order detail retrieves the actual payment state. */
      }
    }
    go(id);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <view class="page parcel-page">
    <view v-if="loading" class="parcel-empty">正在加载服务…</view>
    <view v-else-if="failed" class="card parcel-empty" @tap="load">
      加载失败，点击重试
    </view>
    <view v-else-if="!entry?.enabled || !entry.open" class="card parcel-empty">
      当前未开放下单 {{ entry?.service.openAt }}–{{ entry?.service.closeAt }}
    </view>
    <template v-else>
      <view class="card parcel-card">
        <text class="parcel-title">取送服务</text>
        <view class="parcel-row">
          <text>取件驿站</text>
          <picker
            :disabled="immutable"
            :range="stations"
            range-key="name"
            @change="form.stationId = stations[Number($event.detail.value)]!.id"
          >
            <text class="link-chip">{{ station?.name || "选择驿站" }}</text>
          </picker>
        </view>
        <text class="parcel-section">包裹规格</text>
        <view class="parcel-nav">
          <button
            v-for="s in sizes"
            :key="s"
            :disabled="immutable"
            class="parcel-chip"
            :class="{ active: form.size === s }"
            @tap="form.size = s"
          >
            {{ sizeLabels[s] }}
          </button>
        </view>
        <text class="parcel-note">
          {{
            form.size
              ? "所选上限 " + sizeLimits[form.size]
              : "小件 1 公斤／30 厘米，中件 3 公斤／40 厘米，大件 5 公斤／50 厘米。"
          }}
          重量和最长边取较高档。
        </text>
        <text class="parcel-note">
          超过大件上限、到付、另需付费、本人验身份、冷链及特殊搬运包裹暂不承接。
        </text>
        <view class="parcel-row">
          <text>收货楼栋</text>
          <picker
            :disabled="immutable"
            :range="entry.service.buildings"
            range-key="name"
            @change="
              form.buildingId =
                entry!.service.buildings[Number($event.detail.value)]!.id
            "
          >
            <text class="link-chip">{{ building?.name || "选择楼栋" }}</text>
          </picker>
        </view>
        <template v-if="building">
          <text class="parcel-section">送到哪里</text>
          <view class="parcel-nav">
            <button
              v-for="m in modes"
              :key="m"
              :disabled="immutable"
              class="parcel-chip"
              :class="{ active: form.mode === m }"
              @tap="form.mode = m"
            >
              {{ modeLabels[m] }}
              <text v-if="form.size">
                ¥{{ money(entry.service.prices[form.size][m]) }}
              </text>
            </button>
          </view>
          <text v-if="form.mode === 'downstairs'" class="parcel-note">
            交接点 · {{ building.point }}
          </text>
          <text v-if="form.mode === 'room'" class="parcel-note">
            {{ building.requirement || "由符合入楼条件的代拿人送至指定寝室" }}
          </text>
        </template>
      </view>
      <template v-if="selection">
        <view class="card parcel-card">
          <view class="parcel-row">
            <text>代拿优惠券</text>
            <picker
              :disabled="immutable"
              :range="couponOptions"
              range-key="name"
              @change="
                form.couponId = couponOptions[Number($event.detail.value)]!.id
              "
            >
              <text class="link-chip">
                {{
                  couponOptions.find((c) => c.id === form.couponId)?.name ||
                  "不使用优惠券"
                }}
              </text>
            </picker>
          </view>
          <text v-if="couponOptions.length > 1" class="parcel-note">
            有 {{ couponOptions.length - 1 }} 张代拿券可用
          </text>
          <text v-for="c in unavailableCoupons" :key="c.id" class="parcel-note">
            {{ c.name }} · {{ c.reason }}
          </text>
          <template v-if="quote">
            <view class="parcel-row">
              <text>原服务费</text>
              <text>¥{{ money(quote.fee) }}</text>
            </view>
            <view v-if="quote.discount" class="parcel-row">
              <text>优惠抵扣</text>
              <text>−¥{{ money(quote.discount) }}</text>
            </view>
            <view class="parcel-row">
              <text>应付</text>
              <text class="price">¥{{ money(quote.payable) }}</text>
            </view>
          </template>
          <text v-else class="parcel-note" @tap="refreshQuote">
            {{ quoting ? "正在获取报价…" : "报价未加载，点此重试" }}
          </text>
        </view>
        <view class="card parcel-card">
          <text class="parcel-title">驿站取件资料</text>
          <label class="parcel-row">
            <text>取件码</text>
            <input
              v-model.trim="form.pickupCode"
              :disabled="immutable"
              maxlength="120"
              placeholder="填写站点取件码"
            />
          </label>
          <label class="parcel-row">
            <text>取件人姓名</text>
            <input
              v-model.trim="form.pickupName"
              :disabled="immutable"
              maxlength="50"
              :placeholder="station?.needName ? '驿站要求，必填' : '选填'"
            />
          </label>
          <label class="parcel-row">
            <text>取件手机号</text>
            <input
              v-model.trim="form.pickupPhone"
              :disabled="immutable"
              type="number"
              maxlength="11"
              :placeholder="station?.needPhone ? '驿站要求，必填' : '选填'"
            />
          </label>
          <view class="parcel-row">
            <text>取件短信截图</text>
            <button
              class="parcel-secondary"
              :disabled="immutable"
              @tap="pickShot"
            >
              {{ shot ? "更换截图" : "添加截图（选填）" }}
            </button>
          </view>
        </view>
        <view class="card parcel-card">
          <text class="parcel-title">收货信息</text>
          <label class="parcel-row">
            <text>收货联系人</text>
            <input
              v-model.trim="form.contactName"
              :disabled="immutable"
              maxlength="50"
              placeholder="填写姓名"
            />
          </label>
          <label class="parcel-row">
            <text>收货手机号</text>
            <input
              v-model.trim="form.contactPhone"
              :disabled="immutable"
              type="number"
              maxlength="11"
              placeholder="方便交付时联系"
            />
          </label>
          <template v-if="form.mode === 'room'">
            <label class="parcel-row">
              <text>楼层</text>
              <input
                v-model.trim="form.floor"
                :disabled="immutable"
                maxlength="15"
                placeholder="填写楼层"
              />
            </label>
            <label class="parcel-row">
              <text>寝室号</text>
              <input
                v-model.trim="form.room"
                :disabled="immutable"
                maxlength="25"
                placeholder="填写寝室号"
              />
            </label>
          </template>
        </view>
        <checkbox-group
          @change="form.authorized = !!$event.detail.value.length"
        >
          <label class="parcel-line">
            <checkbox
              value="yes"
              :checked="form.authorized"
              :disabled="immutable"
              color="#07883b"
            />
            我授权代拿人凭本单资料取件，包裹符合所选规格。
          </label>
        </checkbox-group>
        <text v-if="submissionUncertain" class="parcel-note">
          提交结果待确认，请重试核对这笔订单。
        </text>
        <button
          class="primary-btn"
          :disabled="busy || !quote || quoting"
          @tap="submit"
        >
          {{
            busy
              ? "处理中…"
              : submissionUncertain
                ? "核对订单"
                : created
                  ? "继续处理订单"
                  : quote?.payable === 0
                    ? "确认下单"
                    : "提交并支付"
          }}
        </button>
      </template>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
</style>
