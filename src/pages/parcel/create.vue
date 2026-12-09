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
import { choosePhoto, ocrPickupPhoto, uploadParcelPhoto } from "./media";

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
  ocrBusy = ref(false),
  ocrNote = ref(""),
  ocrPhoneTail = ref(""),
  detailOpen = ref(false),
  extraOpen = ref(false),
  created = ref<ParcelOrder>(),
  submissionUncertain = ref(false);

let repeatId = "",
  quoteVersion = 0,
  shotVersion = 0,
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
      repeatId ? Promise.resolve([]) : api.addresses().catch(() => []),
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
  detailOpen.value = false;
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
  if (immutable.value) return;
  let path = "";
  try {
    path = await choosePhoto(false);
  } catch {
    return;
  }
  if (!path) return;
  shot.value = path;
  screenshotId = "";
  ocrPhoneTail.value = "";
  ocrNote.value = "";
  const version = ++shotVersion;
  ocrBusy.value = true;
  try {
    const res = await ocrPickupPhoto(path);
    if (version !== shotVersion || shot.value !== path) return;
    const notes: string[] = [];
    if (res.pickupCode) {
      form.pickupCode = res.pickupCode;
      notes.push("取件码 " + res.pickupCode);
    }
    if (res.phone) {
      if (!form.contactPhone) {
        form.contactPhone = res.phone;
      } else if (form.contactPhone !== res.phone) {
        extraOpen.value = true;
        form.pickupPhone = res.phone;
      }
    }
    if (res.phoneTail) {
      ocrPhoneTail.value = res.phoneTail;
      const activePhone =
        (extraOpen.value ? form.pickupPhone : "") || form.contactPhone;
      if (activePhone && activePhone.endsWith(res.phoneTail)) {
        notes.push("尾号 " + res.phoneTail + " 已匹配");
      } else {
        notes.push("识别到手机尾号 " + res.phoneTail);
      }
    }
    if (notes.length) {
      ocrNote.value = "已自动识别：" + notes.join(" · ") + "，请核对";
      toast("已识别截图信息，请核对");
    } else if (!res.available) {
      ocrNote.value = res.message || "暂无法自动识别，请手动填写取件码";
    } else {
      ocrNote.value = "未识别到取件码，请手动核对填写";
    }
  } finally {
    if (version === shotVersion) ocrBusy.value = false;
  }
}

function previewShot() {
  if (!shot.value) return;
  uni.previewImage({ urls: [shot.value], current: shot.value });
}

function removeShot() {
  shotVersion++;
  shot.value = "";
  screenshotId = "";
  ocrBusy.value = false;
  ocrNote.value = "";
  ocrPhoneTail.value = "";
}

