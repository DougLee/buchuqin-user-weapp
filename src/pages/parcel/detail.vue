<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { onHide, onLoad, onShareAppMessage, onShow, onUnload } from "@dcloudio/uni-app";
import { parcelApi, type Entry, type OrderAction, type ParcelOrder, type ParcelSize, type PickupPhotoItem } from "../../api/parcel";
import { useSessionStore } from "../../stores/session";
import { preloadPayTemplates, requestSubscribeAuth } from "../../utils/payment";
import { wxLoginCode } from "../../utils/wxAuth";
import { choosePhoto, downloadPhoto, removeTempFile, uploadParcelPhoto } from "./media";
import ParcelBuyerReceiptCard from "./ParcelBuyerReceiptCard.vue";
import LiveCameraOverlay from "../../components/LiveCameraOverlay.vue";
import ParcelOrderOpsCard from "./ParcelOrderOpsCard.vue";
import ParcelPackagesCard from "./ParcelPackagesCard.vue";
import ParcelRunnerTaskCard from "./ParcelRunnerTaskCard.vue";
import PhotoLightbox from "./PhotoLightbox.vue";
import ServiceSheet from "../../components/ServiceSheet.vue";
import { ask, money, payWechat, pickParcelShareImage, remaining, sizeLabels, statuses, timeText, toast, visit } from "./ui";

const session = useSessionStore();
const order = ref<ParcelOrder>();
const entry = ref<Entry>();
const loading = ref(true);
const failed = ref(false);
const current = ref(false);
const busy = ref(false);
const form = ref<"report" | "correct" | "verify" | null>(null);
const reason = ref("");
const code = ref("");
const reportShot = ref("");
const correctionShot = ref("");
const correction = reactive({ pickupCode: "", pickupName: "", pickupPhone: "", contactName: "", contactPhone: "" });
const correctionCodes = ref<string[]>([]);
const shownPhoto = ref("");
const activePhotoId = ref("");
const photoLoading = ref(false);
const lightboxOpen = ref(false);
const lightboxUrls = ref<string[]>([]);
const lightboxIndex = ref(0);
const gzhModal = ref(false);
const wechatModal = ref(false);
const now = ref(Date.now());
const surchargeOpen = ref(false);
const surchargeSizes = ref<ParcelSize[]>([]);
const surchargeExtraYuan = ref("");
const surchargeReason = ref("");
const surchargePhotos = ref<string[]>([]);
const liveCamMode = ref<"" | "surcharge" | "report" | "correct">("");
const detailTempFiles = new Set<string>();
const detailCamBanner = ref("");
let detailCamBannerTimer: ReturnType<typeof setTimeout> | undefined;
const surchargeUploading = ref(false);
const surchargeProofUrls = reactive<Record<string, string>>({});
const surchargeConfirmingId = ref("");
const surchargeRefreshing = ref(false);
let surchargeSyncTimer: ReturnType<typeof setTimeout> | undefined;
let interventionTimer: ReturnType<typeof setTimeout> | undefined;
let pickingSystemMedia = false;
const supportsLiveCam = typeof uni.createCameraContext === "function";
const SURCHARGE_EXTRA_PRESETS = ["", "1", "2", "3", "5"];
const SIZE_ORDER: Record<ParcelSize, number> = { small: 0, medium: 1, large: 2 };
const SIZES: ParcelSize[] = ["small", "medium", "large"];

let id = "", justCreated = false, gzhAutoPrompted = false;
let entryVersion = 0, readVersion = 0, reading: Promise<void> | undefined;
let photoVersion = 0, selectedPhoto = "", visible = false;
let clock: ReturnType<typeof setInterval> | undefined, poll: ReturnType<typeof setInterval> | undefined;

const actions = computed(() => order.value?.actions ?? []);
const has = (a: OrderAction) => actions.value.includes(a);
const isBuyer = computed(() => !!order.value?.buyerId && order.value.buyerId === session.user?.id);
const isRunner = computed(() => !!order.value?.runnerId && order.value.runnerId === session.user?.id);
const isRunnerActive = computed(() => isRunner.value && ["accepted", "delivering", "delivered"].includes(order.value?.status || ""));
const hasMultiPackages = computed(() => (order.value?.packages?.length ?? 0) > 1);
const packageSummaryText = computed(() => {
  const o = order.value;
  if (!o) return "";
  const label = (s: ParcelOrder["size"]) => sizeLabels?.[s] || s;
  if (o.packages && o.packages.length > 1) {
    const counts: Partial<Record<ParcelOrder["size"], number>> = {};
    for (const p of o.packages) counts[p.size] = (counts[p.size] || 0) + 1;
    const breakdown = (["small", "medium", "large"] as const)
      .filter((s) => counts[s])
      .map((s) => `${label(s)}×${counts[s]}`)
      .join(" / ");
    return `共 ${o.packages.length} 件（${breakdown}）`;
  }
  if ((o.packageCount ?? 1) > 1) return `共 ${o.packageCount} 件`;
  return label(o.size);
});
const pickupProofButtons = computed(() => {
  const o = order.value;
  if (!o) return [] as Array<{ id: string; label: string }>;
  if (o.pickupPhotos?.length) {
    return o.pickupPhotos.map((p, i) => ({
      id: p.photoId,
      label: p.kind === "overview" ? "取件全景图" : `面单 #${(p.packageIndex ?? i) + 1}`,
    }));
  }
  return o.pickupPhoto ? [{ id: o.pickupPhoto, label: "取件照" }] : [];
});
const dropAddress = computed(() => {
  const o = order.value;
  if (!o) return "";
  return `${o.buildingName} ${o.mode === "downstairs" ? o.point || "楼下门口" : `${o.floor ? o.floor + "楼 " : ""}${o.room || ""}`}`.trim();
});
const canOrderAgain = computed(() => isBuyer.value && order.value?.status !== "pending_payment" && entry.value?.enabled && entry.value.open);
const visibleStatus = computed(() => (order.value ? statuses[order.value.status] : ""));

function orderAgain() {
  if (current.value && canOrderAgain.value && order.value) visit("create", "repeat=" + encodeURIComponent(order.value.id));
}
function copyReceiptCode() {
  if (!order.value?.receiptCode) return;
  uni.setClipboardData({ data: order.value.receiptCode, success: () => toast("已复制 6 位收货码") });
}
function copyOrderId() {
  if (!order.value?.id) return;
  uni.setClipboardData({ data: order.value.id, success: () => toast("已复制订单编号") });
}
const screenshotProofButtons = computed(() => {
  const o = order.value;
  if (!o) return [] as Array<{ id: string; label: string }>;
  const list = o.pickupScreenshots?.length ? o.pickupScreenshots : o.pickupScreenshot ? [o.pickupScreenshot] : [];
  return list.map((pid, idx) => ({
    id: pid,
    label: list.length > 1 ? `取件截图 #${idx + 1}` : "取件截图",
  }));
});
const topScreenshotProofButtons = computed(() => {
  const o = order.value;
  if (!o) return [] as Array<{ id: string; label: string }>;
  if (!hasMultiPackages.value) return screenshotProofButtons.value;
  const bound = new Set((o.packages || []).map((p) => p.screenshotId).filter((x): x is string => !!x));
  return screenshotProofButtons.value.filter((b) => !bound.has(b.id));
});
const buyerPayable = computed(() => {
  const o = order.value;
  if (!o) return 0;
  return Math.max(0, o.fee - o.discount) + (o.tip || 0);
});
const buyerShareHint = computed(() => {
  const st = order.value?.status;
  if (st === "waiting") return "分享到群，有人顺路就帮你带了";
  if (st === "accepted") return "分享到群，顺路的同学可以一起下单";
  if (st === "delivering" || st === "delivered") return "分享到群，一起促使配送的更快";
  return "";
});
const showDifferentPickup = computed(() => {
  const o = order.value;
  if (!o) return false;
  const pn = (o.pickupName || "").trim();
  const pp = (o.pickupPhone || "").trim();
  const cn = (o.contactName || "").trim();
  const cp = (o.contactPhone || "").trim();
  return (!!pn && pn !== cn) || (!!pp && pp !== cp);
});
const settlementText = computed(() => {
  const o = order.value;
  if (!o || !isRunner.value) return "";
  if (o.status === "closed") return "订单已关闭（不结算）";
  if (o.status !== "completed") return "完成后自动计入待结算";
  const st = o.settlement;
  if (!st || st.status === "pending") return "待结算（下期周账统一打款）";
  if (st.status === "paid") return st.billPeriod ? `已打款（${st.billPeriod} 起周账）` : "已打款到账";
  return st.billPeriod ? `已计入 ${st.billPeriod} 起周账` : "已计入周账";
});

type FlowState = "done" | "current" | "todo";
const flowSteps = computed(() => {
  const o = order.value;
  if (!o) return [];
  if (isRunner.value && o.status !== "closed") {
    const rDefs = [
      { key: "accepted", label: "待取件" },
      { key: "delivering", label: "配送中" },
      { key: "delivered", label: "待核验" },
      { key: "completed", label: "服务完成" },
    ];
    const idx = ({ accepted: 0, delivering: 1, delivered: 2, completed: 4 } as Record<string, number>)[o.status] ?? 0;
    return rDefs.map((d, i) => ({ ...d, state: (i < idx ? "done" : i === idx ? "current" : "todo") as FlowState }));
  }
  const defs = [
    { key: "pay", label: "下单支付" },
    { key: "wait", label: "等待接单" },
    { key: "pick", label: "驿站取件" },
    { key: "deliver", label: "配送中" },
    { key: "done", label: "确认完成" },
  ];
  if (o.status === "closed") {
    const reached = o.deliveredAt ? 4 : o.pickedAt ? 3 : o.acceptedAt ? 2 : o.effectiveAt ? 1 : 0;
    return defs.map((d, i) => ({ ...d, state: (i < reached ? "done" : "todo") as FlowState }));
  }
  const idx = { pending_payment: 0, waiting: 1, accepted: 2, delivering: 3, delivered: 4, completed: 5 }[o.status] ?? 0;
  return defs.map((d, i) => ({ ...d, state: (i < idx ? "done" : i === idx ? "current" : "todo") as FlowState }));
});

const buyerInterventionMins = computed(() => order.value?.buyerInterventionMinutes || 30);
const isPickupOverdueForBuyer = computed(
  () =>
    isBuyer.value &&
    order.value?.status === "accepted" &&
    !order.value.pickedAt &&
    (has("requeue") || (!!order.value.interventionAt && now.value >= Date.parse(order.value.interventionAt))),
);
const flowHint = computed(() => {
  if (isRunnerActive.value) return "";
  const map: Record<string, string> = {
    pending_payment: "请尽快完成支付，支付后订单将发布到抢单大厅",
    waiting: "订单已发布，正在等待同校跑腿员抢单",
    accepted: isPickupOverdueForBuyer.value
      ? `跑腿员接单已超过 ${buyerInterventionMins.value} 分钟仍未取件，你可直接强制退回大厅或取消退款`
      : `跑腿员已接单，正在前往驿站取件（若超过 ${buyerInterventionMins.value} 分钟未取件可取消或退回大厅）`,
    delivering: "跑腿员已拍照取件，正在配送途中",
    delivered: "包裹已送达，请确认收货或向跑腿员提供 6 位收货码",
    completed: "本单已顺利完成签收与结算",
    closed: "本单已关闭终止，如已支付款项将按原路径退回",
  };
  return order.value ? map[order.value.status] || "" : "";
});

