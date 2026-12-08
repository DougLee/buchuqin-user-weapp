<script setup lang="ts">
import { onLoad, onShow } from "@dcloudio/uni-app";
import { computed, nextTick, reactive, ref, watch } from "vue";
import { api } from "../../api";
import { useSessionStore } from "../../stores/session";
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
    const [c, prior, addresses] = await Promise.all([
      parcelApi.coupons(),
      repeatId ? parcelApi.order(repeatId) : Promise.resolve(undefined),
      repeatId
        ? Promise.resolve([])
        : api.addresses().catch(() => []),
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
    } else {
      const availableBuildings = entry.value.service.buildings;
      const matchBuilding = (a: (typeof addresses)[number]) =>
        availableBuildings.find(
          (b) =>
            (a.buildingId && b.id === a.buildingId) ||
            (a.buildingName && b.name === a.buildingName),
        );
      const preferred =
        addresses.find((a) => a.isDefault && matchBuilding(a)) ||
        addresses.find((a) => matchBuilding(a)) ||
        addresses.find((a) => a.isDefault) ||
        addresses[0];
      if (preferred) {
        const matched = matchBuilding(preferred);
        if (matched && !form.buildingId) form.buildingId = matched.id;
        if (!form.contactName && preferred.contactName)
          form.contactName = preferred.contactName;
        if (!form.contactPhone && preferred.phone)
          form.contactPhone = preferred.phone;
        if (!form.floor && preferred.floor != null)
          form.floor = String(preferred.floor);
        if (!form.room && preferred.room) form.room = preferred.room;
      } else {
        const user = useSessionStore().user;
        if (!form.contactName && user?.nickname && user.nickname !== "微信用户")
          form.contactName = user.nickname;
        if (!form.contactPhone && user?.phone) form.contactPhone = user.phone;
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
const pickupFields = [
  {
    key: "pickupName",
    requiredBy: "needName",
    label: "取件人姓名",
    type: "text",
    limit: 50,
  },
  {
    key: "pickupPhone",
    requiredBy: "needPhone",
    label: "取件手机号",
    type: "number",
    limit: 11,
  },
] as const;
const extraOpen = ref(false);
const pickupGroups = computed(() => [
  {
    optional: false,
    fields: pickupFields.filter((f) => station.value?.[f.requiredBy]),
  },
  {
    optional: true,
    fields: pickupFields.filter((f) => !station.value?.[f.requiredBy]),
  },
]);
const extraCount = computed(
  () =>
    Number(!!shot.value) +
    pickupFields.filter((f) => !station.value?.[f.requiredBy] && !!form[f.key])
      .length,
);
const contactFields = [
  {
    key: "contactName",
    label: "收货联系人",
    type: "text",
    limit: 50,
    placeholder: "填写姓名",
  },
  {
    key: "contactPhone",
    label: "收货手机号",
    type: "number",
    limit: 11,
    placeholder: "方便交付时联系",
  },
  {
    key: "floor",
    label: "楼层",
    type: "text",
    limit: 15,
    placeholder: "填写楼层",
  },
  {
    key: "room",
    label: "寝室号",
    type: "text",
    limit: 25,
    placeholder: "填写寝室号",
  },
] as const;
const visibleContactFields = computed(() =>
  contactFields.filter(
    (f) => form.mode === "room" || (f.key !== "floor" && f.key !== "room"),
  ),
);
type Field = keyof typeof form;
interface FormProblem {
  field: Field;
  message: string;
}
const phonePattern = /^1\d{10}$/;
const firstProblem = computed<FormProblem | undefined>(() => {
  if (!station.value) return { field: "stationId", message: "请选择取件驿站" };
  if (!form.size) return { field: "size", message: "请选择包裹规格" };
  if (!building.value)
    return { field: "buildingId", message: "请选择收货楼栋" };
  if (!modes.value.includes(form.mode as ParcelMode))
    return { field: "mode", message: "请选择送到楼下或寝室" };
  if (!form.pickupCode.trim())
    return { field: "pickupCode", message: "请填写驿站取件码" };
  if (station.value.needName && !form.pickupName.trim())
    return { field: "pickupName", message: "该驿站要求填写取件人姓名" };
  if (station.value.needPhone && !form.pickupPhone.trim())
    return { field: "pickupPhone", message: "该驿站要求填写取件手机号" };
  if (form.pickupPhone && !phonePattern.test(form.pickupPhone))
    return { field: "pickupPhone", message: "请填写有效的取件手机号" };
  if (!form.contactName.trim())
    return { field: "contactName", message: "请填写收货联系人" };
  if (!phonePattern.test(form.contactPhone))
    return { field: "contactPhone", message: "请填写有效的收货手机号" };
  if (form.mode === "room" && !form.floor.trim())
    return { field: "floor", message: "请填写收货楼层" };
  if (form.mode === "room" && !form.room.trim())
    return { field: "room", message: "请填写寝室号" };
  if (!form.authorized)
    return { field: "authorized", message: "请先确认授权代拿人取件" };
});
const markedField = ref<Field>();
const focusedField = ref<Field>();
const shownProblem = computed(() =>
  firstProblem.value?.field === markedField.value
    ? firstProblem.value
    : undefined,
);
function messageFor(field: Field) {
  return shownProblem.value?.field === field ? shownProblem.value.message : "";
}
watch(firstProblem, (problem) => {
  if (problem?.field !== markedField.value) markedField.value = undefined;
});
async function mark(problem: FormProblem) {
  toast(problem.message);
  markedField.value = problem.field;
  focusedField.value = undefined;
  if (problem.field === "pickupPhone" && !station.value?.needPhone)
    extraOpen.value = true;
  await nextTick();
  uni.pageScrollTo({
    selector: "#parcel-" + problem.field,
    offsetTop: -16,
    duration: 180,
  });
  if (
    !["stationId", "size", "buildingId", "mode", "authorized"].includes(
      problem.field,
    )
  )
    focusedField.value = problem.field;
}
function removeShot() {
  shot.value = "";
  screenshotId = "";
}
function go(id: string) {
  uni.redirectTo({ url: "/pages/parcel/detail?id=" + encodeURIComponent(id) });
}
async function submit() {
  if (busy.value || quoting.value) return;
  if (token() !== context) {
    toast("账号或校区已变化，请重新下单");
    return;
  }
  if (!selection.value && firstProblem.value) {
    await mark(firstProblem.value);
    return;
  }
  if (!quote.value) {
    await refreshQuote();
    return;
  }
  if (firstProblem.value) {
    await mark(firstProblem.value);
    return;
  }
  if (!selection.value) return;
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
          floor: form.mode === "room" ? form.floor : "",
          room: form.mode === "room" ? form.room : "",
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
  <view class="page parcel-page parcel-page--dock">
    <view v-if="loading" class="parcel-card parcel-empty">
      <text class="parcel-sub">正在加载服务…</text>
    </view>
    <view v-else-if="failed" class="parcel-card parcel-empty" @tap="load">
      <view class="parcel-empty__badge">!</view>
      <text class="parcel-empty__title">加载失败</text>
      <text class="parcel-sub">点击重试</text>
    </view>
    <view v-else-if="!entry?.enabled || !entry.open" class="parcel-card parcel-empty">
      <view class="parcel-empty__badge">休</view>
      <text class="parcel-empty__title">当前暂未营业</text>
      <text class="parcel-sub">
        暂不接受新单{{
          entry?.service.openAt && entry?.service.closeAt
            ? "（" + entry.service.openAt + "–" + entry.service.closeAt + "）"
            : ""
        }}
      </text>
    </view>
    <template v-else>
      <view class="create-head">
        <text class="create-head__kicker">校园顺路代拿</text>
        <text class="create-head__route">
          {{ station?.name || "选择取件驿站" }} → {{ building?.name || "选择收货楼栋" }}
        </text>
      </view>

      <view class="parcel-card">
        <text class="parcel-card-title">取送服务</text>
        <view
          id="parcel-stationId"
          class="parcel-row"
          :class="{ 'field-invalid': messageFor('stationId') }"
        >
          <text class="p-label">取件驿站</text>
          <picker
            :disabled="immutable"
            :range="stations"
            range-key="name"
            @change="form.stationId = stations[Number($event.detail.value)]!.id"
          >
            <view class="picker-trigger" :class="{ placeholder: !station }">
              <text>{{ station?.name || "请选择驿站" }}</text>
              <text class="picker-caret">›</text>
            </view>
          </picker>
        </view>
        <text v-if="messageFor('stationId')" class="field-message" role="alert">
          {{ messageFor("stationId") }}
        </text>

        <view
          id="parcel-buildingId"
          class="parcel-row"
          :class="{ 'field-invalid': messageFor('buildingId') }"
        >
          <text class="p-label">收货楼栋</text>
          <picker
            :disabled="immutable"
            :range="entry.service.buildings"
            range-key="name"
            @change="
              form.buildingId =
                entry!.service.buildings[Number($event.detail.value)]!.id
            "
          >
            <view class="picker-trigger" :class="{ placeholder: !building }">
              <text>{{ building?.name || "请选择楼栋" }}</text>
              <text class="picker-caret">›</text>
            </view>
          </picker>
        </view>
        <text
          v-if="messageFor('buildingId')"
          class="field-message"
          role="alert"
        >
          {{ messageFor("buildingId") }}
        </text>

        <text
          id="parcel-size"
          class="parcel-section"
          :class="{ 'field-invalid': messageFor('size') }"
        >
          包裹规格
        </text>
        <view class="size-grid">
          <view
            v-for="s in sizes"
            :key="s"
            class="size-card"
            :class="{ active: form.size === s, disabled: immutable }"
            @tap="!immutable && (form.size = s)"
          >
            <text class="size-card__name">{{ sizeLabels[s] }}</text>
            <text class="size-card__limit">{{ sizeLimits[s] }}</text>
          </view>
        </view>
        <text v-if="messageFor('size')" class="field-message" role="alert">
          {{ messageFor("size") }}
        </text>
        <text class="parcel-note">
          重量和最长边按较高档计费；超 5 公斤、到付、需本人验身份及冷链件暂不承接。
        </text>

        <template v-if="building">
          <text
            id="parcel-mode"
            class="parcel-section"
            :class="{ 'field-invalid': messageFor('mode') }"
          >
            送到哪里
          </text>
          <view class="mode-grid">
            <view
              v-for="m in modes"
              :key="m"
              class="mode-card"
              :class="{ active: form.mode === m, disabled: immutable }"
              @tap="!immutable && (form.mode = m)"
            >
              <text class="mode-card__name">{{ modeLabels[m] }}</text>
              <text v-if="form.size" class="mode-card__price">
                ¥{{ money(entry.service.prices[form.size][m]) }}
              </text>
              <text v-else class="mode-card__hint">先选规格看报价</text>
            </view>
          </view>
          <text v-if="messageFor('mode')" class="field-message" role="alert">
            {{ messageFor("mode") }}
          </text>
          <text v-if="form.mode === 'downstairs'" class="parcel-note">
            楼下交接点 · {{ building.point || "楼下门口" }}
          </text>
          <text v-if="form.mode === 'room'" class="parcel-note">
            {{ building.requirement || "由可进入该楼的同学直接送到寝室门口" }}
          </text>
        </template>
      </view>

      <template v-if="selection">
        <view class="parcel-card parcel-card--warm">
          <text class="parcel-card-title">费用明细</text>
          <view class="parcel-row">
            <text class="p-label">代拿优惠券</text>
            <picker
              :disabled="immutable"
              :range="couponOptions"
              range-key="name"
              @change="
                form.couponId = couponOptions[Number($event.detail.value)]!.id
              "
            >
              <view class="picker-trigger">
                <text>
                  {{
                    couponOptions.find((c) => c.id === form.couponId)?.name ||
                    "不使用优惠券"
                  }}
                </text>
                <text class="picker-caret">›</text>
              </view>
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
              <text class="p-label">原服务费</text>
              <text class="p-val">¥{{ money(quote.fee) }}</text>
            </view>
            <view v-if="quote.discount" class="parcel-row">
              <text class="p-label">优惠抵扣</text>
              <text class="p-money">−¥{{ money(quote.discount) }}</text>
            </view>
            <view class="parcel-row">
              <text class="p-label">实付金额</text>
              <text class="p-money" style="font-size: 36rpx">
                ¥{{ money(quote.payable) }}
              </text>
            </view>
          </template>
          <text v-else class="parcel-note" @tap="refreshQuote">
            {{ quoting ? "正在获取报价…" : "报价未加载，点此重试" }}
          </text>
        </view>

        <view class="parcel-card">
          <text class="parcel-card-title">驿站取件资料</text>
          <label
            id="parcel-pickupCode"
            class="parcel-row"
            :class="{ 'field-invalid': messageFor('pickupCode') }"
          >
            <text class="p-label">取件码</text>
            <input
              v-model.trim="form.pickupCode"
              :disabled="immutable"
              :focus="focusedField === 'pickupCode'"
              @blur="focusedField = undefined"
              maxlength="120"
              placeholder="粘贴或填写驿站取件码"
            />
          </label>
          <text
            v-if="messageFor('pickupCode')"
            class="field-message"
            role="alert"
          >
            {{ messageFor("pickupCode") }}
          </text>
          <view
            v-for="group in pickupGroups"
            :key="group.optional ? 'extra' : 'required'"
          >
            <button
              v-if="group.optional"
              class="extra-toggle"
              :disabled="immutable"
              :aria-expanded="extraOpen"
              @tap="extraOpen = !extraOpen"
            >
              <text class="p-label">补充取件资料（选填）</text>
              <text class="extra-toggle__pill">
                {{ extraCount ? "已填 " + extraCount + " 项 · " : ""
                }}{{ extraOpen ? "收起" : "展开" }}
              </text>
            </button>
            <template v-if="!group.optional || extraOpen">
              <view v-for="f in group.fields" :key="f.key">
                <label
                  :id="'parcel-' + f.key"
                  class="parcel-row"
                  :class="{ 'field-invalid': messageFor(f.key) }"
                >
                  <text class="p-label">{{ f.label }}</text>
                  <input
                    v-model.trim="form[f.key]"
                    :disabled="immutable"
                    :focus="focusedField === f.key"
                    @blur="focusedField = undefined"
                    :type="f.type"
                    :maxlength="f.limit"
                    :placeholder="group.optional ? '选填' : '驿站要求，必填'"
                  />
                </label>
                <text
                  v-if="messageFor(f.key)"
                  class="field-message"
                  role="alert"
                >
                  {{ messageFor(f.key) }}
                </text>
              </view>
            </template>
          </view>
          <view v-if="extraOpen" class="parcel-row">
            <text class="p-label">取件短信截图</text>
            <view class="parcel-buttons">
              <button
                class="parcel-secondary"
                :disabled="immutable"
                @tap="pickShot"
              >
                {{ shot ? "更换截图" : "添加截图" }}
              </button>
              <button
                v-if="shot"
                class="parcel-chip"
                :disabled="immutable"
                @tap="removeShot"
              >
                移除
              </button>
            </view>
          </view>
        </view>

        <view class="parcel-card">
          <text class="parcel-card-title">收货信息</text>
          <view v-for="f in visibleContactFields" :key="f.key">
            <label
              :id="'parcel-' + f.key"
              class="parcel-row"
              :class="{ 'field-invalid': messageFor(f.key) }"
            >
              <text class="p-label">{{ f.label }}</text>
              <input
                v-model.trim="form[f.key]"
                :disabled="immutable"
                :focus="focusedField === f.key"
                @blur="focusedField = undefined"
                :type="f.type"
                :maxlength="f.limit"
                :placeholder="f.placeholder"
              />
            </label>
            <text v-if="messageFor(f.key)" class="field-message" role="alert">
              {{ messageFor(f.key) }}
            </text>
          </view>
        </view>

        <view
          id="parcel-authorized"
          class="parcel-card auth-card"
          :class="{ 'field-invalid': messageFor('authorized') }"
        >
          <checkbox-group
            @change="form.authorized = !!$event.detail.value.length"
          >
            <label class="auth-label">
              <checkbox
                value="yes"
                :checked="form.authorized"
                :disabled="immutable"
                color="#07883b"
              />
              <text class="auth-text"
                >我授权代拿人凭本单资料取件，包裹符合所选规格。</text
              >
            </label>
          </checkbox-group>
          <text
            v-if="messageFor('authorized')"
            class="field-message"
            role="alert"
          >
            {{ messageFor("authorized") }}
          </text>
        </view>
      </template>

      <text v-if="submissionUncertain" class="parcel-note" style="text-align: center">
        提交结果待确认，请点击下方按钮重试核对这笔订单。
      </text>

      <view class="p-dock">
        <view class="create-dock-price">
          <text class="parcel-sub" style="font-size: 21rpx">
            {{ quote ? (quote.discount ? `已省 ¥${money(quote.discount)}` : "应付金额") : "预计费用" }}
          </text>
          <text v-if="quote" class="p-money" style="font-size: 40rpx; line-height: 1.1">
            ¥{{ money(quote.payable) }}
          </text>
          <text v-else class="parcel-sub" style="font-size: 26rpx; font-weight: 700">
            待选规格
          </text>
        </view>
        <button
          class="primary-btn create-dock-btn"
          :disabled="busy || quoting"
          @tap="submit"
        >
          {{
            busy
              ? "处理中…"
              : submissionUncertain
                ? "核对订单"
                : created
                  ? "继续处理订单"
                  : !selection
                    ? "请先选择服务"
                    : quoting
                      ? "正在报价…"
                      : !quote
                        ? "重新获取报价"
                        : quote.payable === 0
                          ? "确认免费下单"
                          : `支付 ¥${money(quote.payable)}`
          }}
        </button>
      </view>
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";

.create-head {
  padding: 6rpx 6rpx 22rpx;
}

.create-head__kicker {
  display: block;
  font-size: 22rpx;
  font-weight: 700;
  color: $p-brand;
  letter-spacing: 1rpx;
}

.create-head__route {
  display: block;
  margin-top: 6rpx;
  font-size: 36rpx;
  font-weight: 800;
  color: $p-deep;
}

.picker-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8rpx;
  font-size: 28rpx;
  font-weight: 700;
  color: $p-ink;
}

.picker-trigger.placeholder {
  color: #93a198;
  font-weight: 500;
}

.picker-caret {
  font-size: 32rpx;
  color: #93a198;
  line-height: 1;
}

.size-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 14rpx;
}

.size-card {
  padding: 20rpx 12rpx;
  border-radius: 20rpx;
  background: #f5f8f6;
  border: 2rpx solid #e4ece6;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
  text-align: center;
}

.size-card.active {
  background: #eaf7ef;
  border-color: $p-brand;
  box-shadow: 0 6rpx 16rpx rgba(7, 136, 59, 0.12);
}

.size-card.disabled {
  opacity: 0.6;
}

.size-card__name {
  font-size: 29rpx;
  font-weight: 800;
  color: $p-ink;
}

.size-card.active .size-card__name {
  color: $p-deep;
}

.size-card__limit {
  font-size: 20rpx;
  color: $p-sub;
}

.mode-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 14rpx;
}

.mode-card {
  padding: 22rpx 20rpx;
  border-radius: 20rpx;
  background: #f5f8f6;
  border: 2rpx solid #e4ece6;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10rpx;
}

.mode-card.active {
  background: #eaf7ef;
  border-color: $p-brand;
  box-shadow: 0 6rpx 16rpx rgba(7, 136, 59, 0.12);
}

.mode-card.disabled {
  opacity: 0.6;
}

.mode-card__name {
  font-size: 28rpx;
  font-weight: 800;
  color: $p-ink;
}

.mode-card__price {
  font-size: 30rpx;
  font-weight: 800;
  color: $p-money;
  font-variant-numeric: tabular-nums;
}

.mode-card__hint {
  font-size: 21rpx;
  color: $p-sub;
}

.extra-toggle {
  width: 100%;
  min-height: 82rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
  padding: 12rpx 0;
  background: transparent;
  text-align: left;
  border: none;
}

.extra-toggle::after {
  border: none;
}

.extra-toggle__pill {
  font-size: 23rpx;
  font-weight: 700;
  color: $p-brand;
  background: #eaf7ef;
  padding: 6rpx 16rpx;
  border-radius: 999rpx;
}

.auth-card {
  padding: 22rpx 26rpx;
}

.auth-label {
  display: flex;
  align-items: flex-start;
  gap: 12rpx;
}

.auth-text {
  font-size: 25rpx;
  color: $p-ink;
  line-height: 1.5;
}

.create-dock-price {
  display: flex;
  flex-direction: column;
  min-width: 180rpx;
}

.create-dock-btn {
  flex: 1;
  margin: 0;
  min-height: 88rpx;
  font-size: 29rpx;
}

.field-invalid {
  background: #fff6ef;
  box-shadow: inset 6rpx 0 $p-money;
  padding-left: 14rpx;
  border-radius: 12rpx;
}

.field-message {
  color: #b53216;
  font-size: 23rpx;
  font-weight: 600;
  display: block;
  margin: 6rpx 0 12rpx;
}
</style>
