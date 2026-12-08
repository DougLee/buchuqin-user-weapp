<script setup lang="ts">
import { computed, ref, reactive, watch } from "vue";
import {
  onLoad,
  onShow,
  onHide,
  onUnload,
  onShareAppMessage,
} from "@dcloudio/uni-app";
import {
  parcelApi,
  type ParcelOrder,
  type Entry,
  type OrderAction,
} from "../../api/parcel";
import { preloadPayTemplates, requestSubscribeAuth } from "../../utils/payment";
import { useSessionStore } from "../../stores/session";
import {
  money,
  timeText,
  remaining,
  sizeLabels,
  modeLabels,
  statuses,
  visit,
  toast,
  ask,
  payWechat,
} from "./ui";
import { choosePhoto, uploadParcelPhoto, downloadPhoto } from "./media";
import ParcelCamera from "./ParcelCamera.vue";
const session = useSessionStore(),
  order = ref<ParcelOrder>(),
  entry = ref<Entry>(),
  loading = ref(true),
  failed = ref(false),
  current = ref(false);
const busy = ref(false),
  form = ref<"report" | "correct" | "verify" | "handoff" | null>(null),
  reason = ref(""),
  code = ref(""),
  reportShot = ref(""),
  correctionShot = ref("");
const correction = reactive({
  pickupCode: "",
  pickupName: "",
  pickupPhone: "",
  contactName: "",
  contactPhone: "",
});
const handoffPhoto = ref(""),
  shownPhoto = ref(""),
  now = ref(Date.now());
let id = "",
  entryVersion = 0,
  readVersion = 0,
  reading: Promise<void> | undefined,
  photoVersion = 0,
  selectedPhoto = "",
  visible = false,
  clock: ReturnType<typeof setInterval> | undefined,
  poll: ReturnType<typeof setInterval> | undefined;
const actions = computed(() => order.value?.actions ?? []),
  has = (a: OrderAction) => actions.value.includes(a);
const isBuyer = computed(
  () => !!order.value?.buyerId && order.value.buyerId === session.user?.id,
);
const isRunner = computed(
  () => !!order.value?.runnerId && order.value.runnerId === session.user?.id,
);
const canOrderAgain = computed(
  () =>
    isBuyer.value &&
    order.value?.status !== "pending_payment" &&
    entry.value?.enabled &&
    entry.value.open,
);
function orderAgain() {
  if (current.value && canOrderAgain.value && order.value)
    visit("create", "repeat=" + encodeURIComponent(order.value.id));
}
const visibleStatus = computed(() =>
  order.value ? statuses[order.value.status] : "",
);
const waitTip = computed(
  () =>
    !!order.value?.effectiveAt &&
    now.value >= Date.parse(order.value.effectiveAt) + 600000 &&
    (!order.value.acceptBy || now.value < Date.parse(order.value.acceptBy)),
);
onLoad((q) => {
  id = String(q?.id || "");
});
function invalidateRead() {
  readVersion++;
  reading = undefined;
}
function clearPhoto() {
  photoVersion++;
  selectedPhoto = "";
  shownPhoto.value = "";
}
function canReadPhoto(r: ParcelOrder | undefined, photo: string) {
  return (
    !!photo &&
    !!r &&
    [r.pickupScreenshot, r.pickupPhoto, r.deliveryPhoto].includes(photo)
  );
}
function reload(showSpinner = false) {
  if (!visible) return Promise.resolve();
  if (showSpinner) loading.value = true;
  return (reading ??= readOrder(readVersion, showSpinner));
}
async function readOrder(version: number, showSpinner: boolean) {
  try {
    await session.ensureLogin();
    if (!visible || version !== readVersion) return;
    const r = await parcelApi.order(id, !showSpinner);
    if (!visible || version !== readVersion) return;
    if (
      order.value &&
      (r.runnerId !== order.value.runnerId || r.status !== order.value.status)
    ) {
      clearPhoto();
      form.value = null;
    } else if (selectedPhoto && !canReadPhoto(r, selectedPhoto)) clearPhoto();
    order.value = r;
    current.value = true;
    failed.value = false;
  } catch {
    if (version === readVersion) {
      failed.value = true;
      current.value = false;
      clearPhoto();
    }
  } finally {
    if (version === readVersion) {
      reading = undefined;
      loading.value = false;
    }
  }
}
const viewer = () =>
  session.user
    ? JSON.stringify([
        session.user.id,
        session.user.campusId,
        session.user.role,
      ])
    : "";