const showGzhGuide = computed(
  () => !!order.value && isBuyer.value && !!order.value.gzhQrcodeUrl && order.value.gzhBound !== true && !["completed", "closed"].includes(order.value.status),
);
const gzhSyncing = ref(false);
let gzhSilentSynced = false;

const getWxLoginCode = () => wxLoginCode().catch(() => "");

async function silentSyncGzh() {
  if (gzhSilentSynced || !order.value || !isBuyer.value || order.value.gzhBound === true) return;
  gzhSilentSynced = true;
  try {
    const code = await getWxLoginCode();
    if (!code) return;
    const res = await parcelApi.syncGzh(code, false, true);
    if (order.value && res.gzhBound) {
      order.value = { ...order.value, gzhBound: true };
      gzhModal.value = false;
    }
  } catch { /* silent background unionId sync */ }
}

async function confirmGzhFollowed() {
  if (gzhSyncing.value) return;
  gzhSyncing.value = true;
  try {
    const code = await getWxLoginCode();
    const res = await parcelApi.syncGzh(code || undefined, true, false);
    if (res.gzhBound) {
      if (order.value) order.value = { ...order.value, gzhBound: true };
      gzhModal.value = false;
      toast("已开启服务号进度提醒");
    } else if (!res.hasUnionId) {
      toast("暂未获取到微信身份标识，请稍后重试");
    } else {
      toast("暂未检测到关注记录，请先长按识别关注服务号");
    }
  } catch {
    toast("刷新状态失败，请稍后重试");
  } finally {
    gzhSyncing.value = false;
  }
}

onLoad((q) => {
  id = String(q?.id || "");
  justCreated = String(q?.justCreated || "") === "1";
});

const invalidateRead = () => { readVersion++; reading = undefined; };
const clearPhoto = () => {
  photoVersion++;
  selectedPhoto = "";
  activePhotoId.value = "";
  photoLoading.value = false;
  shownPhoto.value = "";
  lightboxOpen.value = false;
  lightboxUrls.value = [];
};
const canReadPhoto = (r: ParcelOrder | undefined, photo: string) =>
  !!photo &&
  !!r &&
  ([r.pickupScreenshot, r.pickupPhoto, r.deliveryPhoto].includes(photo) ||
    !!r.pickupScreenshots?.includes(photo) ||
    !!r.packages?.some((p) => p.screenshotId === photo) ||
    !!r.pickupPhotos?.some((p) => p.photoId === photo) ||
    !!r.surcharge?.photos?.includes(photo));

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
    if (order.value && (r.runnerId !== order.value.runnerId || r.status !== order.value.status)) {
      clearPhoto();
      form.value = null;
    } else if (selectedPhoto && !canReadPhoto(r, selectedPhoto)) {
      clearPhoto();
    }
    order.value = r;
    current.value = true;
    failed.value = false;
    void loadSurchargeProofs(r);
    if (justCreated && !gzhAutoPrompted && r.buyerId === session.user?.id && r.gzhQrcodeUrl && r.gzhBound !== true && !["pending_payment", "completed", "closed"].includes(r.status)) {
      gzhAutoPrompted = true;
      gzhModal.value = true;
    }
    if (r.buyerId === session.user?.id && r.gzhBound !== true && !["completed", "closed"].includes(r.status)) {
      void silentSyncGzh();
    }
  } catch {
    if (version === readVersion) { failed.value = true; current.value = false; clearPhoto(); }
  } finally {
    if (version === readVersion) { reading = undefined; loading.value = false; }
  }
}

const viewer = () => (session.user ? JSON.stringify([session.user.id, session.user.campusId, session.user.role]) : "");
const clearSurchargeProofs = () => {
  for (const k of Object.keys(surchargeProofUrls)) delete surchargeProofUrls[k];
};
watch(
  viewer,
  (next, previous) => {
    if (!previous && reading) return;
    invalidateRead(); clearPhoto(); clearSurchargeProofs(); order.value = undefined; current.value = false; form.value = null; entryVersion++; entry.value = undefined;
    if (visible && next) { void reload(true); void loadEntry(); }
  },
  { flush: "sync" },
);

async function loadEntry() {
  const version = ++entryVersion;
  try {
    const res = await parcelApi.entry(true);
    if (visible && version === entryVersion) entry.value = res;
  } catch {}
}

const isTerminalStatus = (status?: string) => status === "completed" || status === "closed";
// 仅在真正显示秒级倒计时（待支付 / 待接单）时才开 1 秒心跳；待取件阶段不再每秒重渲染 1600 行页面，改用单次超时定时器！
const needsSecondClock = (o?: ParcelOrder) =>
  !!o &&
  !isTerminalStatus(o.status) &&
  (o.status === "pending_payment" || o.status === "waiting");

function clearInterventionTimer() {
  if (interventionTimer !== undefined) {
    clearTimeout(interventionTimer);
    interventionTimer = undefined;
  }
}

function stopTimers() {
  if (clock !== undefined) {
    clearInterval(clock);
    clock = undefined;
  }
  if (poll !== undefined) {
    clearInterval(poll);
    poll = undefined;
  }
  clearInterventionTimer();
  if (surchargeSyncTimer !== undefined) {
    clearTimeout(surchargeSyncTimer);
    surchargeSyncTimer = undefined;
  }
}

function syncTimers() {
  if (!visible || (order.value && isTerminalStatus(order.value.status))) {
    stopTimers();
    return;
  }
  if (poll === undefined) {
    poll = setInterval(() => {
      if (!busy.value && !liveCamMode.value) void reload();
    }, 10000);
  }
  if (needsSecondClock(order.value)) {
    if (clock === undefined) {
      now.value = Date.now();
      clock = setInterval(() => { now.value = Date.now(); }, 1000);
    }
  } else if (clock !== undefined) {
    clearInterval(clock);
    clock = undefined;
  }
  clearInterventionTimer();
  const o = order.value;
  if (isBuyer.value && o?.status === "accepted" && !o.pickedAt && o.interventionAt) {
    const msLeft = new Date(o.interventionAt).getTime() - Date.now();
    if (msLeft > 0) {
      interventionTimer = setTimeout(() => {
        now.value = Date.now();
        interventionTimer = undefined;
      }, Math.min(msLeft + 250, 2147483000));
    } else {
      now.value = Date.now();
    }
  }
}

watch(() => `${order.value?.status || ""}:${order.value?.pickedAt || ""}:${order.value?.interventionAt || ""}`, syncTimers);

onShow(() => {
  const fromPicker = pickingSystemMedia;
  pickingSystemMedia = false;
  visible = true;
  void preloadPayTemplates();
  now.value = Date.now();
  // 从系统相册/相机返回时保留已渲染页面并静默刷新，不再整页白屏闪「正在核对订单…」
  void reload(!(fromPicker && current.value && !!order.value));
  void loadEntry();
  syncTimers();
});

function hide() {
  visible = false; entryVersion++; invalidateRead();
  if (!pickingSystemMedia) current.value = false;
  clearPhoto();
  stopTimers();
}
onHide(hide);
onUnload(() => {
  pickingSystemMedia = false;
  liveCamMode.value = "";
  if (detailCamBannerTimer !== undefined) {
    clearTimeout(detailCamBannerTimer);
    detailCamBannerTimer = undefined;
  }
  hide();
  clearSurchargeProofs();
  for (const p of surchargePhotos.value) removeTempFile(p);
  surchargePhotos.value = [];
  for (const p of detailTempFiles) removeTempFile(p);
  detailTempFiles.clear();
});

async function run(fn: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  const actingViewer = viewer();
  invalidateRead();
  clearPhoto();
  try { await fn(); } catch {} finally {
    if (visible && viewer() === actingViewer) { invalidateRead(); await reload(); }
    busy.value = false;
  }
}

async function action(a: OrderAction, data?: object) {
  await parcelApi.act(id, a, data);
  form.value = null;
}

async function confirmAction(a: OrderAction, title: string, text: string, data?: object) {
  if (!has(a) || busy.value || !(await ask(title, text))) return;
  await run(() => action(a, data));
}

async function pay() {
  requestSubscribeAuth();
  await run(async () => {
    const p = await parcelApi.pay(id);
    if (p.payment) {
      try { await payWechat(p.payment); } catch { toast("请在订单中查看支付进度"); }
    }
  });
}

async function openPackageScreenshot(photoId: string) {
  if (!visible || !current.value || !canReadPhoto(order.value, photoId)) return;
  try {
    const path = await downloadPhoto(id, photoId);
    if (visible && current.value) previewLocal(path);
  } catch {
    if (visible) toast("截图当前不可查看");
  }
}

onShareAppMessage(() => {
  const o = order.value;
  const campusId = session.user?.campusId;
  const qs = campusId ? `&campus=${encodeURIComponent(campusId)}` : "";
  if (o) {
    const route = `${o.stationName} → ${o.buildingName}`;
    const urgentTag = o.urgent || (o.tip || 0) > 0 ? "【加急】" : "";
    const countTag = (o.packageCount ?? 1) > 1 ? `共${o.packageCount}件` : sizeLabels[o.size];
    const title =
      o.status === "waiting"
        ? `${urgentTag}跑腿代拿：${route}（${countTag}）· 接单收益 ¥${money(o.reward)}`
        : `校园跑腿订单：${route}（${countTag}）`;
    return {
      title,
      imageUrl: pickParcelShareImage(),
      path:
        o.status === "waiting"
          ? `/pages/parcel/detail?id=${encodeURIComponent(id)}${qs}`
          : `/pages/parcel/hall${campusId ? `?campus=${encodeURIComponent(campusId)}` : ""}`,
    };
  }
  return {
    title: "校园跑腿服务 · 顺手带一件，轻松赚零花",
    imageUrl: pickParcelShareImage(),
    path: "/pages/parcel/hall",
  };
});

async function useShot(stage: "pickup" | "deliver", photo: string) {
  if (!has(stage) || busy.value) return;
  await run(() => action(stage, { photo }));
  if (order.value?.status === (stage === "pickup" ? "delivering" : "delivered")) {
    toast(stage === "pickup" ? "已取件，进入配送中" : "已送达，请输入 6 位收货码");
    uni.pageScrollTo({ scrollTop: 0, duration: 200 });
  }
}

async function usePickupPhotos(photos: PickupPhotoItem[]) {
  if (!has("pickup") || busy.value || !photos.length) return;
  await run(() => action("pickup", { photos }));
  if (order.value?.status === "delivering") {
    toast("已取件，进入配送中");
    uni.pageScrollTo({ scrollTop: 0, duration: 200 });
  }
}