const contactFields = [
  {
    key: "contactName",
    label: "姓名",
    type: "text",
    limit: 50,
    placeholder: "填写取件及收货人姓名",
  },
  {
    key: "contactPhone",
    label: "手机号",
    type: "number",
    limit: 11,
    placeholder: "用于驿站核对与送达联系",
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

const extraPickupFields = [
  {
    key: "pickupName",
    label: "取件人姓名",
    type: "text",
    limit: 50,
    placeholder: "留空则默认同上方姓名",
  },
  {
    key: "pickupPhone",
    label: "取件手机号",
    type: "number",
    limit: 11,
    placeholder: "留空则默认同上方手机号",
  },
] as const;

const hasDifferentPickup = computed(
  () => Boolean(form.pickupName.trim() || form.pickupPhone.trim()),
);

const phoneTailWarning = computed(() => {
  if (!ocrPhoneTail.value) return "";
  const activePhone =
    (extraOpen.value && form.pickupPhone.trim()) ||
    form.pickupPhone.trim() ||
    form.contactPhone.trim();
  if (!activePhone) {
    return "截图显示手机尾号 " + ocrPhoneTail.value + "，请核对下方手机号";
  }
  if (!activePhone.endsWith(ocrPhoneTail.value)) {
    return (
      "截图尾号 " +
      ocrPhoneTail.value +
      " 与当前手机号不一致，如代他人取件可展开下方填写"
    );
  }
  return "";
});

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
  if (!form.contactName.trim())
    return { field: "contactName", message: "请填写联系人姓名" };
  if (!phonePattern.test(form.contactPhone))
    return { field: "contactPhone", message: "请填写有效的手机号" };
  if (form.mode === "room" && !form.floor.trim())
    return { field: "floor", message: "请填写收货楼层" };
  if (form.mode === "room" && !form.room.trim())
    return { field: "room", message: "请填写寝室号" };
  if (form.pickupPhone && !phonePattern.test(form.pickupPhone))
    return { field: "pickupPhone", message: "请填写有效的取件手机号" };
  if (!form.authorized)
    return { field: "authorized", message: "请先确认授权跑腿员取件" };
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
  if (problem.field === "pickupPhone" || problem.field === "pickupName")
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

function toggleDetail() {
  if (!quote.value) return;
  detailOpen.value = !detailOpen.value;
}

function go(id: string) {
  uni.redirectTo({
    url: "/pages/parcel/detail?id=" + encodeURIComponent(id) + "&justCreated=1",
  });
}

async function submit() {
  if (busy.value || quoting.value) return;
  detailOpen.value = false;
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
      const effectivePickupName =
        (extraOpen.value && form.pickupName.trim()) ||
        form.pickupName.trim() ||
        form.contactName.trim();
      const effectivePickupPhone =
        (extraOpen.value && form.pickupPhone.trim()) ||
        form.pickupPhone.trim() ||
        form.contactPhone.trim();
      try {
        created.value = await parcelApi.create({
          ...form,
          ...selection.value,
          pickupName: effectivePickupName,
          pickupPhone: effectivePickupPhone,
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
        } else {
          submissionUncertain.value = true;
          toast("网络异常，请再次点击核对订单");
        }
        return;
      }
    }
    const id = created.value.id;
    if (created.value.status === "pending_payment") {
      let payment: Awaited<ReturnType<typeof parcelApi.pay>>["payment"];
      try {
        const p = await parcelApi.pay(id);
        payment = p.payment;
      } catch (e) {
        toast((e as Error)?.message || "支付发起失败，请在订单详情重试");
        go(id);
        return;
      }
      if (payment) {
        try {
          await payWechat(payment);
        } catch {
          toast("未完成支付，可在订单详情继续支付");
        }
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
    <view
      v-else-if="!entry?.enabled || !entry.open"
      class="parcel-card parcel-empty"
    >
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
        <text class="create-head__kicker">校园跑腿服务</text>
        <text class="create-head__route">
          {{ station?.name || "选择取件驿站" }} →
          {{ building?.name || "选择收货楼栋" }}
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

          <view class="coupon-inline">
            <view class="parcel-row coupon-inline__row">
              <text class="p-label">跑腿优惠券</text>
              <picker
                :disabled="immutable"
                :range="couponOptions"
                range-key="name"
                @change="
                  form.couponId = couponOptions[Number($event.detail.value)]!.id
                "
              >
                <view
                  class="picker-trigger"
                  :class="{
                    'picker-trigger--coupon': !!form.couponId,
                    placeholder: !form.couponId && couponOptions.length <= 1,
                  }"
                >
                  <text>
                    {{
                      couponOptions.find((c) => c.id === form.couponId)?.name ||
                      (couponOptions.length > 1
                        ? `${couponOptions.length - 1} 张可用`
                        : "暂无可用优惠券")
                    }}
                  </text>
                  <text class="picker-caret">›</text>
                </view>
              </picker>
            </view>
            <text
              v-for="c in unavailableCoupons"
              :key="c.id"
              class="parcel-note"
            >
              {{ c.name }} · {{ c.reason }}
            </text>
          </view>
        </template>
      </view>

      <template v-if="selection">
        <view class="parcel-card">
          <text class="parcel-card-title">取件与收货信息</text>

          <view class="shot-box">
            <view
              v-if="!shot"
              class="shot-upload"
              :class="{ disabled: immutable }"
              @tap="pickShot"
            >
              <view class="shot-upload__icon">+</view>
              <view class="shot-upload__copy">
                <text class="shot-upload__title">上传取件短信 / 菜鸟截图</text>
                <text class="shot-upload__sub">
                  自动识别取件码与手机尾号，减少手动输入
                </text>
              </view>
              <text class="shot-upload__cta">去上传</text>
            </view>
            <view v-else class="shot-preview">
              <view class="shot-thumb-wrap" @tap="previewShot">
                <image class="shot-thumb" :src="shot" mode="aspectFill" />
                <text class="shot-thumb__zoom">点击放大</text>
              </view>
              <view class="shot-preview__body">
                <text class="shot-preview__title">已上传取件截图</text>
                <text v-if="ocrBusy" class="shot-preview__status is-loading">
                  正在识别取件码与尾号…
                </text>
                <text v-else-if="ocrNote" class="shot-preview__status">
                  {{ ocrNote }}
                </text>
                <text v-else class="shot-preview__status">
                  点击左侧缩略图可放大核对
                </text>
                <view class="shot-preview__actions">
                  <button
                    class="shot-act"
                    :disabled="immutable"
                    @tap="pickShot"
                  >
                    更换截图
                  </button>
                  <button
                    class="shot-act shot-act--ghost"
                    :disabled="immutable"
                    @tap="removeShot"
                  >
                    移除
                  </button>
                </view>
              </view>
            </view>
          </view>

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
              placeholder="上传截图自动识别或手动填写"
            />
          </label>
          <text
            v-if="messageFor('pickupCode')"
            class="field-message"
            role="alert"
          >
            {{ messageFor("pickupCode") }}
          </text>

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

          <text v-if="phoneTailWarning" class="shot-warn">
            {{ phoneTailWarning }}
          </text>

          <button
            class="extra-toggle"
            :disabled="immutable"
            :aria-expanded="extraOpen"
            @tap="extraOpen = !extraOpen"
          >
            <text class="p-label">取件人与收货人不同？（选填）</text>
            <text class="extra-toggle__pill">
              {{ hasDifferentPickup ? "已填写 · " : ""
              }}{{ extraOpen ? "收起" : "展开" }}
            </text>
          </button>

          <template v-if="extraOpen">
            <view v-for="f in extraPickupFields" :key="f.key">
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
          </template>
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
              <text class="auth-text">
                我授权跑腿员凭本单资料取件，包裹符合所选规格。
              </text>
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

      <text
        v-if="submissionUncertain"
        class="parcel-note"
        style="text-align: center"
      >
        提交结果待确认，请点击下方按钮重试核对这笔订单。
      </text>

      <view
        v-if="detailOpen && quote"
        class="fee-mask"
        @tap="detailOpen = false"
      />
      <view v-if="detailOpen && quote" class="fee-sheet">
        <view class="fee-sheet__head">
          <text class="fee-sheet__title">费用明细</text>
          <text class="fee-sheet__close" @tap="detailOpen = false">收起</text>
        </view>
        <view class="fee-sheet__row">
          <text class="fee-sheet__label">服务费</text>
          <text class="fee-sheet__val">¥{{ money(quote.fee) }}</text>
        </view>
        <view class="fee-sheet__row">
          <text class="fee-sheet__label">优惠券</text>
          <text
            class="fee-sheet__val"
            :class="{ 'is-discount': quote.discount > 0 }"
          >
            {{ quote.discount > 0 ? "-¥" + money(quote.discount) : "¥0.00" }}
          </text>
        </view>
        <view class="fee-sheet__row fee-sheet__row--total">
          <text class="fee-sheet__label">应付</text>
          <text class="fee-sheet__total">¥{{ money(quote.payable) }}</text>
        </view>
      </view>

      <view class="p-dock">
        <view class="create-dock-price">
          <view v-if="quote" class="create-dock-row">
            <view class="create-dock-amt">
              <text class="create-dock-label">应付</text>
              <text class="p-money create-dock-num">
                ¥{{ money(quote.payable) }}
              </text>
            </view>
            <view class="detail-trigger" @tap="toggleDetail">
              <text>明细</text>
              <text class="detail-trigger__arrow">
                {{ detailOpen ? "▾" : "▴" }}
              </text>
            </view>
          </view>
          <text
            v-else-if="selection && !quoting"
            class="parcel-sub create-dock-retry"
            @tap="refreshQuote"
          >
            报价失败，点此重试
          </text>
          <text v-else class="parcel-sub create-dock-placeholder">
            {{ quoting ? "正在报价…" : "待选规格" }}
          </text>
          <text v-if="quote && quote.discount > 0" class="create-dock-saved">
            已优惠 ¥{{ money(quote.discount) }}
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
                          ? "免费发布"
                          : "支付并发布"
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

.picker-trigger--coupon {
  color: $p-money;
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

.coupon-inline {
  margin-top: 20rpx;
  padding-top: 8rpx;
  border-top: 2rpx solid #edf3ee;
}

.coupon-inline__row {
  border-bottom: none;
}

.shot-box {
  margin: 4rpx 0 18rpx;
}

.shot-upload {
  display: flex;
  align-items: center;
  gap: 18rpx;
  padding: 22rpx 22rpx;
  border-radius: 20rpx;
  background: #f2f9f4;
  border: 2rpx dashed #95d3ab;
}

.shot-upload.disabled {
  opacity: 0.6;
}

.shot-upload__icon {
  width: 68rpx;
  height: 68rpx;
  border-radius: 18rpx;
  background: #ffffff;
  color: $p-brand;
  font-size: 42rpx;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  box-shadow: 0 4rpx 12rpx rgba(7, 136, 59, 0.1);
}

.shot-upload__copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.shot-upload__title {
  font-size: 27rpx;
  font-weight: 800;
  color: $p-deep;
}

.shot-upload__sub {
  font-size: 21rpx;
  color: $p-sub;
  line-height: 1.4;
}

.shot-upload__cta {
  flex-shrink: 0;
  font-size: 23rpx;
  font-weight: 700;
  color: $p-brand;
  background: #ffffff;
  padding: 8rpx 18rpx;
  border-radius: 999rpx;
}

.shot-preview {
  display: flex;
  align-items: flex-start;
  gap: 18rpx;
  padding: 18rpx;
  border-radius: 20rpx;
  background: #f5f9f6;
  border: 2rpx solid #dfece3;
}

.shot-thumb-wrap {
  position: relative;
  width: 148rpx;
  height: 148rpx;
  border-radius: 16rpx;
  overflow: hidden;
  flex-shrink: 0;
  background: #e7efe9;
}

.shot-thumb {
  width: 100%;
  height: 100%;
  display: block;
}

.shot-thumb__zoom {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 6rpx 0;
  text-align: center;
  font-size: 19rpx;
  font-weight: 700;
  color: #ffffff;
  background: rgba(15, 23, 42, 0.62);
}

.shot-preview__body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.shot-preview__title {
  font-size: 27rpx;
  font-weight: 800;
  color: $p-deep;
}

.shot-preview__status {
  font-size: 22rpx;
  color: $p-brand;
  line-height: 1.45;
}

.shot-preview__status.is-loading {
  color: $p-sub;
}

.shot-preview__actions {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-top: 4rpx;
}

.shot-act {
  margin: 0;
  padding: 0 22rpx;
  height: 54rpx;
  line-height: 54rpx;
  font-size: 23rpx;
  font-weight: 700;
  color: $p-brand;
  background: #eaf7ef;
  border-radius: 999rpx;
  border: none;
}

.shot-act::after {
  border: none;
}

.shot-act--ghost {
  color: $p-sub;
  background: #eef2ef;
}

.shot-warn {
  display: block;
  margin-top: 10rpx;
  padding: 12rpx 16rpx;
  border-radius: 14rpx;
  background: #fff7ed;
  color: #b54708;
  font-size: 22rpx;
  line-height: 1.45;
}

.extra-toggle {
  width: 100%;
  min-height: 82rpx;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12rpx;
  padding: 12rpx 0;
  margin-top: 6rpx;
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

.fee-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.36);
  z-index: 40;
}

.fee-sheet {
  position: fixed;
  left: 20rpx;
  right: 20rpx;
  bottom: calc(146rpx + env(safe-area-inset-bottom));
  background: #ffffff;
  border-radius: 26rpx;
  padding: 26rpx 28rpx 22rpx;
  box-shadow: 0 18rpx 44rpx rgba(15, 23, 42, 0.16);
  z-index: 45;
}

.fee-sheet__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16rpx;
}

.fee-sheet__title {
  font-size: 28rpx;
  font-weight: 800;
  color: $p-deep;
}

.fee-sheet__close {
  font-size: 24rpx;
  font-weight: 700;
  color: $p-sub;
  padding: 4rpx 8rpx;
}

.fee-sheet__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12rpx 0;
}

.fee-sheet__row--total {
  margin-top: 8rpx;
  padding-top: 18rpx;
  border-top: 2rpx solid #edf3ee;
}

.fee-sheet__label {
  font-size: 26rpx;
  color: $p-sub;
}

.fee-sheet__val {
  font-size: 27rpx;
  font-weight: 700;
  color: $p-ink;
  font-variant-numeric: tabular-nums;
}

.fee-sheet__val.is-discount {
  color: $p-money;
}

.fee-sheet__total {
  font-size: 34rpx;
  font-weight: 800;
  color: $p-money;
  font-variant-numeric: tabular-nums;
}

.p-dock {
  z-index: 50;
}

.create-dock-price {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4rpx;
  min-width: 240rpx;
}

.create-dock-row {
  display: flex;
  align-items: baseline;
  gap: 12rpx;
}

.create-dock-amt {
  display: flex;
  align-items: baseline;
  gap: 6rpx;
}

.create-dock-label {
  font-size: 22rpx;
  color: $p-sub;
  font-weight: 600;
}

.create-dock-num {
  font-size: 40rpx;
  line-height: 1.05;
}

.detail-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4rpx;
  padding: 4rpx 12rpx;
  border-radius: 999rpx;
  background: #edf5ef;
  font-size: 22rpx;
  font-weight: 700;
  color: $p-deep;
}

.detail-trigger__arrow {
  font-size: 20rpx;
  color: $p-brand;
}

.create-dock-saved {
  font-size: 21rpx;
  color: $p-money;
  font-weight: 600;
}

.create-dock-placeholder {
  font-size: 26rpx;
  font-weight: 700;
}

.create-dock-retry {
  font-size: 24rpx;
  font-weight: 700;
  color: $p-brand;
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