watch(
  viewer,
  (next, previous) => {
    if (!previous && reading) return;
    invalidateRead();
    clearPhoto();
    order.value = undefined;
    current.value = false;
    form.value = null;
    entryVersion++;
    entry.value = undefined;
    if (visible && next) {
      void reload(true);
      void loadEntry();
    }
  },
  { flush: "sync" },
);
async function loadEntry() {
  const version = ++entryVersion;
  try {
    const result = await parcelApi.entry(true);
    if (visible && version === entryVersion) entry.value = result;
  } catch {
    /* Current-campus ordering is optional while viewing an existing order. */
  }
}
onShow(() => {
  visible = true;
  void preloadPayTemplates();
  now.value = Date.now();
  void reload(true);
  void loadEntry();
  clock = setInterval(() => {
    now.value = Date.now();
  }, 1000);
  poll = setInterval(() => {
    if (!busy.value) void reload();
  }, 10000);
});
function hide() {
  visible = false;
  entryVersion++;
  invalidateRead();
  current.value = false;
  clearPhoto();
  clearInterval(clock);
  clearInterval(poll);
}
onHide(hide);
onUnload(hide);
async function run(fn: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  const actingViewer = viewer();
  invalidateRead();
  clearPhoto();
  try {
    await fn();
  } catch {
    /* request displays errors; reload the authoritative state */
  } finally {
    if (visible && viewer() === actingViewer) {
      invalidateRead();
      await reload();
    }
    busy.value = false;
  }
}
async function action(a: OrderAction, data?: object) {
  await parcelApi.act(id, a, data);
  form.value = null;
}
async function confirmAction(
  a: OrderAction,
  title: string,
  text: string,
  data?: object,
) {
  if (!has(a) || busy.value || !(await ask(title, text))) return;
  await run(() => action(a, data));
}
async function pay(amount?: number) {
  requestSubscribeAuth();
  await run(async () => {
    const p =
      amount === undefined
        ? await parcelApi.pay(id)
        : await parcelApi.tip(id, amount);
    if (p.payment) {
      try {
        await payWechat(p.payment);
      } catch {
        toast("请在订单中查看支付进度");
      }
    }
  });
}
const tipAmounts = computed(
  () => order.value?.tips || entry.value?.service.tips || [],
);
const tipLabels = computed(() =>
  tipAmounts.value.map((n) => "加 ¥" + money(n)),
);
async function pickTip(index: number) {
  const n = tipAmounts.value[index];
  if (n === undefined || !has("tip") || busy.value) return;
  if (
    await ask(
      "自愿加价",
      "单独支付 ¥" + money(n) + "，接单截止时间不变。",
      "去支付",
    )
  )
    await pay(n);
}
onShareAppMessage(() => ({
  title: "校园快递代拿",
  imageUrl: "/static/logo.png",
  path:
    order.value?.status === "waiting"
      ? "/pages/parcel/detail?id=" + encodeURIComponent(id)
      : "/pages/parcel/index",
}));
async function useShot(stage: "pickup" | "deliver", photo: string) {
  await confirmAction(
    stage,
    stage === "pickup" ? "已实际取出包裹？" : "已当面交给收货人？",
    stage === "pickup"
      ? "请核对取件信息并检查包装，确认后由你保管包裹。"
      : "确认已交给消费者或授权代收人，随后请对方确认收货或提供收货码。",
    { photo },
  );
}
async function showPhoto(photo: string) {
  if (!visible || !current.value || !canReadPhoto(order.value, photo)) return;
  const version = ++photoVersion;
  selectedPhoto = photo;
  shownPhoto.value = "";
  try {
    const path = await downloadPhoto(id, photo);
    if (
      visible &&
      version === photoVersion &&
      current.value &&
      canReadPhoto(order.value, photo)
    )
      shownPhoto.value = path;
  } catch {
    if (visible && version === photoVersion) toast("照片当前不可查看");
  }
}
function openCorrect() {
  if (!order.value) return;
  Object.assign(correction, {
    pickupCode: order.value.pickupCode || "",
    pickupName: order.value.pickupName || "",
    pickupPhone: order.value.pickupPhone || "",
    contactName: order.value.contactName || "",
    contactPhone: order.value.contactPhone || "",
  });
  correctionShot.value = "";
  form.value = "correct";
}
async function correct() {
  if (
    !correction.pickupCode.trim() ||
    !correction.contactName.trim() ||
    !/^1\d{10}$/.test(correction.contactPhone) ||
    (correction.pickupPhone && !/^1\d{10}$/.test(correction.pickupPhone))
  ) {
    toast("请检查取件码、联系人和手机号");
    return;
  }
  await run(async () => {
    const shot = correctionShot.value
      ? await uploadParcelPhoto(id, correctionShot.value, "screenshot")
      : undefined;
    const changes = Object.fromEntries(
      Object.entries(correction).filter(
        ([k, v]) =>
          v.trim() && v !== order.value?.[k as keyof typeof correction],
      ),
    );
    if (!Object.keys(changes).length && !shot) {
      toast("请先修改需要补正的资料");
      return;
    }
    await action("correct", {
      ...changes,
      ...(shot ? { pickupScreenshot: shot } : {}),
    });
  });
}
function call(phone?: string) {
  if (phone) uni.makePhoneCall({ phoneNumber: phone });
}
function contactService() {
  if (order.value?.servicePhone) {
    call(order.value.servicePhone);
    return;
  }
  uni.switchTab({ url: "/pages/profile/index" });
}
const refundStates: Record<string, string> = {
  pending: "退款待处理",
  processing: "退款中",
  succeeded: "退款成功",
  refunded: "退款成功",
  success: "退款成功",
  failed: "退款待核",
  unknown: "退款核对中",
};
const eventNames: Record<string, string> = {
  created: "已提交订单",
  accept: "代拿人已接单",
  paid: "服务费支付成功",
  pay: "服务费支付成功",
  tip: "自愿加价已生效",
  pickup: "已取件",
  deliver: "已送达待确认",
  confirm: "收货人确认签收",
  verify: "收货码已核验",
  correct: "取件资料已补正",
  closed: "订单已关闭",
  report: "问题已提交运营",
  refund: "运营已核定退款",
  "refund-allocation-pending": "运营正在核对分笔退款金额",
  "retry-refund": "运营已登记重办退款",
  takeover: "校区运营已接管实物",
  "admin-confirm": "校区运营已核实收货",
  "handoff-ready": "原保管人确认交接",
  "handoff-accept": "新代拿人已接手",
  assign: "校区已发出接手邀请",
};
async function handoffReady() {
  if (!handoffPhoto.value) {
    try {
      handoffPhoto.value = await choosePhoto(true);
    } catch {
      return;
    }
  }
  await run(async () => {
    const photo = await uploadParcelPhoto(id, handoffPhoto.value, "handoff");
    await action("handoff-ready", { photo });
    handoffPhoto.value = "";
    toast("交接已记录，等待接手人确认");
  });
}
function openReport() {
  if (!has("report")) {
    contactService();
    return;
  }
  reason.value = "";
  reportShot.value = "";
  form.value = "report";
}
async function pick(kind: "correct" | "report") {
  try {
    const s = await choosePhoto(false);
    if (kind === "correct") correctionShot.value = s;
    else reportShot.value = s;
  } catch {}
}
async function report() {
  if (!reason.value.trim()) {
    toast("请填写具体情况");
    return;
  }
  await run(async () => {
    const photo = reportShot.value
      ? await uploadParcelPhoto(id, reportShot.value, "exception")
      : undefined;
    await action("report", {
      reason: reason.value.trim(),
      ...(photo ? { photo } : {}),
    });
    toast("已提交校区运营");
  });
}
async function verify() {
  if (!code.value.trim()) {
    toast("请填写本单收货码");
    return;
  }
  await confirmAction("verify", "核验收货码", "请在已经当面交付后核验。", {
    code: code.value.trim(),
  });
  code.value = "";
}
</script>
<template>
  <view class="page parcel-page parcel-page--hero">
    <view v-if="loading && !current" class="parcel-body" style="padding-top: 40rpx">
      <view class="parcel-card parcel-empty">
        <text class="parcel-sub">正在核对订单…</text>
      </view>
    </view>
    <view v-if="failed" class="parcel-body" style="padding-top: 40rpx">
      <view class="parcel-card parcel-empty" @tap="reload(true)">
        <view class="parcel-empty__badge">!</view>
        <text class="parcel-empty__title">无法取得最新订单</text>
        <text class="parcel-sub">点击重试</text>
      </view>
    </view>

    <view v-if="order" v-show="current && !failed">
      <view class="p-hero detail-hero">
        <view class="p-hero__glow" />
        <view class="p-hero__top">
          <view>
            <text class="p-hero__title">{{ visibleStatus }}</text>
            <text
              v-if="order.status === 'accepted' && order.pickupBy"
              class="p-hero__sub"
            >
              取件截止 {{ timeText(order.pickupBy) }}
            </text>
            <text v-else-if="order.status === 'delivered'" class="p-hero__sub">
              请在实际收到包裹后确认收货（满 24 小时无异议将自动确认）
            </text>
            <text v-else class="p-hero__sub">
              提交时间 {{ timeText(order.createdAt) }}
            </text>
          </view>
          <view class="p-hero__pill">
            <text>{{ modeLabels[order.mode] }}</text>
          </view>
        </view>

        <view
          v-if="
            (order.status === 'waiting' && order.acceptBy) ||
            (order.status === 'pending_payment' && order.payBy)
          "
          class="detail-timer-bar"
        >
          <view class="detail-timer">
            <text class="detail-timer__num">
              {{
                order.status === "waiting"
                  ? remaining(order.acceptBy!, now)
                  : remaining(order.payBy!, now)
              }}
            </text>
            <text class="detail-timer__label">
              {{ order.status === "waiting" ? "剩余接单时间" : "剩余支付时间" }}
            </text>
          </view>
          <button
            v-if="order.status === 'waiting' && canOrderAgain"
            class="detail-hero-btn"
            @tap="orderAgain"
          >
            再下一单
          </button>
        </view>
        <view
          v-else-if="order.status === 'waiting' && canOrderAgain"
          style="margin-top: 20rpx"
        >
          <button class="detail-hero-btn" @tap="orderAgain">再下一单</button>
        </view>
      </view>

      <view class="parcel-body p-hero-overlap">
        <view
          v-if="order.refunds?.length || order.issueStatus"
          class="detail-alerts"
        >
          <text v-for="(refund, i) in order.refunds" :key="i" class="detail-alert">
            {{ refundStates[refund.status] || "退款核对中" }} · ¥{{
              money(refund.amount)
            }}
          </text>
          <text v-if="order.issueStatus" class="detail-alert">
            订单问题 ·
            {{ order.issueStatus === "resolved" ? "已处理" : "校区跟进中" }}
          </text>
        </view>

        <view class="parcel-card">
          <view class="detail-route">
            <view class="detail-stop">
              <view class="detail-stop__rail">
                <view class="detail-stop__dot detail-stop__dot--pick" />
                <view class="detail-stop__line" />
              </view>
              <view class="detail-stop__content">
                <text class="detail-stop__label detail-stop__label--pick">取件驿站</text>
                <text class="detail-stop__name">{{ order.stationName }}</text>
              </view>
            </view>
            <view class="detail-stop">
              <view class="detail-stop__rail">
                <view class="detail-stop__dot detail-stop__dot--drop" />
              </view>
              <view class="detail-stop__content">
                <text class="detail-stop__label detail-stop__label--drop">
                  {{ order.mode === "downstairs" ? "送达楼下" : "送达寝室" }}
                </text>
                <text class="detail-stop__name">
                  {{ order.buildingName }}
                  {{
                    order.mode === "downstairs"
                      ? order.point
                      : (order.floor ? order.floor + "楼 " : "") + (order.room || "")
                  }}
                </text>
              </view>
            </view>
          </view>
          <view class="parcel-row">
            <text class="p-label">包裹规格</text>
            <text class="p-val">{{ sizeLabels[order.size] }}</text>
          </view>
          <template v-if="isBuyer">
            <view class="parcel-row">
              <text class="p-label">原服务费</text>
              <text class="p-val">¥{{ money(order.fee) }}</text>
            </view>
            <view v-if="order.discount" class="parcel-row">
              <text class="p-label">代拿券抵扣</text>
              <text class="p-money">−¥{{ money(order.discount) }}</text>
            </view>
            <view class="parcel-row">
              <text class="p-label">
                {{
                  order.status === "pending_payment"
                    ? "应付服务费"
                    : "实付服务费"
                }}
              </text>
              <text class="p-money" style="font-size: 32rpx">
                ¥{{ money(order.fee - order.discount) }}
              </text>
            </view>
          </template>
          <view v-if="order.tip" class="parcel-row">
            <text class="p-label">有效加价</text>
            <text class="p-money">¥{{ money(order.tip) }}</text>
          </view>
          <view v-if="isRunner" class="parcel-row">
            <text class="p-label">订单报酬</text>
            <text class="p-money" style="font-size: 34rpx">
              ¥{{ money(order.reward + order.tip) }}
            </text>
          </view>
          <text v-if="order.formerRunner" class="parcel-note">
            已转派 · 本单代拿收益 ¥0.00
          </text>
          <text v-if="isRunner && order.status === 'closed'" class="parcel-note">
            异常终止后的核定金额请查看收益明细。
          </text>
        </view>

        <template v-if="current">
          <view
            v-if="order.pickupCode || order.contactName || order.receiptCode"
            class="parcel-card parcel-card--warm"
          >
            <text class="parcel-card-title">取送资料</text>
            <view v-if="order.pickupCode" class="code-box">
              <text class="code-box__label">驿站取件码</text>
              <text class="code-box__val">{{ order.pickupCode }}</text>
            </view>
            <view v-if="order.receiptCode" class="code-box code-box--receipt">
              <text class="code-box__label">6 位收货码（收到包裹后再提供给代拿人）</text>
              <text class="code-box__val receipt">{{ order.receiptCode }}</text>
            </view>
            <view
              v-if="order.pickupName || order.pickupPhone"
              class="parcel-row"
            >
              <text class="p-label">取件预留</text>
              <text class="p-val"
                >{{ order.pickupName }} {{ order.pickupPhone }}</text
              >
            </view>
            <view
              v-if="order.contactName || order.contactPhone"
              class="parcel-row"
            >
              <text class="p-label">收货联系人</text>
              <text class="p-val"
                >{{ order.contactName }} {{ order.contactPhone }}</text
              >
            </view>
            <button
              v-if="order.contactPhone && isRunner"
              class="parcel-secondary"
              style="width: 100%; margin-top: 16rpx"
              @tap="call(order.contactPhone)"
            >
              拨打收货人电话
            </button>
          </view>
        </template>

        <ParcelCamera
          v-if="has('pickup')"
          :order-id="id"
          stage="pickup"
          :mode="order.mode"
          :disabled="busy || !current"
          @ready="useShot('pickup', $event)"
          @exception="openReport"
        />
        <ParcelCamera
          v-if="has('deliver')"
          :order-id="id"
          stage="delivery"
          :mode="order.mode"
          :disabled="busy || !current"
          @ready="useShot('deliver', $event)"
          @exception="openReport"
        />

        <view
          v-if="
            order.pickupScreenshot || order.pickupPhoto || order.deliveryPhoto
          "
          class="parcel-card"
        >
          <text class="parcel-card-title">本单凭证</text>
          <view class="parcel-actions" style="margin-top: 0">
            <button
              v-if="order.pickupScreenshot"
              class="parcel-secondary"
              @tap="showPhoto(order.pickupScreenshot)"
            >
              取件截图
            </button>
            <button
              v-if="order.pickupPhoto"
              class="parcel-secondary"
              @tap="showPhoto(order.pickupPhoto)"
            >
              取件照
            </button>
            <button
              v-if="order.deliveryPhoto"
              class="parcel-secondary"
              @tap="showPhoto(order.deliveryPhoto)"
            >
              交付照
            </button>
          </view>
          <image
            v-if="shownPhoto && current"
            class="proof"
            mode="aspectFit"
            :src="shownPhoto"
          />
        </view>

        <view class="parcel-card">
          <text class="parcel-card-title">订单操作</text>
          <view class="parcel-buttons">
            <button
              v-if="has('accept')"
              class="primary-btn"
              @tap="visit('hall', 'focus=' + encodeURIComponent(id))"
            >
              去大厅接这单
            </button>
            <button
              v-if="has('pay')"
              class="primary-btn"
              :disabled="busy"
              @tap="pay()"
            >
              继续支付
            </button>
            <button
              v-if="has('confirm')"
              class="primary-btn"
              :disabled="busy"
              @tap="
                confirmAction(
                  'confirm',
                  '确认已收到包裹？',
                  '请核对已经实际收到本单包裹。',
                )
              "
            >
              确认收货
            </button>
            <button
              v-if="has('verify')"
              class="primary-btn"
              @tap="form = 'verify'"
            >
              核验收货码
            </button>
            <picker
              v-if="has('tip') && waitTip && tipAmounts.length"
              :range="tipLabels"
              :disabled="busy"
              @change="pickTip(Number($event.detail.value))"
            >
              <text class="parcel-secondary">自愿加价</text>
            </picker>
            <button
              v-if="has('correct')"
              class="parcel-secondary"
              @tap="openCorrect"
            >
              补正取件资料
            </button>
            <button
              v-if="has('handoff-ready')"
              class="parcel-secondary"
              :disabled="busy"
              @tap="handoffReady"
            >
              拍照确认实物交接
            </button>
            <button
              v-if="has('handoff-accept')"
              class="parcel-secondary"
              @tap="form = 'handoff'"
            >
              确认接手
            </button>
            <button
              v-if="has('report')"
              class="parcel-chip"
              @tap="openReport"
            >
              {{ order.status === "completed" ? "申请售后" : "反馈问题" }}
            </button>
            <button
              v-if="isBuyer || isRunner"
              class="parcel-chip"
              @tap="contactService"
            >
              联系校区客服
            </button>
            <button
              v-if="canOrderAgain && order.status !== 'waiting'"
              class="parcel-secondary"
              @tap="orderAgain"
            >
              再下一单
            </button>
            <button
              v-if="has('cancel')"
              class="parcel-danger"
              :disabled="busy"
              @tap="
                confirmAction(
                  'cancel',
                  '取消这笔订单？',
                  '已付金额将按原交易退款，优惠券按规则退回。',
                )
              "
            >
              取消订单
            </button>
          </view>

          <view v-if="form === 'verify'" class="detail-subform">
            <label class="parcel-row">
              <text class="p-label">本单收货码</text>
              <input
                v-model.trim="code"
                maxlength="16"
                placeholder="实际交付后填写 6 位码"
              />
            </label>
            <button
              class="primary-btn"
              style="width: 100%; margin-top: 14rpx"
              :disabled="busy"
              @tap="verify"
            >
              核验并完成
            </button>
          </view>

          <view v-if="form === 'correct'" class="detail-subform">
            <label
              v-for="(label, key) in {
                pickupCode: '取件码',
                pickupName: '取件人姓名',
                pickupPhone: '取件手机号',
                contactName: '收货人姓名',
                contactPhone: '收货手机号',
              }"
              :key="key"
              class="parcel-row"
            >
              <text class="p-label">{{ label }}</text>
              <input v-model.trim="correction[key]" maxlength="120" />
            </label>
            <view class="parcel-actions">
              <button class="parcel-secondary" @tap="pick('correct')">
                {{ correctionShot ? "已选新截图" : "补充短信截图" }}
              </button>
              <button class="primary-btn" :disabled="busy" @tap="correct">
                保存补正
              </button>
            </view>
          </view>

          <view v-if="form === 'report'" class="detail-subform">
            <textarea
              v-model="reason"
              class="parcel-textarea"
              maxlength="1000"
              placeholder="说明遇到什么问题、包裹现在由谁保管"
            />
            <view class="parcel-actions">
              <button class="parcel-secondary" @tap="pick('report')">
                {{ reportShot ? "已选凭证" : "补充照片" }}
              </button>
              <button class="primary-btn" :disabled="busy" @tap="report">
                提交校区运营
              </button>
            </view>
          </view>

          <view v-if="form === 'handoff'" class="detail-subform">
            <text class="parcel-note">
              已取出的包裹，请与当前保管人完成实物核对、交接后确认。
            </text>
            <button
              class="primary-btn"
              style="width: 100%; margin-top: 14rpx"
              :disabled="busy"
              @tap="
                confirmAction(
                  'handoff-accept',
                  '确认接手本单？',
                  '如需入楼请确认具备条件。如已取件，请确认原保管人已把包裹实际交给你。',
                  { received: true, canEnter: true },
                )
              "
            >
              确认接手本单
            </button>
          </view>
        </view>

        <view v-if="order.events?.length" class="parcel-card">
          <text class="parcel-card-title">订单记录</text>
          <view class="timeline">
            <view
              v-for="(e, i) in order.events"
              :key="e.id || i"
              class="timeline__item"
            >
              <view class="timeline__dot" />
              <view class="timeline__body">
                <text class="timeline__text">
                  {{
                    e.label ||
                    e.text ||
                    e.message ||
                    eventNames[e.kind || ""] ||
                    "订单状态已更新"
                  }}
                </text>
                <text class="parcel-sub">{{ timeText(e.createdAt) }}</text>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";