async function showPhoto(photo: string) {
  if (!visible || !current.value || !canReadPhoto(order.value, photo)) return;
  const version = ++photoVersion;
  selectedPhoto = photo; activePhotoId.value = photo; photoLoading.value = true; shownPhoto.value = "";
  try {
    const path = await downloadPhoto(id, photo);
    if (visible && version === photoVersion && current.value && canReadPhoto(order.value, photo)) shownPhoto.value = path;
  } catch {
    if (visible && version === photoVersion) toast("照片当前不可查看");
  } finally {
    if (version === photoVersion) photoLoading.value = false;
  }
}

const previewLocal = (path?: string) => {
  if (!path) return;
  lightboxUrls.value = [path];
  lightboxIndex.value = 0;
  lightboxOpen.value = true;
};
const previewQr = (url?: string) => {
  if (url) uni.previewImage({ urls: [url], current: url });
};

function openCorrect() {
  if (!order.value) return;
  Object.assign(correction, {
    pickupCode: order.value.pickupCode || "",
    pickupName: order.value.pickupName || "",
    pickupPhone: order.value.pickupPhone || "",
    contactName: order.value.contactName || "",
    contactPhone: order.value.contactPhone || "",
  });
  correctionCodes.value = (order.value.packages || []).map((p) => p.code || "");
  correctionShot.value = "";
  form.value = "correct";
}

function onCorrectionCodeInput(index: number, e: unknown) {
  const detail = (e as { detail?: { value?: string }; target?: { value?: string } })?.detail;
  const raw = detail?.value ?? (e as { target?: { value?: string } })?.target?.value ?? "";
  correctionCodes.value[index] = String(raw).trim();
}
function onCorrectionFieldUpdate(key: keyof typeof correction, value: string) {
  correction[key] = value;
}

async function correct() {
  const multi = hasMultiPackages.value;
  if (multi) {
    if (correctionCodes.value.some((c) => !c.trim())) {
      toast("请填写全部包裹的取件码");
      return;
    }
  } else if (!correction.pickupCode.trim()) {
    toast("请检查取件码、联系人和手机号");
    return;
  }
  if (!correction.contactName.trim() || !/^1\d{10}$/.test(correction.contactPhone) || (correction.pickupPhone && !/^1\d{10}$/.test(correction.pickupPhone))) {
    toast("请检查取件码、联系人和手机号");
    return;
  }
  let uploadedShot: string | undefined;
  await run(async () => {
    let shot: string | undefined;
    if (correctionShot.value) {
      if (!correctionUploadedId && correctionUploadTask) {
        const pre = await correctionUploadTask;
        if (pre) correctionUploadedId = pre;
      }
      shot = correctionUploadedId || (await uploadParcelPhoto(id, correctionShot.value, "screenshot"));
    }
    const changes: Record<string, unknown> = Object.fromEntries(
      Object.entries(correction).filter(([k, v]) => (!multi || k !== "pickupCode") && v.trim() && v !== order.value?.[k as keyof typeof correction]),
    );
    if (multi && order.value?.packages) {
      const trimmed = correctionCodes.value.map((c) => c.trim());
      const changed = trimmed.some((c, i) => c !== (order.value?.packages?.[i]?.code || ""));
      if (changed) changes.packageCodes = trimmed;
    }
    if (!Object.keys(changes).length && !shot) { toast("请先修改需要补正的资料"); return; }
    await action("correct", { ...changes, ...(shot ? { pickupScreenshot: shot } : {}) });
    uploadedShot = shot;
    correctionShot.value = "";
    toast("取件资料已补正");
  });
  if (uploadedShot && visible && current.value) void showPhoto(uploadedShot);
}

const call = (phone?: string) => { if (phone) uni.makePhoneCall({ phoneNumber: phone }); };
const serviceContact = computed(() => ({
  phone: order.value?.servicePhone || "",
  qrcode: order.value?.serviceQrcode || "",
  kfUrl: order.value?.serviceKfUrl || "",
  corpId: order.value?.serviceKfCorpId || "",
}));
const contactService = () => (order.value?.servicePhone ? call(order.value.servicePhone) : (wechatModal.value = true));
const openCampusWechat = () => { wechatModal.value = true; };

const refundStates: Record<string, string> = {
  requested: "退款已提交（预计1~3分钟原路退回）",
  pending: "退款待处理",
  processing: "退款处理中（预计1~3分钟原路退回）",
  succeeded: "已原路退款",
  failed: "退款待核对",
  unknown: "退款查询中",
};
const eventNames: Record<string, string> = {
  created: "已提交订单", accept: "跑腿员已接单", paid: "服务费支付成功", pickup: "已拍照取件", deliver: "已送达待确认",
  confirm: "收货人确认签收", verify: "收货码已核验", correct: "取件资料已补正", closed: "订单已关闭",
  release: "跑腿员已退回抢单大厅",
  "pickup-timeout-release": "取件超时已自动退回大厅",
  "buyer-timeout-release": "超时未取件，下单人已强制退回大厅",
  "auto-assign": "大厅等待超时，已由校区专职跑腿员接单",
  "admin-assign": "管理员已指派专职跑腿员",
  "room-downgrade-suggest": "楼上运力不足，已提示切换送到楼下并自动退差额",
  "downgrade-downstairs": "已切换为送到楼下并自动退还差额",
  "surcharge-request": "跑腿员反馈规格不符，发起加价申请",
  "surcharge-paid": "消费者已同意并补付规格差价",
  "surcharge-reject": "消费者拒绝加价申请",
  "surcharge-cancel": "跑腿员已撤回加价申请",
  report: "问题已提交运营", refund: "运营已核定退款", "admin-confirm": "校区运营已核实收货", "auto-confirm": "满24小时自动确认收货",
};

let correctionUploadedId = "";
let correctionUploadTask: Promise<string | null> | null = null;
let reportUploadedId = "";
let reportUploadTask: Promise<string | null> | null = null;