.detail-hero {
  padding-bottom: 56rpx;
}

.detail-timer-bar {
  margin-top: 24rpx;
  padding: 20rpx 24rpx;
  border-radius: 22rpx;
  background: #ffffff;
  border: 1px solid $p-border-strong;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  box-shadow: 0 4rpx 14rpx rgba(15, 62, 34, 0.04);
}

.detail-timer {
  display: flex;
  align-items: baseline;
  gap: 12rpx;
}

.detail-timer__num {
  font-size: 48rpx;
  font-weight: 800;
  color: $p-deep;
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.detail-timer__label {
  font-size: 23rpx;
  color: $p-deep-mid;
}

.detail-hero-btn {
  margin: 0;
  min-height: 66rpx;
  padding: 0 26rpx;
  border-radius: 999rpx;
  background: $p-brand;
  color: #ffffff;
  font-size: 25rpx;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
}

.detail-hero-btn::after {
  border: none;
}

.detail-route {
  padding: 20rpx 22rpx;
  margin-bottom: 12rpx;
  border-radius: 20rpx;
  background: $p-ticket-tint;
  border: 1px solid $p-border;
  display: flex;
  flex-direction: column;
}

.detail-stop {
  display: flex;
  align-items: stretch;
  gap: 18rpx;
}

.detail-stop__rail {
  flex: none;
  width: 24rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding-top: 10rpx;
}

.detail-stop__dot {
  flex: none;
  width: 14rpx;
  height: 14rpx;
  border-radius: 50%;
}

.detail-stop__dot--pick {
  background: $p-brand;
  box-shadow: 0 0 0 6rpx rgba(22, 158, 75, 0.16);
}

.detail-stop__dot--drop {
  background: $p-ink;
  box-shadow: 0 0 0 6rpx rgba(19, 34, 26, 0.1);
}

.detail-stop__line {
  flex: 1;
  width: 0;
  min-height: 36rpx;
  margin: 10rpx 0 4rpx;
  border-left: 2rpx dashed $p-dash;
}

.detail-stop__content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  padding-bottom: 18rpx;
}

.detail-stop:last-child .detail-stop__content {
  padding-bottom: 0;
}

.detail-stop__label {
  font-size: 21rpx;
  font-weight: 700;
  line-height: 1.2;
}

.detail-stop__label--pick {
  color: $p-brand-ink;
}

.detail-stop__label--drop {
  color: $p-room-ink;
}

.detail-stop__name {
  font-size: 30rpx;
  font-weight: 800;
  color: $p-ink;
  line-height: 1.35;
  word-break: break-all;
}

.detail-alerts {
  display: flex;
  flex-direction: column;
  gap: 10rpx;
  margin-bottom: 18rpx;
}

.detail-alert {
  padding: 16rpx 22rpx;
  border-radius: 18rpx;
  background: #fff5e6;
  border: 1px solid #f7dbb7;
  color: #9e4b15;
  font-size: 24rpx;
  font-weight: 700;
}

.code-box {
  padding: 20rpx 22rpx;
  border-radius: 20rpx;
  background: $p-ticket-tint;
  border: 2rpx dashed $p-dash;
  margin-bottom: 16rpx;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.code-box--receipt {
  background: #fff8f0;
  border-color: #f3d6b4;
}

.code-box__label {
  font-size: 22rpx;
  color: $p-sub;
  font-weight: 600;
}

.code-box__val {
  font-size: 38rpx;
  font-weight: 800;
  color: $p-deep;
  letter-spacing: 3rpx;
  font-variant-numeric: tabular-nums;
  word-break: break-all;
}

.receipt {
  color: $p-money;
  letter-spacing: 8rpx;
}

.proof {
  width: 100%;
  height: 380rpx;
  margin-top: 16rpx;
  border-radius: 18rpx;
  background: #f4f7f5;
}

.detail-subform {
  margin-top: 20rpx;
  padding-top: 16rpx;
  border-top: 1px dashed #d8e4db;
}

.timeline {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
  padding-left: 8rpx;
}

.timeline__item {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 18rpx;
}

.timeline__item:not(:last-child)::after {
  content: "";
  position: absolute;
  left: 7rpx;
  top: 24rpx;
  bottom: -24rpx;
  width: 2rpx;
  background: #d8e5dc;
}

.timeline__dot {
  flex: none;
  margin-top: 10rpx;
  width: 16rpx;
  height: 16rpx;
  border-radius: 50%;
  background: $p-brand;
  box-shadow: 0 0 0 6rpx #e5f5eb;
}

.timeline__body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.timeline__text {
  font-size: 27rpx;
  font-weight: 600;
  color: $p-ink;
}
</style>