function preuploadDetailShot(kind: "correct" | "report", path: string) {
  if (!path || !id) return;
  const stage = kind === "correct" ? "screenshot" : "exception";
  if (kind === "correct") {
    correctionUploadedId = "";
    const task = uploadParcelPhoto(id, path, stage)
      .then((pid) => {
        if (correctionShot.value === path) {
          correctionUploadedId = pid;
          return pid;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        if (correctionUploadTask === task) correctionUploadTask = null;
      });
    correctionUploadTask = task;
  } else {
    reportUploadedId = "";
    const task = uploadParcelPhoto(id, path, stage)
      .then((pid) => {
        if (reportShot.value === path) {
          reportUploadedId = pid;
          return pid;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        if (reportUploadTask === task) reportUploadTask = null;
      });
    reportUploadTask = task;
  }
}

function openReport() {
  if (!has("report")) return contactService();
  reason.value = "";
  reportShot.value = "";
  reportUploadedId = "";
  reportUploadTask = null;
  form.value = "report";
}

async function pickFromSystem(source: boolean | "album") {
  pickingSystemMedia = true;
  try {
    return await choosePhoto(source);
  } finally {
    setTimeout(() => { pickingSystemMedia = false; }, 400);
  }
}

function flashDetailCamBanner(msg: string) {
  if (detailCamBannerTimer !== undefined) {
    clearTimeout(detailCamBannerTimer);
    detailCamBannerTimer = undefined;
  }
  detailCamBanner.value = msg;
  detailCamBannerTimer = setTimeout(() => {
    detailCamBanner.value = "";
    detailCamBannerTimer = undefined;
  }, 1600);
}

function closeDetailCam() {
  liveCamMode.value = "";
  detailCamBanner.value = "";
}

async function pick(kind: "correct" | "report") {
  if (kind === "report" && supportsLiveCam) {
    detailCamBanner.value = "";
    liveCamMode.value = "report";
    return;
  }
  let source: boolean | "album" = false;
  if (kind === "correct" && supportsLiveCam && typeof uni.showActionSheet === "function") {
    const choice = await new Promise<number>((resolve) => {
      uni.showActionSheet({
        itemList: ["从相册选择截图", "现场拍照（不存相册）"],
        success: (r) => resolve(r.tapIndex),
        fail: () => resolve(-1),
      });
    });
    if (choice === -1) return;
    if (choice === 1) {
      detailCamBanner.value = "";
      liveCamMode.value = "correct";
      return;
    }
    source = "album";
  }
  try {
    const s = await pickFromSystem(source);
    if (!s) return;
    if (kind === "correct") correctionShot.value = s;
    else reportShot.value = s;
    preuploadDetailShot(kind, s);
  } catch {}
}

async function pickReportFromSystem() {
  liveCamMode.value = "";
  try {
    const s = await pickFromSystem(false);
    if (!s) return;
    reportShot.value = s;
    preuploadDetailShot("report", s);
  } catch {}
}

async function pickCorrectFromSystem() {
  liveCamMode.value = "";
  try {
    const s = await pickFromSystem(false);
    if (!s) return;
    correctionShot.value = s;
    preuploadDetailShot("correct", s);
  } catch {}
}

async function report() {
  if (!reason.value.trim()) { toast("请填写具体情况"); return; }
  await run(async () => {
    let photo: string | undefined;
    if (reportShot.value) {
      if (!reportUploadedId && reportUploadTask) {
        const pre = await reportUploadTask;
        if (pre) reportUploadedId = pre;
      }
      photo = reportUploadedId || (await uploadParcelPhoto(id, reportShot.value, "exception"));
    }
    await action("report", { reason: reason.value.trim(), ...(photo ? { photo } : {}) });
    reportShot.value = "";
    reportUploadedId = "";
    toast("已提交校区运营");
  });
}

async function verify() {
  if (!code.value.trim()) { toast("请填写 6 位收货码"); return; }
  if (!has("verify") || busy.value) return;
  await run(() => action("verify", { code: code.value.trim() }));
  if (order.value?.status === "completed") {
    code.value = "";
    toast("核验成功，订单已完成");
    uni.pageScrollTo({ scrollTop: 0, duration: 200 });
  }
}

async function downgradeToDownstairs() {
  const o = order.value;
  if (!o || !has("downgrade-downstairs") || busy.value) return;
  const diff = o.downgradeRefundPreview ?? 0;
  const ok = await ask(
    "切换为送到楼下",
    diff > 0
      ? `确认将本单从「送到寝室」切换为「送到楼下」吗？切换后系统将自动原路退还差额 ¥${money(diff)}，并继续留在抢单大厅等待接单。`
      : "确认将本单从「送到寝室」切换为「送到楼下」吗？切换后更易被接单。",
    "确认切换",
  );
  if (!ok) return;
  await run(async () => {
    await action("downgrade-downstairs");
    toast(diff > 0 ? `已切换送到楼下，差额 ¥${money(diff)} 自动原路退回` : "已切换送到楼下");
  });
}

async function keepRoomDelivery() {
  if (!has("keep-room") || busy.value) return;
  await run(async () => {
    await action("keep-room");
    toast("将继续为你等待送到寝室");
  });
}

const surchargeOriginalPackages = computed(() => {
  const o = order.value;
  if (!o) return [] as Array<{ size: ParcelSize; code: string; fee: number }>;
  if (o.packages?.length) {
    return o.packages.map((p) => ({ size: p.size, code: p.code || "", fee: p.fee ?? 0 }));
  }
  return [{ size: o.size, code: o.pickupCode || "", fee: o.fee }];
});

const surchargeExtraFen = computed(() => {
  const raw = Number(surchargeExtraYuan.value);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.round(raw * 100);
});

const surchargePreviewDiff = computed(() => {
  const o = order.value;
  if (!o || !o.modePrices) return surchargeExtraFen.value;
  const nextBase = surchargeOriginalPackages.value.reduce((sum, pkg, idx) => {
    const nextSize = surchargeSizes.value[idx] || pkg.size;
    return sum + (o.modePrices?.[nextSize] ?? pkg.fee);
  }, 0);
  return Math.max(0, nextBase + surchargeExtraFen.value - o.fee);
});

const surchargeUploadedIds = reactive<Record<string, string>>({});
const surchargePhotoState = reactive<Record<string, "" | "uploading" | "done" | "error">>({});
const surchargeUploadTasks = new Map<string, Promise<string | null>>();

function clearSurchargeDraftUploads() {
  surchargeUploadTasks.clear();
  for (const k of Object.keys(surchargeUploadedIds)) delete surchargeUploadedIds[k];
  for (const k of Object.keys(surchargePhotoState)) delete surchargePhotoState[k];
}

function preuploadSurchargePhoto(path: string) {
  if (!path || !id) return;
  surchargePhotoState[path] = "uploading";
  const task = uploadParcelPhoto(id, path, "surcharge")
    .then((pid) => {
      if (surchargePhotos.value.includes(path)) {
        surchargeUploadedIds[path] = pid;
        surchargePhotoState[path] = "done";
        return pid;
      }
      return null;
    })
    .catch(() => {
      if (surchargePhotos.value.includes(path)) {
        surchargePhotoState[path] = "error";
      }
      return null;
    })
    .finally(() => {
      if (surchargeUploadTasks.get(path) === task) surchargeUploadTasks.delete(path);
    });
  surchargeUploadTasks.set(path, task);
}

function openSurchargeSheet() {
  if (!has("request-surcharge") || busy.value) return;
  surchargeSizes.value = surchargeOriginalPackages.value.map((p) => p.size);
  surchargeExtraYuan.value = "";
  surchargeReason.value = "";
  for (const p of surchargePhotos.value) removeTempFile(p);
  surchargePhotos.value = [];
  clearSurchargeDraftUploads();
  surchargeOpen.value = true;
}

async function addSurchargePhotoFromSystem() {
  liveCamMode.value = "";
  if (surchargePhotos.value.length >= 3) return;
  try {
    const path = await pickFromSystem(true);
    if (path && surchargePhotos.value.length < 3) {
      surchargePhotos.value.push(path);
      preuploadSurchargePhoto(path);
    }
  } catch {}
}

function addSurchargePhoto() {
  if (busy.value || surchargeUploading.value || surchargePhotos.value.length >= 3) return;
  if (supportsLiveCam) {
    detailCamBanner.value = "";
    liveCamMode.value = "surcharge";
    return;
  }
  void addSurchargePhotoFromSystem();
}

function onDetailCamCaptured(path: string) {
  if (!path) return;
  if (liveCamMode.value === "report") {
    detailTempFiles.add(path);
    reportShot.value = path;
    preuploadDetailShot("report", path);
    closeDetailCam();
    return;
  }
  if (liveCamMode.value === "correct") {
    detailTempFiles.add(path);
    correctionShot.value = path;
    preuploadDetailShot("correct", path);
    closeDetailCam();
    return;
  }
  if (liveCamMode.value === "surcharge") {
    if (surchargePhotos.value.length < 3) {
      surchargePhotos.value.push(path);
      preuploadSurchargePhoto(path);
    }
    // 加价证明支持同一相机界面连拍 1~3 张，拍满 3 张自动退出，避免反复开关重建原生 <camera>
    if (surchargePhotos.value.length >= 3) {
      closeDetailCam();
    } else {
      flashDetailCamBanner(`✓ 已拍 ${surchargePhotos.value.length}/3 张，可继续拍摄或点右下角完成`);
    }
  }
}

function onDetailCamFallback() {
  if (liveCamMode.value === "report") {
    void pickReportFromSystem();
    return;
  }
  if (liveCamMode.value === "correct") {
    void pickCorrectFromSystem();
    return;
  }
  void addSurchargePhotoFromSystem();
}

const detailCamTitle = computed(() =>
  liveCamMode.value === "report"
    ? "拍摄现场凭证"
    : liveCamMode.value === "correct"
      ? "拍摄补正取件凭证"
      : `拍摄规格证明（${surchargePhotos.value.length}/3）`,
);
const detailCamHint = computed(() =>
  liveCamMode.value === "report"
    ? "拍清包裹异常或现场情况，便于校区运营快速处理"
    : liveCamMode.value === "correct"
      ? "拍清最新取件码或短信凭证，便于跑腿员核对取件"
      : "拍清包裹实际大小/超重情况，方便消费者核实同意",
);
const detailCamDoneLabel = computed(() =>
  liveCamMode.value === "surcharge" && surchargePhotos.value.length > 0
    ? `完成(${surchargePhotos.value.length})`
    : "",
);
const detailCamFallbackLabel = computed(() =>
  liveCamMode.value === "report" || liveCamMode.value === "correct" ? "相册/相机" : "系统相机",
);

function removeSurchargePhoto(idx: number) {
  const removed = surchargePhotos.value.splice(idx, 1)[0];
  if (removed) {
    delete surchargeUploadedIds[removed];
    delete surchargePhotoState[removed];
    surchargeUploadTasks.delete(removed);
    removeTempFile(removed);
  }
}

function previewSurchargeDraft(idx: number) {
  if (!surchargePhotos.value.length) return;
  lightboxUrls.value = [...surchargePhotos.value];
  lightboxIndex.value = idx;
  lightboxOpen.value = true;
}

async function loadSurchargeProofs(o?: ParcelOrder) {
  const pids = o?.surcharge?.photos || [];
  if (!pids.length) return;
  for (const pid of pids) {
    if (surchargeProofUrls[pid]) continue;
    try {
      const localPath = await downloadPhoto(id, pid);
      if (visible && order.value?.surcharge?.photos?.includes(pid)) {
        surchargeProofUrls[pid] = localPath;
      }
    } catch {
      /* best effort thumbnail load */
    }
  }
}

function previewSurchargeProof(pid: string) {
  const pids = order.value?.surcharge?.photos || [];
  const loaded = pids.map((k) => surchargeProofUrls[k]).filter((u): u is string => !!u);
  if (!loaded.length) {
    void loadSurchargeProofs(order.value);
    return;
  }
  const clicked = surchargeProofUrls[pid];
  lightboxUrls.value = loaded;
  lightboxIndex.value = clicked ? Math.max(0, loaded.indexOf(clicked)) : 0;
  lightboxOpen.value = true;
}

function setSurchargeSize(idx: number, nextSize: ParcelSize) {
  const orig = surchargeOriginalPackages.value[idx]?.size || "small";
  if (SIZE_ORDER[nextSize] < SIZE_ORDER[orig]) return;
  surchargeSizes.value[idx] = nextSize;
}

async function submitSurcharge() {
  if (busy.value || surchargeUploading.value || !has("request-surcharge")) return;
  if (surchargePreviewDiff.value <= 0) {
    toast("请选择更高的实际规格或加价金额");
    return;
  }
  if (surchargeExtraFen.value > 0 && !surchargeReason.value.trim()) {
    toast("选择额外加价请填写具体原因（如超重/超大件）");
    return;
  }
  await run(async () => {
    const uploadedIds: string[] = [];
    if (surchargePhotos.value.length) {
      surchargeUploading.value = true;
      try {
        for (const localPath of surchargePhotos.value) {
          let pid = surchargeUploadedIds[localPath];
          if (!pid) {
            const pending = surchargeUploadTasks.get(localPath);
            if (pending) {
              const pre = await pending;
              if (pre) pid = pre;
            }
          }
          if (!pid) {
            surchargePhotoState[localPath] = "uploading";
            pid = await uploadParcelPhoto(id, localPath, "surcharge");
            surchargeUploadedIds[localPath] = pid;
            surchargePhotoState[localPath] = "done";
          }
          uploadedIds.push(pid);
        }
      } catch (e) {
        toast((e as Error)?.message || "证明照片上传失败，请重试");
        return;
      } finally {
        surchargeUploading.value = false;
      }
    }
    await action("request-surcharge", {
      targetSizes: surchargeSizes.value,
      ...(surchargeExtraFen.value > 0 ? { extraAmount: surchargeExtraFen.value } : {}),
      ...(surchargeReason.value.trim() ? { reason: surchargeReason.value.trim() } : {}),
      ...(uploadedIds.length ? { photos: uploadedIds } : {}),
    });
    for (const p of surchargePhotos.value) removeTempFile(p);
    surchargePhotos.value = [];
    clearSurchargeDraftUploads();
    surchargeOpen.value = false;
    toast("已发起加价申请，等待消费者确认支付");
  });
}

async function cancelSurcharge() {
  if (!has("cancel-surcharge") || busy.value) return;
  if (!(await ask("撤回加价申请", "确定撤回本次规格加价申请吗？撤回后可按原规格继续取件。", "确认撤回"))) return;
  await run(async () => {
    await action("cancel-surcharge");
    toast("已撤回加价申请");
  });
}

const isSurchargeConfirming = computed(
  () =>
    !!surchargeConfirmingId.value &&
    order.value?.surcharge?.status === "pending" &&
    order.value?.surcharge?.id === surchargeConfirmingId.value,
);

/** 强制从后端拉最新订单（不复用旧 reading 缓存，不受支付弹窗 onHide 瞬间 visible=false 阻塞）。 */
async function fetchOrderFresh() {
  try {
    await session.ensureLogin();
    const r = await parcelApi.order(id, true);
    order.value = r;
    current.value = true;
    failed.value = false;
    void loadSurchargeProofs(r);
    if (surchargeConfirmingId.value && r.surcharge?.status !== "pending") {
      surchargeConfirmingId.value = "";
      if (surchargeSyncTimer !== undefined) {
        clearTimeout(surchargeSyncTimer);
        surchargeSyncTimer = undefined;
      }
      if (r.surcharge?.status === "paid") {
        toast("差额已支付，跑腿员将马上取件配送");
      }
    }
    return r;
  } catch {
    return undefined;
  }
}

function startSurchargeConfirmPoll(scId: string) {
  surchargeConfirmingId.value = scId;
  const delays = [300, 700, 1200, 1800, 2500, 3000, 3000];
  let step = 0;
  const tick = async () => {
    if (surchargeConfirmingId.value !== scId) return;
    const fresh = await fetchOrderFresh();
    if (!fresh || fresh.surcharge?.status !== "pending" || surchargeConfirmingId.value !== scId) return;
    if (step < delays.length) {
      const wait = delays[step++]!;
      surchargeSyncTimer = setTimeout(() => { void tick(); }, wait);
    }
  };
  if (surchargeSyncTimer !== undefined) clearTimeout(surchargeSyncTimer);
  surchargeSyncTimer = setTimeout(() => { void tick(); }, delays[step++]!);
}

async function manualRefreshSurcharge() {
  if (surchargeRefreshing.value) return;
  surchargeRefreshing.value = true;
  try {
    const fresh = await fetchOrderFresh();
    if (fresh?.surcharge?.status === "pending") {
      toast("微信入账确认中，请几秒后再看");
    }
  } finally {
    surchargeRefreshing.value = false;
  }
}

async function agreeAndPaySurcharge() {
  const sc = order.value?.surcharge;
  if (!sc || !has("pay-surcharge") || busy.value) return;
  await run(async () => {
    const res = await parcelApi.paySurcharge(id);
    if (res.payment) {
      try {
        await payWechat(res.payment);
      } catch {
        toast("未完成支付，可稍后再次点击补付差额");
        return;
      }
    }
    // 支付完成立即进入「等待状态更新」过渡态，隐藏支付/拒绝按钮防歧义，并后台持续主动同步
    surchargeConfirmingId.value = sc.id;
    const fresh = await fetchOrderFresh();
    if (fresh?.surcharge?.status === "pending") {
      startSurchargeConfirmPoll(sc.id);
    }
  });
}

async function rejectSurcharge() {
  if (!has("reject-surcharge") || busy.value) return;
  if (!(await ask("拒绝本次加价", "拒绝后本次加价申请将取消，跑腿员可选择按原规格继续取件或将订单退回大厅。", "确认拒绝"))) return;
  await run(async () => {
    await action("reject-surcharge");
    toast("已拒绝加价申请");
  });
}
</script>
<template>
  <view class="page parcel-page parcel-page--hero">
    <view v-if="loading && !current" class="parcel-body" style="padding-top: 40rpx"><view class="parcel-card parcel-empty"><text class="parcel-sub">正在核对订单…</text></view></view>
    <view v-if="failed" class="parcel-body" style="padding-top: 40rpx">
      <view class="parcel-card parcel-empty">
        <view class="parcel-empty__badge">!</view>
        <text class="parcel-empty__title">该跑腿订单暂不可查看</text>
        <text class="parcel-sub">可能已被其他同学抢走、已关闭或网络异常</text>
        <view class="parcel-actions" style="margin-top: 20rpx; width: 100%">
          <button class="parcel-secondary" @tap="reload(true)">点击重试</button>
          <button class="primary-btn" @tap="visit('hall')">去抢单大厅</button>
        </view>
      </view>
    </view>

    <view v-if="order" v-show="current && !failed">
      <view class="p-hero detail-hero">
        <view class="p-hero__glow" />
        <view class="p-hero__top">
          <view>
            <text class="p-hero__title">{{ visibleStatus }}</text>
            <text v-if="order.status === 'accepted' && order.pickupBy" class="p-hero__sub">取件截止 {{ timeText(order.pickupBy) }}</text>
            <text v-else-if="order.status === 'delivered'" class="p-hero__sub">请在实际收到包裹后确认收货（满 24 小时无异议将自动确认）</text>
            <text v-else class="p-hero__sub">提交时间 {{ timeText(order.createdAt) }}</text>
          </view>
          <view
            class="detail-mode-square"
            :class="order.mode === 'room' ? 'detail-mode-square--room' : 'detail-mode-square--downstairs'"
          >
            <text class="detail-mode-square__top">送到</text>
            <text class="detail-mode-square__bottom">{{ order.mode === "room" ? "寝室" : "楼下" }}</text>
          </view>
        </view>
        <view v-if="(order.status === 'waiting' && order.acceptBy) || (order.status === 'pending_payment' && order.payBy)" class="detail-timer-bar">
          <view class="detail-timer">
            <text class="detail-timer__num">{{ order.status === "waiting" ? remaining(order.acceptBy!, now) : remaining(order.payBy!, now) }}</text>
            <text class="detail-timer__label">{{ order.status === "waiting" ? "剩余接单时间" : "剩余支付时间" }}</text>
          </view>
          <button v-if="order.status === 'waiting' && canOrderAgain" class="detail-hero-btn" @tap="orderAgain">再下一单</button>
        </view>
      </view>

      <view class="parcel-body p-hero-overlap">
        <view v-if="order.refunds?.length || order.issueStatus || order.adminReply || (order.status === 'closed' && isBuyer && order.discount > 0)" class="detail-alerts">
          <text v-for="(r, i) in order.refunds" :key="i" class="detail-alert">{{ refundStates[r.status] || "退款核对中" }} · ¥{{ money(r.amount) }}</text>
          <text v-if="order.status === 'closed' && isBuyer && order.discount > 0 && !order.refunds?.length" class="detail-alert">订单已关闭 · 有效跑腿券已自动退回账户</text>
          <text v-if="order.issueStatus" class="detail-alert">订单问题 · {{ order.issueStatus === "resolved" ? "已处理" : "校区跟进中" }}{{ order.issueReason ? `（${order.issueReason}）` : "" }}</text>
          <text v-if="order.adminReply?.note" class="detail-alert detail-alert--reply">{{ order.status === "closed" ? "关单说明" : "客服处理回复" }}：{{ order.adminReply.note }}</text>
        </view>

        <view class="parcel-card flow-card">
          <view class="flow-card__head">
            <text class="flow-card__title">{{ isRunnerActive ? "配送任务步骤" : "订单进度" }}</text>
            <text v-if="!isRunnerActive" class="flow-card__badge" :class="{ 'is-done': order.status === 'completed', 'is-closed': order.status === 'closed' }">
              {{ visibleStatus }}
            </text>
          </view>
          <view class="flow-steps">
            <view v-for="(step, idx) in flowSteps" :key="step.key" class="flow-step" :class="`is-${step.state}`">
              <view class="flow-step__track">
                <view class="flow-step__line" :class="{ 'is-hidden': idx === 0, 'is-filled': step.state !== 'todo' }" />
                <view class="flow-step__dot">
                  <text v-if="step.state === 'done'" class="flow-step__check">✓</text>
                  <view v-else-if="step.state === 'current'" class="flow-step__pulse" />
                </view>
                <view class="flow-step__line" :class="{ 'is-hidden': idx === flowSteps.length - 1, 'is-filled': step.state === 'done' }" />
              </view>
              <text class="flow-step__label">{{ step.label }}</text>
            </view>
          </view>
          <text v-if="flowHint" class="flow-card__hint">{{ flowHint }}</text>
        </view>

        <!-- 下单人专属：送到寝室超时/退回大厅时提示切换送到楼下并自动退差额 -->
        <view
          v-if="isBuyer && order.status === 'waiting' && order.mode === 'room' && order.roomDowngradeSuggested"
          class="parcel-card action-alert-card"
        >
          <text class="action-alert__kicker">运力不足提醒</text>
          <text class="action-alert__title">送到寝室暂无人接单，是否切换为送到楼下？</text>
          <text class="action-alert__sub">
            {{
              (order.downgradeRefundPreview ?? 0) > 0
                ? `当前楼上运力不足，切换为送到楼下后更易被抢单，系统将自动原路退还差额 ¥${money(order.downgradeRefundPreview!)}。`
                : "当前楼上运力不足，切换为送到楼下后更易被顺路同学接单。"
            }}
          </text>
          <view class="action-alert__ops">
            <button class="action-alert__primary" :disabled="busy" @tap="downgradeToDownstairs">
              {{
                (order.downgradeRefundPreview ?? 0) > 0
                  ? `切换送到楼下（退 ¥${money(order.downgradeRefundPreview!)}）`
                  : "切换送到楼下"
              }}
            </button>
            <button v-if="has('keep-room')" class="action-alert__secondary" :disabled="busy" @tap="keepRoomDelivery">
              继续等送到寝室
            </button>
          </view>
        </view>
        <view
          v-else-if="isBuyer && order.status === 'waiting' && order.mode === 'room' && has('downgrade-downstairs')"
          class="downgrade-inline-bar"
          @tap="downgradeToDownstairs"
        >
          <text class="downgrade-inline__text">
            {{
              (order.downgradeRefundPreview ?? 0) > 0
                ? `等待较久？可切换为送到楼下并自动退差额 ¥${money(order.downgradeRefundPreview!)}`
                : "等待较久？可切换为送到楼下更快接单"
            }}
          </text>
          <text class="downgrade-inline__link">去切换 ›</text>
        </view>

        <!-- 下单人专属：跑腿员发起规格不符加价申请 → 同意并支付差额后方可进入配送 -->
        <view
          v-if="isBuyer && order.status === 'accepted' && order.surcharge?.status === 'pending'"
          class="parcel-card action-alert-card"
          :class="{ 'action-alert-card--syncing': isSurchargeConfirming }"
        >
          <template v-if="isSurchargeConfirming">
            <text class="action-alert__kicker action-alert__kicker--syncing">支付状态同步中</text>
            <text class="action-alert__title">差额 ¥{{ money(order.surcharge.amount) }} 已支付，等待状态更新…</text>
            <text class="action-alert__sub">
              系统正在自动确认微信入账结果，无需重复支付。确认完成后跑腿员将立即取件配送。
            </text>
            <view class="action-alert__ops">
              <button class="action-alert__secondary" :disabled="surchargeRefreshing" @tap="manualRefreshSurcharge">
                {{ surchargeRefreshing ? "正在刷新状态…" : "立即刷新状态" }}
              </button>
            </view>
          </template>
          <template v-else>
            <text class="action-alert__kicker">规格补差价申请</text>
            <text class="action-alert__title">
              跑腿员核实货物规格不符，需补付差额 ¥{{ money(order.surcharge.amount) }}
            </text>
            <text class="action-alert__sub">
              {{
                order.surcharge.oldSize === order.surcharge.newSize
                  ? `原选：${sizeLabels[order.surcharge.oldSize]}（超重/超大加价）`
                  : `原选：${sizeLabels[order.surcharge.oldSize]} → 实际核实：${sizeLabels[order.surcharge.newSize]}`
              }}{{ order.surcharge.reason ? `（说明：${order.surcharge.reason}）` : "" }}。同意并支付差额后，跑腿员将立刻取件配送。
            </text>
            <view v-if="order.surcharge.photos?.length" class="surcharge-proofs">
              <text class="surcharge-proofs__label">现场证明照片（点击放大核对）</text>
              <view class="surcharge-proofs__grid">
                <view
                  v-for="(pid, idx) in order.surcharge.photos"
                  :key="pid"
                  class="surcharge-proofs__item"
                  @tap="previewSurchargeProof(pid)"
                >
                  <image
                    v-if="surchargeProofUrls[pid]"
                    class="surcharge-proofs__img"
                    :src="surchargeProofUrls[pid]"
                    mode="aspectFill"
                  />
                  <view v-else class="surcharge-proofs__loading">
                    <text>加载中…</text>
                  </view>
                  <text class="surcharge-proofs__zoom">图{{ idx + 1 }}</text>
                </view>
              </view>
            </view>
            <view class="action-alert__ops">
              <button class="action-alert__primary" :disabled="busy" @tap="agreeAndPaySurcharge">
                同意并支付 ¥{{ money(order.surcharge.amount) }}
              </button>
              <button class="action-alert__secondary" :disabled="busy" @tap="rejectSurcharge">
                拒绝加价
              </button>
            </view>
          </template>
        </view>

        <!-- 跑腿员专属：分享订单横幅（位于配送任务步骤下方） -->
        <view v-if="isRunner && order.status !== 'closed'" class="parcel-card share-banner">
          <view class="share-banner__copy">
            <text class="share-banner__title">分享给同学一起顺路带</text>
            <text class="share-banner__sub">发到群里，附近的人下单先派给你</text>
          </view>
          <button class="share-banner__btn" open-type="share">分享订单</button>
        </view>

        <!-- 跑腿员专属：当前步骤置顶任务卡（不用 && current 避免相机 onHide 销毁组件丢照片！） -->
        <ParcelRunnerTaskCard
          v-if="isRunnerActive"
          :order="order"
          :order-id="id"
          :has-multi-packages="hasMultiPackages"
          :show-different-pickup="showDifferentPickup"
          :drop-address="dropAddress"
          :top-screenshot-proof-buttons="topScreenshotProofButtons"
          :active-photo-id="activePhotoId"
          :shown-photo="shownPhoto"
          :can-pickup="has('pickup')"
          :can-deliver="has('deliver')"
          :can-request-surcharge="has('request-surcharge')"
          :can-cancel-surcharge="has('cancel-surcharge')"
          :busy="busy"
          :current="current"
          v-model:verify-code="code"
          @call="call"
          @show-photo="showPhoto"
          @preview-local="previewLocal"
          @pickup-shot="useShot('pickup', $event)"
          @pickup-photos="usePickupPhotos"
          @deliver-shot="useShot('deliver', $event)"
          @view-screenshot="openPackageScreenshot"
          @exception="openReport"
          @open-surcharge="openSurchargeSheet"
          @cancel-surcharge="cancelSurcharge"
          @verify="verify"
        />

        <!-- 下单人专属：6 位收货码凭证卡、服务号引导、超时干预与接单人信息 -->
        <ParcelBuyerReceiptCard
          :order="order"
          :is-buyer="isBuyer"
          :can-confirm="has('confirm')"
          :busy="busy"
          :show-gzh-guide="showGzhGuide"
          :is-pickup-overdue="isPickupOverdueForBuyer"
          :buyer-intervention-mins="buyerInterventionMins"
          @copy-receipt-code="copyReceiptCode"
          @confirm-action="confirmAction"
          @open-gzh="gzhModal = true"
          @call="call"
        >
          <template #after-receipt>
            <!-- 下单人专属：分享订单卡片（紧跟收货凭证下方，按状态动态文案） -->
            <view v-if="isBuyer && buyerShareHint" class="parcel-card share-banner">
              <view class="share-banner__copy">
                <text class="share-banner__title">分享订单到微信群</text>
                <text class="share-banner__sub">{{ buyerShareHint }}</text>
              </view>
              <button class="share-banner__btn" open-type="share">分享订单</button>
            </view>
          </template>
        </ParcelBuyerReceiptCard>

        <view class="parcel-card">
          <view class="detail-route">
            <view class="detail-stop">
              <view class="detail-stop__rail"><view class="detail-stop__dot detail-stop__dot--pick" /><view class="detail-stop__line" /></view>
              <view class="detail-stop__content"><text class="detail-stop__label detail-stop__label--pick">取件驿站</text><text class="detail-stop__name">{{ order.stationName }}</text></view>
            </view>
            <view class="detail-stop">
              <view class="detail-stop__rail"><view class="detail-stop__dot detail-stop__dot--drop" /></view>
              <view class="detail-stop__content">
                <text class="detail-stop__label detail-stop__label--drop">{{ order.mode === "downstairs" ? "送达楼下" : "送达寝室" }}</text>
                <text class="detail-stop__name">{{ dropAddress }}</text>
              </view>
            </view>
          </view>
          <view class="parcel-row"><text class="p-label">包裹规格</text><text class="p-val">{{ packageSummaryText }}</text></view>
          <view v-if="order.remark" class="parcel-row detail-remark-row">
            <text class="p-label">订单备注</text>
            <text class="p-val detail-remark-val">{{ order.remark }}</text>
          </view>
          <template v-if="order.packageSpecs && order.packageSpecs.length > 1">
            <view class="parcel-row">
              <text class="p-label">逐件费用</text>
              <text class="p-val">{{ order.packageSpecs.map((p, i) => `#${i + 1}${sizeLabels[p.size]}¥${money(p.fee)}`).join(" · ") }}</text>
            </view>
          </template>
          <view v-if="isRunner && !isRunnerActive && order.contactMask" class="parcel-row"><text class="p-label">收货人</text><text class="p-val">{{ order.contactMask }}（已隐私保护）</text></view>
          <template v-if="isBuyer">
            <view class="parcel-row"><text class="p-label">基础服务费</text><text class="p-val">¥{{ money(order.fee) }}</text></view>
            <view v-if="(order.tip || 0) > 0" class="parcel-row"><text class="p-label">加急配送费</text><text class="p-val">+¥{{ money(order.tip) }}</text></view>
            <view v-if="order.discount" class="parcel-row"><text class="p-label">跑腿券抵扣</text><text class="p-money">−¥{{ money(order.discount) }}</text></view>
            <view class="parcel-row"><text class="p-label">{{ order.status === "pending_payment" ? "应付金额" : "实付金额" }}</text><text class="p-money" style="font-size: 32rpx">¥{{ money(buyerPayable) }}</text></view>
          </template>
          <template v-if="isRunner">
            <view class="parcel-row">
              <text class="p-label">本单接单收益</text>
              <text class="p-money" style="font-size: 34rpx">¥{{ money(order.reward) }}{{ (order.tip || 0) > 0 ? `（含加急 ¥${money(order.tip)}）` : "" }}</text>
            </view>
            <view v-if="settlementText" class="parcel-row"><text class="p-label">结算状态</text><text class="p-val">{{ settlementText }}</text></view>
          </template>
          <view v-if="isBuyer || isRunner" class="parcel-row detail-order-id">
            <text class="p-label">订单编号</text>
            <view class="detail-order-id__right">
              <text class="detail-order-id__code">#{{ order.id.slice(-8).toUpperCase() }}</text>
              <text class="detail-order-id__copy" @tap="copyOrderId">复制单号</text>
            </view>
          </view>
        </view>

        <!-- 统一包裹取件信息卡（不同端与各状态保持一致展示包裹、取件码、截图、面单/全景照） -->
        <ParcelPackagesCard
          v-if="current && !(isRunnerActive && order.status === 'accepted') && (order.packages?.length || order.pickupCode || screenshotProofButtons.length || pickupProofButtons.length || order.deliveryPhoto)"
          :order="order"
          :active-photo-id="activePhotoId"
          :shown-photo="shownPhoto"
          :photo-loading="photoLoading"
          @view-photo="showPhoto($event)"
          @preview-local="previewLocal($event)"
        />

        <view v-if="!isRunnerActive && current && (order.contactName || order.contactPhone || showDifferentPickup)" class="parcel-card">
          <text class="parcel-card-title">联系信息</text>
          <view v-if="order.contactName || order.contactPhone" class="parcel-row"><text class="p-label">收货人</text><text class="p-val">{{ order.contactName }} {{ order.contactPhone }}</text></view>
          <view v-if="showDifferentPickup" class="parcel-row"><text class="p-label">取件预留</text><text class="p-val">{{ order.pickupName }} {{ order.pickupPhone }}</text></view>
        </view>

        <ParcelOrderOpsCard
          :order="order"
          :is-buyer="isBuyer"
          :is-runner="isRunner"
          :actions="actions"
          :busy="busy"
          :can-order-again="!!canOrderAgain"
          :is-pickup-overdue="isPickupOverdueForBuyer"
          :show-correct-form="form === 'correct'"
          :has-multi-packages="hasMultiPackages"
          :correction="correction"
          :correction-codes="correctionCodes"
          :correction-shot="correctionShot"
          @go-hall="visit('hall', 'focus=' + encodeURIComponent(id))"
          @pay="pay"
          @open-correct="openCorrect"
          @open-report="openReport"
          @contact-service="contactService"
          @open-campus-wechat="openCampusWechat"
          @order-again="orderAgain"
          @confirm-action="confirmAction"
          @correction-code-input="onCorrectionCodeInput"
          @update-correction-field="onCorrectionFieldUpdate"
          @preview-local="previewLocal"
          @pick-correct-shot="pick('correct')"
          @clear-correct-shot="correctionShot = ''"
          @submit-correct="correct"
        />

        <view v-if="order.events?.length" class="parcel-card">
          <text class="parcel-card-title">订单记录</text>
          <view class="timeline">
            <view v-for="(e, i) in order.events" :key="e.id || i" class="timeline__item">
              <view class="timeline__dot" />
              <view class="timeline__body">
                <text class="timeline__text">{{ e.label || e.text || e.message || eventNames[e.kind || ""] || "订单状态已更新" }}</text>
                <text v-if="e.note" class="timeline__note">{{ e.note }}</text>
                <text class="parcel-sub">{{ timeText(e.createdAt) }}</text>
              </view>
            </view>
          </view>
        </view>
      </view>

      <!-- 跑腿员发起规格不符加价弹窗（打开相机时暂隐底栏与原生 textarea，消除原生组件叠层卡顿） -->
      <view v-if="surchargeOpen && liveCamMode !== 'surcharge'" class="p-mask" @tap="!busy && (surchargeOpen = false)" />
      <view v-if="surchargeOpen && liveCamMode !== 'surcharge'" class="report-sheet" @tap.stop>
        <view class="report-sheet__handle" />
        <view class="report-sheet__head">
          <text class="report-sheet__title">货物规格不符 · 发起加价</text>
          <text class="report-sheet__close" @tap="!busy && (surchargeOpen = false)">✕</text>
        </view>
        <text class="surcharge-sheet__tip">选择现场实际包裹规格，系统按校区价目表自动计算差额；消费者同意并支付后才能取件进入配送。</text>
        <view v-for="(pkg, idx) in surchargeOriginalPackages" :key="idx" class="surcharge-pkg-row">
          <text class="surcharge-pkg-label">
            {{ surchargeOriginalPackages.length > 1 ? `包裹 #${idx + 1}（原${sizeLabels[pkg.size]}）` : `原选规格：${sizeLabels[pkg.size]}` }}
          </text>
          <view class="surcharge-size-opts">
            <view
              v-for="s in SIZES"
              :key="s"
              class="surcharge-size-btn"
              :class="{
                active: surchargeSizes[idx] === s,
                disabled: SIZE_ORDER[s] < SIZE_ORDER[pkg.size],
              }"
              @tap="setSurchargeSize(idx, s)"
            >
              <text>{{ sizeLabels[s] }}</text>
            </view>
          </view>
        </view>
        <view class="surcharge-extra-row">
          <text class="surcharge-pkg-label">超重/超大额外加价（选填）</text>
          <view class="surcharge-extra-presets">
            <view
              v-for="p in SURCHARGE_EXTRA_PRESETS"
              :key="p || '0'"
              class="surcharge-preset"
              :class="{ active: surchargeExtraYuan === p }"
              @tap="surchargeExtraYuan = p"
            >
              <text>{{ p ? `+${p}元` : "不额外加" }}</text>
            </view>
          </view>
        </view>
        <textarea
          v-model="surchargeReason"
          class="parcel-textarea surcharge-reason"
          maxlength="200"
          placeholder="填写原因说明（如：实际为大纸箱/超重牛奶箱，便于消费者核实同意）"
        />
        <view class="surcharge-photo-sec">
          <view class="surcharge-photo-head">
            <text class="surcharge-pkg-label" style="margin-bottom: 0">现场证明照片（选填，最多 3 张）</text>
            <text class="surcharge-photo-count">{{ surchargePhotos.length }}/3</text>
          </view>
          <view class="surcharge-photo-grid">
            <view
              v-for="(p, idx) in surchargePhotos"
              :key="p"
              class="surcharge-photo-thumb-wrap"
            >
              <image class="surcharge-photo-thumb" :src="p" mode="aspectFill" @tap="previewSurchargeDraft(idx)" />
              <text v-if="surchargePhotoState[p] === 'uploading' || surchargePhotoState[p] === 'done'" class="surcharge-photo-tag">
                {{ surchargePhotoState[p] === "done" ? "已上传" : "上传中…" }}
              </text>
              <view class="surcharge-photo-del" @tap.stop="removeSurchargePhoto(idx)">
                <text>×</text>
              </view>
            </view>
            <view
              v-if="surchargePhotos.length < 3"
              class="surcharge-photo-add"
              @tap="addSurchargePhoto"
            >
              <text class="surcharge-photo-add__plus">+</text>
              <text class="surcharge-photo-add__txt">拍照证明</text>
            </view>
          </view>
        </view>
        <view class="surcharge-sheet__foot">
          <view>
            <text class="surcharge-sheet__lbl">需补付差额</text>
            <text class="surcharge-sheet__amt">¥{{ money(surchargePreviewDiff) }}</text>
          </view>
          <button class="action-alert__primary surcharge-sheet__submit" :disabled="busy || surchargeUploading || surchargePreviewDiff <= 0" @tap="submitSurcharge">
            {{ surchargeUploading ? "正在上传照片…" : "发送给消费者确认" }}
          </button>
        </view>
      </view>

      <!-- 反馈问题 / 无法拍照报异常 底部半屏弹窗（打开相机时暂隐，避免原生 textarea 叠层） -->
      <view v-if="form === 'report' && liveCamMode !== 'report'" class="p-mask" @tap="form = null" />
      <view v-if="form === 'report' && liveCamMode !== 'report'" class="report-sheet" @tap.stop>
        <view class="report-sheet__handle" />
        <view class="report-sheet__head">
          <text class="report-sheet__title">{{ order.status === "completed" ? "申请售后" : "反馈问题 / 报异常" }}</text>
          <text class="report-sheet__close" @tap="form = null">✕</text>
        </view>
        <textarea v-model="reason" class="parcel-textarea" maxlength="1000" placeholder="请说明遇到什么问题（如无法拍照、未找到包裹、包装破损等）" />
        <view v-if="reportShot" class="p-shot-preview" style="margin-top: 12rpx">
          <view class="p-shot-thumb-wrap" @tap="previewLocal(reportShot)"><image class="p-shot-thumb" :src="reportShot" mode="aspectFill" /><text class="p-shot-zoom">点击放大</text></view>
          <view class="p-shot-body">
            <text class="p-shot-title">已选择凭证照片</text>
            <view class="p-shot-ops"><button class="p-shot-act" @tap="pick('report')">更换照片</button><button class="p-shot-act p-shot-act--ghost" @tap="reportShot = ''">移除</button></view>
          </view>
        </view>
        <view class="parcel-actions" style="margin-top: 18rpx">
          <button class="parcel-secondary" @tap="pick('report')">{{ reportShot ? "重新选择照片" : "补充照片（选填）" }}</button>
          <button class="primary-btn" :disabled="busy" @tap="report">提交校区运营</button>
        </view>
      </view>

      <view v-if="gzhModal && order.gzhQrcodeUrl" class="gzh-mask" @tap="gzhModal = false">
        <view class="gzh-pop" @tap.stop>
          <text class="gzh-pop__title">关注服务号，实时接收跑腿进度</text>
          <text class="gzh-pop__sub">订单被接单、拍照取件、送达或异常退款时，都会第一时间向你推送服务号消息</text>
          <image class="gzh-pop__qr" :src="order.gzhQrcodeUrl" mode="widthFix" show-menu-by-longpress @tap="previewQr(order.gzhQrcodeUrl)" />
          <text class="gzh-pop__tip">长按二维码识别关注（也可点击放大保存），关注后点击下方按钮立即生效</text>
          <button class="primary-btn gzh-pop__btn" :disabled="gzhSyncing" @tap="confirmGzhFollowed">{{ gzhSyncing ? "正在核对关注状态…" : "我已关注，刷新状态" }}</button>
          <button class="parcel-secondary gzh-pop__btn gzh-pop__btn--sub" :disabled="gzhSyncing" @tap="gzhModal = false">稍后再说</button>
        </view>
      </view>
      <ServiceSheet :visible="wechatModal" :contact="serviceContact" @close="wechatModal = false" />
      <PhotoLightbox :visible="lightboxOpen" :urls="lightboxUrls" :initial-index="lightboxIndex" @close="lightboxOpen = false" />
      <LiveCameraOverlay
        :visible="!!liveCamMode"
        :title="detailCamTitle"
        :hint="detailCamHint"
        :done-label="detailCamDoneLabel"
        :fallback-label="detailCamFallbackLabel"
        :status-banner="detailCamBanner"
        @capture="onDetailCamCaptured"
        @fallback="onDetailCamFallback"
        @close="closeDetailCam"
      />
    </view>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.detail-hero { padding-bottom: 56rpx; }
.detail-mode-square {
  flex: none;
  width: 108rpx;
  height: 108rpx;
  border-radius: 22rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2rpx;
  color: #ffffff;
  box-shadow: 0 10rpx 24rpx rgba(15, 23, 42, 0.16);
}
.detail-mode-square--room {
  background: linear-gradient(145deg, #f97316 0%, #ea580c 100%);
  box-shadow: 0 10rpx 24rpx rgba(234, 88, 12, 0.3);
}
.detail-mode-square--downstairs {
  background: linear-gradient(145deg, #2563eb 0%, #1d4ed8 100%);
  box-shadow: 0 10rpx 24rpx rgba(37, 99, 235, 0.28);
}
.detail-mode-square__top {
  font-size: 24rpx;
  font-weight: 700;
  line-height: 1.15;
  opacity: 0.92;
}
.detail-mode-square__bottom {
  font-size: 32rpx;
  font-weight: 900;
  line-height: 1.15;
  letter-spacing: 2rpx;
}
.detail-remark-row { align-items: flex-start; }
.detail-remark-val { color: #b45309; font-weight: 700; word-break: break-all; }
.action-alert-card { border: 2rpx solid #fb923c; background: linear-gradient(180deg, #fff7ed 0%, #ffffff 48%); box-shadow: 0 12rpx 28rpx rgba(249, 115, 22, 0.14); }
.action-alert-card--syncing { border-color: #34d399; background: linear-gradient(180deg, #ecfdf5 0%, #ffffff 48%); box-shadow: 0 12rpx 28rpx rgba(16, 185, 129, 0.12); }
.action-alert__kicker { display: inline-block; padding: 4rpx 14rpx; border-radius: 999rpx; background: #ffedd5; color: #c2410c; font-size: 21rpx; font-weight: 800; }
.action-alert__kicker--syncing { background: #d1fae5; color: #047857; }
.action-alert__title { display: block; margin-top: 10rpx; font-size: 31rpx; font-weight: 900; color: #7c2d12; line-height: 1.35; }
.action-alert__sub { display: block; margin-top: 8rpx; font-size: 24rpx; color: #9a3412; line-height: 1.5; }
.action-alert__ops { margin-top: 20rpx; display: flex; flex-direction: column; gap: 12rpx; }
.action-alert__primary { margin: 0; width: 100%; height: 84rpx; line-height: 84rpx; border-radius: 999rpx; background: linear-gradient(135deg, #fb923c 0%, #ea580c 100%); color: #ffffff; font-size: 28rpx; font-weight: 800; border: none; box-shadow: 0 8rpx 20rpx rgba(234, 88, 12, 0.25); }
.action-alert__secondary { margin: 0; width: 100%; height: 76rpx; line-height: 76rpx; border-radius: 999rpx; background: #ffffff; color: #9a3412; font-size: 26rpx; font-weight: 700; border: 1px solid #fdba74; }
.action-alert__primary::after, .action-alert__secondary::after { border: none; }
.downgrade-inline-bar { margin-bottom: 18rpx; padding: 18rpx 22rpx; border-radius: 18rpx; background: #fff7ed; border: 1px solid #fed7aa; display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.downgrade-inline__text { flex: 1; font-size: 23rpx; font-weight: 600; color: #9a3412; }
.downgrade-inline__link { flex: none; font-size: 24rpx; font-weight: 800; color: #ea580c; }
.surcharge-sheet__tip { display: block; font-size: 23rpx; color: $p-sub; line-height: 1.5; margin-bottom: 16rpx; }
.surcharge-pkg-row { margin-bottom: 16rpx; }
.surcharge-pkg-label { display: block; font-size: 24rpx; font-weight: 700; color: $p-deep; margin-bottom: 10rpx; }
.surcharge-size-opts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12rpx; }
.surcharge-size-btn { height: 68rpx; border-radius: 14rpx; background: #f3f7f4; border: 2rpx solid #dce6df; display: flex; align-items: center; justify-content: center; font-size: 26rpx; font-weight: 700; color: $p-ink; }
.surcharge-size-btn.active { background: #fff7ed; border-color: #ea580c; color: #c2410c; font-weight: 800; }
.surcharge-size-btn.disabled { opacity: 0.35; }
.surcharge-extra-row { margin-bottom: 14rpx; }
.surcharge-extra-presets { display: flex; flex-wrap: wrap; gap: 10rpx; }
.surcharge-preset { padding: 10rpx 18rpx; border-radius: 999rpx; background: #f3f7f4; border: 1px solid #dce6df; font-size: 23rpx; font-weight: 700; color: $p-deep; }
.surcharge-preset.active { background: #fff7ed; border-color: #ea580c; color: #c2410c; }
.surcharge-reason { min-height: 110rpx; margin-bottom: 14rpx; }
.surcharge-photo-sec { margin-bottom: 18rpx; }
.surcharge-photo-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10rpx; }
.surcharge-photo-count { font-size: 22rpx; font-weight: 700; color: $p-sub; font-variant-numeric: tabular-nums; }
.surcharge-photo-grid { display: flex; flex-wrap: wrap; gap: 14rpx; }
.surcharge-photo-thumb-wrap { position: relative; width: 136rpx; height: 136rpx; border-radius: 16rpx; overflow: hidden; background: #f3f7f4; border: 1px solid #dce6df; }
.surcharge-photo-thumb { width: 100%; height: 100%; display: block; }
.surcharge-photo-del { position: absolute; top: 4rpx; right: 4rpx; width: 38rpx; height: 38rpx; border-radius: 50%; background: rgba(15, 23, 42, 0.72); color: #fff; font-size: 26rpx; font-weight: 700; display: flex; align-items: center; justify-content: center; line-height: 1; }
.surcharge-photo-add { width: 136rpx; height: 136rpx; border-radius: 16rpx; background: #fff7ed; border: 2rpx dashed #fb923c; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4rpx; box-sizing: border-box; }
.surcharge-photo-add__plus { font-size: 40rpx; font-weight: 700; color: #ea580c; line-height: 1; }
.surcharge-photo-add__txt { font-size: 21rpx; font-weight: 700; color: #c2410c; }
.surcharge-proofs { margin-top: 16rpx; padding: 14rpx 16rpx; border-radius: 16rpx; background: #ffffff; border: 1px solid #fed7aa; }
.surcharge-proofs__label { display: block; font-size: 22rpx; font-weight: 700; color: #9a3412; margin-bottom: 10rpx; }
.surcharge-proofs__grid { display: flex; flex-wrap: wrap; gap: 12rpx; }
.surcharge-proofs__item { position: relative; width: 148rpx; height: 148rpx; border-radius: 14rpx; overflow: hidden; background: #fff7ed; border: 1px solid #fed7aa; }
.surcharge-proofs__img { width: 100%; height: 100%; display: block; }
.surcharge-proofs__loading { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 20rpx; color: #b45309; }
.surcharge-proofs__zoom { position: absolute; left: 0; right: 0; bottom: 0; text-align: center; font-size: 18rpx; font-weight: 700; color: #fff; background: rgba(15, 23, 42, 0.58); padding: 2rpx 0; }
.surcharge-sheet__foot { display: flex; align-items: center; justify-content: space-between; gap: 18rpx; }
.surcharge-sheet__lbl { display: block; font-size: 21rpx; color: $p-sub; }
.surcharge-sheet__amt { display: block; font-size: 38rpx; font-weight: 900; color: #ea580c; font-variant-numeric: tabular-nums; }
.surcharge-sheet__submit { flex: 1; }
.detail-timer-bar { margin-top: 24rpx; padding: 20rpx 24rpx; border-radius: 22rpx; background: #fff; border: 1px solid $p-border-strong; display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.detail-timer { display: flex; align-items: baseline; gap: 12rpx; }
.detail-timer__num { font-size: 38rpx; font-weight: 800; color: $p-money; font-variant-numeric: tabular-nums; }
.detail-timer__label { font-size: 23rpx; color: $p-sub; font-weight: 600; }
.detail-hero-btn { margin: 0; padding: 0 26rpx; height: 64rpx; line-height: 64rpx; border-radius: 999rpx; background: $p-brand; color: #fff; font-size: 24rpx; font-weight: 700; border: none; }
.detail-hero-btn::after { border: none; }
.detail-alerts { display: flex; flex-direction: column; gap: 10rpx; margin-bottom: 18rpx; }
.detail-alert { padding: 14rpx 20rpx; border-radius: 16rpx; background: #fff4e8; border: 1px solid #f7d9b5; color: #a64d0a; font-size: 24rpx; font-weight: 600; line-height: 1.45; }
.detail-alert--reply { background: #eef8f1; border-color: #bce4c9; color: $p-deep; }
.timeline__note { font-size: 24rpx; color: $p-deep-mid; background: #f4faf6; padding: 8rpx 14rpx; border-radius: 10rpx; margin: 4rpx 0; line-height: 1.45; }
.report-sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 65; background: #fff; border-radius: 32rpx 32rpx 0 0; padding: 18rpx 30rpx calc(36rpx + env(safe-area-inset-bottom)); box-shadow: 0 -16rpx 48rpx rgba(15, 23, 42, 0.18); }
.gzh-pop__btn--sub { margin-top: 14rpx; }
.report-sheet__handle { width: 72rpx; height: 8rpx; border-radius: 999rpx; background: #d7e2db; margin: 0 auto 20rpx; }
.report-sheet__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 18rpx; }
.report-sheet__title { font-size: 32rpx; font-weight: 800; color: $p-deep; }
.report-sheet__close { width: 52rpx; height: 52rpx; border-radius: 999rpx; background: #f2f6f3; color: $p-sub; font-size: 26rpx; display: flex; align-items: center; justify-content: center; }
.detail-route { display: flex; flex-direction: column; gap: 6rpx; margin-bottom: 14rpx; padding: 20rpx 22rpx; border-radius: 22rpx; background: #f6fbf8; border: 1px solid $p-border; }
.detail-stop { display: flex; align-items: stretch; gap: 18rpx; }
.detail-stop__rail { width: 28rpx; display: flex; flex-direction: column; align-items: center; flex: none; padding-top: 10rpx; }
.detail-stop__dot { width: 20rpx; height: 20rpx; border-radius: 50%; flex: none; }
.detail-stop__dot--pick { background: $p-brand; box-shadow: 0 0 0 6rpx rgba(22, 158, 75, 0.16); }
.detail-stop__dot--drop { background: $p-deep; box-shadow: 0 0 0 6rpx rgba(15, 51, 30, 0.12); }
.detail-stop__line { flex: 1; width: 3rpx; min-height: 36rpx; margin: 8rpx 0; background: repeating-linear-gradient(180deg, #b8d8c4 0, #b8d8c4 6rpx, transparent 6rpx, transparent 12rpx); }
.detail-stop__content { flex: 1; min-width: 0; padding-bottom: 14rpx; }
.detail-stop:last-child .detail-stop__content { padding-bottom: 2rpx; }
.detail-stop__label { display: inline-block; font-size: 20rpx; font-weight: 700; padding: 3rpx 12rpx; border-radius: 8rpx; margin-bottom: 6rpx; }
.detail-stop__label--pick { background: #e4f6ea; color: $p-brand-ink; }
.detail-stop__label--drop { background: #e8efe9; color: $p-deep; }
.detail-stop__name { display: block; font-size: 31rpx; font-weight: 800; color: $p-ink; line-height: 1.35; }
.timeline { display: flex; flex-direction: column; gap: 20rpx; padding-left: 8rpx; }
.timeline__item { position: relative; display: flex; align-items: flex-start; gap: 18rpx; }
.timeline__item:not(:last-child)::after { content: ""; position: absolute; left: 7rpx; top: 24rpx; bottom: -24rpx; width: 2rpx; background: #d8e5dc; }
.timeline__dot { flex: none; margin-top: 10rpx; width: 16rpx; height: 16rpx; border-radius: 50%; background: $p-brand; box-shadow: 0 0 0 6rpx #e5f5eb; }
.timeline__body { flex: 1; display: flex; flex-direction: column; gap: 4rpx; }
.timeline__text { font-size: 27rpx; font-weight: 600; color: $p-ink; }
.flow-card { padding: 24rpx 22rpx 22rpx; }
.flow-card__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 22rpx; }
.flow-card__title { font-size: 28rpx; font-weight: 800; color: $p-deep; }
.flow-card__badge { font-size: 22rpx; font-weight: 700; color: $p-brand; background: #e9f8ee; padding: 6rpx 16rpx; border-radius: 999rpx; }
.flow-card__badge.is-done { background: #0f7a38; color: #fff; }
.flow-card__badge.is-closed { background: #f2f4f3; color: $p-sub; }
.flow-steps { display: flex; align-items: flex-start; }
.flow-step { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 10rpx; }
.flow-step__track { width: 100%; height: 36rpx; display: flex; align-items: center; }
.flow-step__line { flex: 1; height: 4rpx; background: #e3ebe6; }
.flow-step__line.is-filled { background: $p-brand; }
.flow-step__line.is-hidden { background: transparent; }
.flow-step__dot { flex: none; width: 30rpx; height: 30rpx; border-radius: 50%; background: #e5ede8; display: flex; align-items: center; justify-content: center; }
.flow-step.is-done .flow-step__dot { background: $p-brand; color: #fff; }
.flow-step.is-current .flow-step__dot { width: 34rpx; height: 34rpx; background: #fff; border: 5rpx solid $p-brand; box-shadow: 0 0 0 6rpx rgba(22, 158, 75, 0.18); box-sizing: border-box; }
.flow-step__check { font-size: 18rpx; font-weight: 800; color: #fff; line-height: 1; }
.flow-step__pulse { width: 10rpx; height: 10rpx; border-radius: 50%; background: $p-brand; }
.flow-step__label { font-size: 21rpx; color: #8b9a91; font-weight: 600; text-align: center; white-space: nowrap; }
.flow-step.is-done .flow-step__label { color: $p-ink; }
.flow-step.is-current .flow-step__label { color: $p-brand; font-weight: 800; }
.flow-card__hint { display: block; margin-top: 18rpx; padding: 14rpx 18rpx; border-radius: 14rpx; background: #f4faf6; font-size: 23rpx; color: $p-deep-mid; line-height: 1.45; }
.gzh-mask { position: fixed; inset: 0; background: rgba(15, 23, 42, 0.5); z-index: 70; display: flex; align-items: center; justify-content: center; padding: 40rpx; }
.gzh-pop { width: 100%; max-width: 600rpx; background: #fff; border-radius: 30rpx; padding: 36rpx 32rpx 30rpx; display: flex; flex-direction: column; align-items: center; text-align: center; }
.gzh-pop__title { font-size: 32rpx; font-weight: 800; color: $p-deep; }
.gzh-pop__sub { margin-top: 10rpx; font-size: 24rpx; color: $p-sub; line-height: 1.5; }
.gzh-pop__qr { width: 380rpx; margin: 26rpx 0 14rpx; border-radius: 18rpx; background: #f5f8f6; }
.gzh-pop__tip { font-size: 22rpx; color: $p-brand; font-weight: 600; margin-bottom: 24rpx; }
.gzh-pop__btn { width: 100%; margin: 0; }
.share-banner { display: flex; align-items: center; justify-content: space-between; gap: 18rpx; padding: 22rpx 24rpx; background: linear-gradient(135deg, #fff7ed 0%, #fffbf5 100%); border: 2rpx solid #fdba74; }
.share-banner__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6rpx; }
.share-banner__title { font-size: 27rpx; font-weight: 800; color: #9a3412; }
.share-banner__sub { font-size: 23rpx; font-weight: 600; color: #c2410c; line-height: 1.4; }
.share-banner__btn { flex: none; margin: 0; padding: 0 28rpx; height: 70rpx; line-height: 70rpx; border-radius: 999rpx; background: linear-gradient(135deg, #f97316 0%, #ea580c 100%); color: #fff; font-size: 25rpx; font-weight: 800; border: none; box-shadow: 0 8rpx 20rpx rgba(234, 88, 12, 0.24); }
.share-banner__btn::after { border: none; }
.detail-order-id__right { display: inline-flex; align-items: center; gap: 12rpx; }
.detail-order-id__code { font-size: 24rpx; font-weight: 700; color: $p-sub; font-variant-numeric: tabular-nums; }
.detail-order-id__copy { font-size: 22rpx; font-weight: 700; color: $p-brand; background: #eaf7ef; padding: 4rpx 14rpx; border-radius: 999rpx; }
.surcharge-photo-tag { position: absolute; left: 0; right: 0; bottom: 0; text-align: center; font-size: 18rpx; font-weight: 700; color: #fff; background: rgba(15, 23, 42, 0.62); padding: 3rpx 0; pointer-events: none; }
</style>
