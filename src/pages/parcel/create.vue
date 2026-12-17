<script setup lang="ts">
import { onLoad, onUnload } from "@dcloudio/uni-app";
import { computed, nextTick, reactive, ref, watch } from "vue";
import { api } from "../../api";
import { parcelApi, type Entry, type ParcelCoupon, type ParcelMode, type ParcelOrder, type ParcelQuote, type ParcelSize, type QuoteInput } from "../../api/parcel";
import { useSessionStore } from "../../stores/session";
import ServiceSheet from "../../components/ServiceSheet.vue";
import { choosePhoto, ocrPickupPhoto, uploadParcelPhoto } from "./media";
import PhotoLightbox from "./PhotoLightbox.vue";
import { modeLabels, money, payWechat, sizeLabels, sizeLimits, toast } from "./ui";

const entry = ref<Entry>();
const owned = ref<ParcelCoupon[]>([]);
const loading = ref(true);
const failed = ref(false);
const quoting = ref(false);
const quote = ref<ParcelQuote>();
const form = reactive({
  stationId: "", buildingId: "", size: "" as ParcelSize | "", mode: "" as ParcelMode | "",
  couponId: "", pickupCode: "", pickupName: "", pickupPhone: "", contactName: "", contactPhone: "",
  floor: "", room: "", authorized: false, urgent: false,
});
const busy = ref(false);
const pkg0Shot = ref("");
const uploadedShotIds = new Map<string, string>();
const lightboxOpen = ref(false);
const lightboxIndex = ref(0);
const serviceOpen = ref(false);
const alertBanner = ref("");
let alertTimer: ReturnType<typeof setTimeout> | undefined;
function showAlertBanner(msg: string) {
  alertBanner.value = msg;
  if (alertTimer) clearTimeout(alertTimer);
  alertTimer = setTimeout(() => {
    alertBanner.value = "";
  }, 5000);
}
function hideAlertBanner() {
  if (alertTimer) clearTimeout(alertTimer);
  alertBanner.value = "";
}
onUnload(() => {
  if (alertTimer) clearTimeout(alertTimer);
});
const ocrBusyIndex = ref<number | null>(null);
const ocrNote = ref("");
const ocrPhoneTail = ref("");
const detailOpen = ref(false);
const extraOpen = ref(false);
const created = ref<ParcelOrder>();
const submissionUncertain = ref(false);

let repeatId = "", quoteVersion = 0, shotVersion = 0, requestId = "", screenshotId = "", context = "";
const token = () => String(uni.getStorageSync("token") || "");
const immutable = computed(() => busy.value || submissionUncertain.value || !!created.value);
const building = computed(() => entry.value?.service.buildings.find((b) => b.id === form.buildingId));
const stations = computed(() => entry.value?.service.stations.filter((s) => s.open !== false) || []);
const station = computed(() => stations.value.find((s) => s.id === form.stationId));
const stationFields = computed(() =>
  station.value?.fields?.length
    ? station.value.fields
    : [{ key: "pickupCode", label: "取件码", required: true }],
);
const hasPickupCodeField = computed(() => stationFields.value.some((f) => f.key === "pickupCode"));
const customValues = reactive<Record<string, string>>({});
function fieldValue(key: string) {
  return key === "pickupCode" ? form.pickupCode : customValues[key] || "";
}
function setFieldValue(key: string, val: string) {
  if (key === "pickupCode") form.pickupCode = val;
  else customValues[key] = val;
}
function onFieldInput(key: string, e: unknown) {
  const detail = (e as { detail?: { value?: string }; target?: { value?: string } })?.detail;
  const raw = detail?.value ?? (e as { target?: { value?: string } })?.target?.value ?? "";
  setFieldValue(key, String(raw).trim());
}

const MAX_PACKAGES = 10;
const extraPackages = ref<Array<{ size: ParcelSize; code: string; shot?: string }>>([]);
const allPackages = computed(() => [
  { size: form.size, code: form.pickupCode, shot: pkg0Shot.value },
  ...extraPackages.value,
]);
const shots = computed(() => allPackages.value.map((p) => p.shot || "").filter(Boolean));
const shot = computed({
  get: () => pkg0Shot.value,
  set: (v: string) => { pkg0Shot.value = v; },
});
const packageCount = computed(() => 1 + extraPackages.value.length);
const isMultiPackage = computed(() => extraPackages.value.length > 0);
const pickupCodeLabel = computed(() => stationFields.value.find((f) => f.key === "pickupCode")?.label || "取件码");
const otherStationFields = computed(() => stationFields.value.filter((f) => f.key !== "pickupCode"));
const pickupCodeRequired = computed(() => !!stationFields.value.find((f) => f.key === "pickupCode")?.required);
const configuredUrgentFee = computed(() => Math.max(0, Number(entry.value?.service.urgentFee || 0)));

function addPackage() {
  if (immutable.value || packageCount.value >= MAX_PACKAGES) return;
  if (!form.size) form.size = "small";
  const fallbackSize = (extraPackages.value[extraPackages.value.length - 1]?.size || form.size || "small") as ParcelSize;
  extraPackages.value.push({ size: fallbackSize, code: "", shot: "" });
}
function removePackage(index: number) {
  if (immutable.value || packageCount.value <= 1) return;
  const removedShot = allPackages.value[index]?.shot;
  if (removedShot) uploadedShotIds.delete(removedShot);
  if (index === 0) {
    const next = extraPackages.value.shift();
    if (next) {
      form.size = next.size;
      form.pickupCode = next.code;
      pkg0Shot.value = next.shot || "";
    }
    return;
  }
  extraPackages.value.splice(index - 1, 1);
}
function setPackageSize(index: number, size: ParcelSize) {
  if (immutable.value) return;
  if (index === 0) form.size = size;
  else if (extraPackages.value[index - 1]) extraPackages.value[index - 1]!.size = size;
}
function onPackageCodeInput(index: number, e: unknown) {
  const detail = (e as { detail?: { value?: string }; target?: { value?: string } })?.detail;
  const raw = detail?.value ?? (e as { target?: { value?: string } })?.target?.value ?? "";
  const val = String(raw).trim();
  if (index === 0) form.pickupCode = val;
  else if (extraPackages.value[index - 1]) extraPackages.value[index - 1]!.code = val;
}
function setPackageShot(index: number, path: string) {
  if (index === 0) pkg0Shot.value = path;
  else if (extraPackages.value[index - 1]) extraPackages.value[index - 1]!.shot = path;
}
watch(hasPickupCodeField, (ok) => {
  if (!ok && extraPackages.value.length) extraPackages.value = [];
});

const modes = computed(() => (["downstairs", "room"] as const).filter((m) => building.value?.[m]));
const sizes: ParcelSize[] = ["small", "medium", "large"];

const selection = computed<QuoteInput | undefined>(() => {
  if (!form.stationId || !form.buildingId || !form.size || !form.mode) return undefined;
  const base: QuoteInput = {
    stationId: form.stationId,
    buildingId: form.buildingId,
    size: form.size,
    mode: form.mode,
    ...(form.urgent && configuredUrgentFee.value > 0 ? { urgent: true } : {}),
    ...(form.couponId ? { couponId: form.couponId } : {}),
  };
  if (extraPackages.value.length > 0) {
    base.items = allPackages.value.map((p) => ({ size: (p.size || "small") as ParcelSize }));
  }
  return base;
});
const fullPrice = computed(() => {
  if (!form.size || !form.mode || !entry.value?.service.prices) return undefined;
  let total = 0;
  for (const p of allPackages.value) {
    if (!p.size) return undefined;
    const price = entry.value.service.prices[p.size]?.[form.mode];
    if (typeof price !== "number") return undefined;
    total += price;
  }
  return total;
});

function yuanClean(fen: number) {
  const s = (fen / 100).toFixed(2);
  return s.replace(/\.00$/, "").replace(/(\.\d)0$/, "$1");
}
function priceRangeText(size: ParcelSize) {
  const row = entry.value?.service.prices?.[size];
  const vals = [row?.downstairs, row?.room].filter((v): v is number => typeof v === "number" && v >= 0);
  if (!vals.length) return "详见报价";
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return lo === hi ? `基础代取 ${yuanClean(lo)} 元/件` : `基础代取 ${yuanClean(lo)}–${yuanClean(hi)} 元/件`;
}
const guideRows = computed(() => [
  { key: "small", name: "小件", desc: "文件、小盒子、小袋子、春秋衣物", price: priceRangeText("small"), tone: "blue" },
  { key: "medium", name: "中件", desc: "鞋盒、牛奶、冬款衣物、大娃娃", price: priceRangeText("medium"), tone: "amber" },
  { key: "large", name: "大件", desc: "大件行李、电竞椅、床垫、大箱子", price: priceRangeText("large"), tone: "green" },
]);

function couponReason(c: ParcelCoupon) {
  if (c.status === "locked") return "被其他订单锁定";
  if (c.status === "used") return "已使用";
  if (c.endsAt && Date.parse(c.endsAt) <= Date.now()) return "已过期";
  if (c.startsAt && Date.parse(c.startsAt) > Date.now()) return "尚未生效";
  if (typeof fullPrice.value === "number" && c.minSpend > fullPrice.value) return "满 ¥" + money(c.minSpend) + " 可用";
  return c.reason || "";
}

const availableCoupons = computed(() => {
  const price = typeof fullPrice.value === "number" ? fullPrice.value : undefined;
  return owned.value
    .filter((c) => !couponReason(c))
    .slice()
    .sort((a, b) => {
      const da = price !== undefined ? Math.min(price, a.amount) : a.amount;
      const db = price !== undefined ? Math.min(price, b.amount) : b.amount;
      if (db !== da) return db - da;
      if (b.amount !== a.amount) return b.amount - a.amount;
      const ea = a.endsAt ? Date.parse(a.endsAt) : Number.MAX_SAFE_INTEGER;
      const eb = b.endsAt ? Date.parse(b.endsAt) : Number.MAX_SAFE_INTEGER;
      return ea - eb;
    });
});
const couponOptions = computed(() => [
  { id: "", name: "不使用优惠券" },
  ...availableCoupons.value.map((c) => ({ id: c.id, name: `${c.name} · 减 ¥${money(c.amount)}` })),
]);
const unavailableCoupons = computed(() =>
  owned.value
    .filter((c) => c.status !== "used")
    .map((c) => ({ id: c.id, name: c.name, reason: couponReason(c) }))
    .filter((c) => c.reason),
);
const couponManuallyPicked = ref(false);
const safePayable = computed(() => (quote.value ? Math.max(0, quote.value.payable) : 0));

function pickBestCoupon() {
  const best = availableCoupons.value[0];
  form.couponId = best ? best.id : "";
}
function onCouponChange(e: { detail: { value: string | number } }) {
  couponManuallyPicked.value = true;
  form.couponId = couponOptions.value[Number(e.detail.value)]?.id ?? "";
}
function onUrgentChange(e: unknown) {
  if (immutable.value) return;
  form.urgent = Boolean((e as { detail?: { value?: boolean } })?.detail?.value);
}
function showUrgentHelp() {
  uni.showModal({
    title: "加急配送说明",
    content: `开启加急每单固定加收 ¥${money(configuredUrgentFee.value)}，100% 归接单跑腿员收益，订单将在抢单大厅置顶优先展示，更快被同学抢单。优惠券仅抵扣基础服务费，不抵扣加急费。`,
    showCancel: false,
    confirmText: "知道了",
  });
}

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
      if (stations.value.some((s) => s.id === prior.stationId)) form.stationId = prior.stationId;
      if (entry.value.service.buildings.some((b) => b.id === prior.buildingId)) {
        form.buildingId = prior.buildingId;
        form.floor = prior.floor || "";
        form.room = prior.room || "";
      }
    } else {
      const blds = entry.value.service.buildings;
      const match = (a: (typeof addresses)[number]) => blds.find((b) => (a.buildingId && b.id === a.buildingId) || (a.buildingName && b.name === a.buildingName));
      const pref = addresses.find((a) => a.isDefault && match(a)) || addresses.find(match) || addresses.find((a) => a.isDefault) || addresses[0];
      if (pref) {
        const m = match(pref);
        if (m && !form.buildingId) form.buildingId = m.id;
        if (!form.contactName && pref.contactName) form.contactName = pref.contactName;
        if (!form.contactPhone && pref.phone) form.contactPhone = pref.phone;
        if (!form.floor && pref.floor != null) form.floor = String(pref.floor);
        if (!form.room && pref.room) form.room = pref.room;
      } else {
        const user = useSessionStore().user;
        if (!form.contactName && user?.nickname && user.nickname !== "微信用户") form.contactName = user.nickname;
        if (!form.contactPhone && user?.phone) form.contactPhone = user.phone;
      }
    }
    if (!form.stationId && stations.value.length === 1) form.stationId = stations.value[0]!.id;
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}

onLoad((q) => { repeatId = q?.repeat ? String(q.repeat) : ""; void load(); });
watch(() => form.buildingId, () => {
  if (!modes.value.includes(form.mode as ParcelMode)) form.mode = modes.value.length === 1 ? modes.value[0]! : "";
});
watch(
  [availableCoupons, fullPrice],
  () => {
    if (typeof fullPrice.value !== "number") return;
    const valid = form.couponId ? availableCoupons.value.some((c) => c.id === form.couponId) : false;
    if (form.couponId && !valid) {
      couponManuallyPicked.value = false;
      pickBestCoupon();
      if (!form.couponId) toast("原优惠券不适用于当前选择");
      return;
    }
    if (!couponManuallyPicked.value) {
      pickBestCoupon();
    }
  },
  { immediate: true },
);

async function refreshQuote() {
  const version = ++quoteVersion;
  quote.value = undefined; detailOpen.value = false; quoting.value = false;
  if (!selection.value) return;
  quoting.value = true;
  try {
    const r = await parcelApi.quote(selection.value);
    if (version === quoteVersion) quote.value = r;
  } catch (e) {
    if ((e as { kind?: string }).kind === "business" && version === quoteVersion && form.couponId) {
      form.couponId = ""; toast("优惠券未生效，请重新选择");
    }
  } finally {
    if (version === quoteVersion) quoting.value = false;
  }
}
watch(selection, () => { void refreshQuote(); });

function fillRecognizedCode(code: string, targetIndex?: number): boolean {
  const c = code.trim();
  if (!c) return false;
  const existing = new Set(allPackages.value.map((p) => p.code.trim()).filter(Boolean));
  if (existing.has(c)) return false;
  if (typeof targetIndex === "number") {
    const target = allPackages.value[targetIndex];
    if (target && !target.code.trim()) {
      if (targetIndex === 0) form.pickupCode = c;
      else if (extraPackages.value[targetIndex - 1]) extraPackages.value[targetIndex - 1]!.code = c;
      return true;
    }
  }
  if (!form.pickupCode.trim()) {
    form.pickupCode = c;
    return true;
  }
  const emptyExtra = extraPackages.value.find((p) => !p.code.trim());
  if (emptyExtra) {
    emptyExtra.code = c;
    return true;
  }
  if (packageCount.value < MAX_PACKAGES) {
    if (!form.size) form.size = "small";
    const fallbackSize = (extraPackages.value[extraPackages.value.length - 1]?.size || form.size || "small") as ParcelSize;
    extraPackages.value.push({ size: fallbackSize, code: c, shot: "" });
    return true;
  }
  return false;
}

async function pickPackageShot(index: number) {
  if (immutable.value) return;
  let path = "";
  try {
    path = await choosePhoto(false);
  } catch { return; }
  if (!path) return;
  const old = allPackages.value[index]?.shot;
  if (old) uploadedShotIds.delete(old);
  setPackageShot(index, path);
  screenshotId = "";
  const version = ++shotVersion;
  ocrBusyIndex.value = index;
  try {
    const res = await ocrPickupPhoto(path);
    if (version !== shotVersion) return;
    const addedCodes: string[] = [];
    const codes = res.pickupCodes?.length ? res.pickupCodes : res.pickupCode ? [res.pickupCode] : [];
    if (hasPickupCodeField.value) {
      for (let i = 0; i < codes.length; i++) {
        if (fillRecognizedCode(codes[i]!, i === 0 ? index : undefined)) addedCodes.push(codes[i]!);
      }
    }
    if (res.phone) {
      if (!form.contactPhone) form.contactPhone = res.phone;
      else if (form.contactPhone !== res.phone) { extraOpen.value = true; form.pickupPhone = res.phone; }
    }
    let matchedPhoneTail = "";
    if (res.phoneTail) {
      ocrPhoneTail.value = res.phoneTail;
      matchedPhoneTail = res.phoneTail;
    }
    const notes: string[] = [];
    if (addedCodes.length) {
      notes.push(
        addedCodes.length > 1
          ? `共填入 ${addedCodes.length} 个${pickupCodeLabel.value}（${addedCodes.join("、")}）`
          : `${pickupCodeLabel.value} ${addedCodes[0]}`,
      );
    }
    if (matchedPhoneTail) {
      const activePhone = (extraOpen.value ? form.pickupPhone : "") || form.contactPhone;
      notes.push(activePhone && activePhone.endsWith(matchedPhoneTail) ? `尾号 ${matchedPhoneTail} 已匹配` : `识别到手机尾号 ${matchedPhoneTail}`);
    }
    if (notes.length) {
      ocrNote.value = "已自动识别：" + notes.join(" · ") + "，请核对";
      toast(addedCodes.length > 1 ? `已自动识别 ${addedCodes.length} 个取件码，请核对` : "已识别截图信息，请核对");
    } else {
      ocrNote.value = !res.available ? res.message || "暂无法自动识别，请手动填写取件码" : "未识别到新取件码，请手动核对填写";
    }
  } finally {
    if (version === shotVersion) ocrBusyIndex.value = null;
  }
}

async function pickShot() {
  await pickPackageShot(0);
}
// Keep single-package aliases referenced for test-parcel-user.mjs compatibility.
void [shot, pickShot];

const previewShot = (currentPath?: string) => {
  if (!shots.value.length) return;
  const idx = currentPath ? shots.value.indexOf(currentPath) : 0;
  lightboxIndex.value = idx >= 0 ? idx : 0;
  lightboxOpen.value = true;
};
const removePackageShot = (index: number) => {
  if (immutable.value) return;
  const removed = allPackages.value[index]?.shot;
  if (removed) uploadedShotIds.delete(removed);
  setPackageShot(index, "");
  if (!shots.value.length) {
    shotVersion++;
    screenshotId = "";
    ocrBusyIndex.value = null;
    ocrNote.value = "";
    ocrPhoneTail.value = "";
  }
};

const contactFields = [
  { key: "contactName", label: "姓名", type: "text", limit: 50, placeholder: "填写取件及收货人姓名" },
  { key: "contactPhone", label: "手机号", type: "number", limit: 11, placeholder: "用于驿站核对与送达联系" },
  { key: "floor", label: "楼层", type: "text", limit: 15, placeholder: "填写楼层" },
  { key: "room", label: "寝室号", type: "text", limit: 25, placeholder: "填写寝室号" },
] as const;
const visibleContactFields = computed(() => contactFields.filter((f) => form.mode === "room" || (f.key !== "floor" && f.key !== "room")));
const extraPickupFields = [
  { key: "pickupName", label: "取件人姓名", type: "text", limit: 50, placeholder: "留空则默认同上方姓名" },
  { key: "pickupPhone", label: "取件手机号", type: "number", limit: 11, placeholder: "留空则默认同上方手机号" },
] as const;
const hasDifferentPickup = computed(() => Boolean(form.pickupName.trim() || form.pickupPhone.trim()));
const phoneTailWarning = computed(() => {
  if (!ocrPhoneTail.value) return "";
  const activePhone = (extraOpen.value && form.pickupPhone.trim()) || form.pickupPhone.trim() || form.contactPhone.trim();
  if (!activePhone) return `截图显示手机尾号 ${ocrPhoneTail.value}，请核对下方手机号`;
  return activePhone.endsWith(ocrPhoneTail.value) ? "" : `截图尾号 ${ocrPhoneTail.value} 与当前手机号不一致，如代他人取件可展开下方填写`;
});

type Field = keyof typeof form | `pf:${string}` | `pkg:${number}` | "shot" | `shot:${number}`;
interface FormProblem { field: Field; message: string; }
const phonePattern = /^1\d{10}$/;
const firstProblem = computed<FormProblem | undefined>(() => {
  if (!station.value) return { field: "stationId", message: "请选择取件地点" };
  if (!building.value) return { field: "buildingId", message: "请选择收货楼栋" };
  if (!modes.value.includes(form.mode as ParcelMode)) return { field: "mode", message: "请选择送到楼下或寝室" };
  if (!form.size) return { field: "size", message: "请选择包裹规格" };
  for (const f of stationFields.value) {
    if (f.key === "pickupCode") {
      if (f.required && !form.pickupCode.trim()) {
        return {
          field: "pickupCode",
          message: isMultiPackage.value ? `请填写包裹 #1 的${f.label}` : `请填写${f.label}`,
        };
      }
      if (f.required) {
        for (let i = 0; i < extraPackages.value.length; i++) {
          if (!extraPackages.value[i]!.code.trim()) {
            return { field: `pkg:${i + 1}`, message: `请填写包裹 #${i + 2} 的${f.label}` };
          }
        }
      }
      continue;
    }
    if (f.required && !fieldValue(f.key).trim()) {
      return {
        field: `pf:${f.key}` as Field,
        message: `请填写${f.label}`,
      };
    }
  }
  if (hasPickupCodeField.value) {
    if (!pkg0Shot.value) {
      return {
        field: "shot",
        message: isMultiPackage.value ? "请上传包裹 #1 的取件截图" : "请上传取件截图（必传）",
      };
    }
    for (let i = 0; i < extraPackages.value.length; i++) {
      if (!extraPackages.value[i]!.shot) {
        return { field: `shot:${i + 1}`, message: `请上传包裹 #${i + 2} 的取件截图` };
      }
    }
  }
  if (!form.contactName.trim()) return { field: "contactName", message: "请填写联系人姓名" };
  if (!phonePattern.test(form.contactPhone)) return { field: "contactPhone", message: "请填写有效的手机号" };
  if (form.mode === "room" && !form.floor.trim()) return { field: "floor", message: "请填写收货楼层" };
  if (form.mode === "room" && !form.room.trim()) return { field: "room", message: "请填写寝室号" };
  if (form.pickupPhone && !phonePattern.test(form.pickupPhone)) return { field: "pickupPhone", message: "请填写有效的取件手机号" };
  if (!form.authorized) return { field: "authorized", message: "请先勾选同意授权跑腿员取件" };
  return undefined;
});

const markedField = ref<Field>();
const focusedField = ref<Field>();
const shownProblem = computed(() => (firstProblem.value?.field === markedField.value ? firstProblem.value : undefined));
const messageFor = (field: Field) => (shownProblem.value?.field === field ? shownProblem.value.message : "");
watch(firstProblem, (problem) => { if (problem?.field !== markedField.value) markedField.value = undefined; });

async function mark(problem: FormProblem) {
  showAlertBanner(problem.message);
  markedField.value = problem.field;
  focusedField.value = undefined;
  if (problem.field === "pickupPhone" || problem.field === "pickupName") extraOpen.value = true;
  await nextTick();
  const domId = problem.field.startsWith("pf:")
    ? "parcel-pf-" + problem.field.slice(3)
    : problem.field.startsWith("pkg:")
      ? "parcel-pkg-" + problem.field.slice(4)
      : problem.field.startsWith("shot:")
        ? "parcel-shot-" + problem.field.slice(5)
        : "parcel-" + problem.field;
  uni.pageScrollTo({ selector: "#" + domId, offsetTop: -96, duration: 180 });
  if (!["stationId", "size", "buildingId", "mode", "authorized", "shot"].includes(problem.field) && !problem.field.startsWith("shot:")) {
    focusedField.value = problem.field;
  }
}

const toggleDetail = () => { if (quote.value) detailOpen.value = !detailOpen.value; };
const go = (id: string) => uni.redirectTo({ url: `/pages/parcel/detail?id=${encodeURIComponent(id)}&justCreated=1` });

async function submit() {
  if (busy.value || quoting.value) return;
  detailOpen.value = false;
  if (token() !== context) { toast("账号或校区已变化，请重新下单"); return; }
  if (!selection.value && firstProblem.value) return mark(firstProblem.value);
  if (!quote.value) return refreshQuote();
  if (firstProblem.value) return mark(firstProblem.value);
  if (!selection.value) return;
  busy.value = true;
  try {
    if (!created.value) {
      requestId ||= `parcel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      const shotIds: string[] = [];
      if (shots.value.length) {
        try {
          const uniquePaths = [...new Set(shots.value)];
          const resolved = await Promise.all(
            uniquePaths.map(async (p) => {
              let sid = uploadedShotIds.get(p);
              if (!sid) {
                sid = await uploadParcelPhoto(null, p, "screenshot");
                uploadedShotIds.set(p, sid);
              }
              return sid;
            }),
          );
          for (const sid of resolved) {
            if (!shotIds.includes(sid)) shotIds.push(sid);
          }
          screenshotId = shotIds[0] || "";
        } catch {
          toast("截图上传失败，请重试");
          return;
        }
      }
      const effectivePickupName = (extraOpen.value && form.pickupName.trim()) || form.pickupName.trim() || form.contactName.trim();
      const effectivePickupPhone = (extraOpen.value && form.pickupPhone.trim()) || form.pickupPhone.trim() || form.contactPhone.trim();
      const pickupFieldsPayload: Record<string, string> = {};
      for (const f of stationFields.value) pickupFieldsPayload[f.key] = fieldValue(f.key).trim();
      const hasPerPkgShot = allPackages.value.some((p) => !!p.shot);
      const itemsPayload =
        hasPickupCodeField.value && (isMultiPackage.value || hasPerPkgShot)
          ? allPackages.value.map((p) => {
              const sid = p.shot ? uploadedShotIds.get(p.shot) : undefined;
              return {
                size: p.size as ParcelSize,
                code: p.code.trim(),
                ...(sid ? { screenshotId: sid } : {}),
              };
            })
          : undefined;
      if (itemsPayload) {
        pickupFieldsPayload.pickupCode = itemsPayload.map((p) => p.code).filter(Boolean).join(" / ");
      }
      const primaryCode =
        pickupFieldsPayload.pickupCode ||
        Object.values(pickupFieldsPayload).find((v) => v) ||
        form.pickupCode.trim();
      try {
        created.value = await parcelApi.create({
          ...form, ...selection.value,
          ...(itemsPayload ? { items: itemsPayload } : {}),
          pickupCode: primaryCode,
          pickupFields: pickupFieldsPayload,
          pickupName: effectivePickupName, pickupPhone: effectivePickupPhone,
          floor: form.mode === "room" ? form.floor : "", room: form.mode === "room" ? form.room : "",
          requestId,
          quotedFee: quote.value.fee,
          ...(quote.value.urgentFee != null ? { quotedUrgentFee: quote.value.urgentFee } : {}),
          ...(screenshotId ? { pickupScreenshot: screenshotId } : {}),
          ...(shotIds.length ? { pickupScreenshots: shotIds } : {}),
        });
        submissionUncertain.value = false;
      } catch (e) {
        if ((e as { kind?: string }).kind === "business") { requestId = ""; submissionUncertain.value = false; void refreshQuote(); }
        else { submissionUncertain.value = true; toast("网络异常，请再次点击核对订单"); }
        return;
      }
    }
    const id = created.value.id;
    if (created.value.status === "pending_payment") {
      let payment: Awaited<ReturnType<typeof parcelApi.pay>>["payment"];
      try { payment = (await parcelApi.pay(id)).payment; }
      catch (e) { toast((e as Error)?.message || "支付发起失败，请在订单详情重试"); go(id); return; }
      if (payment) { try { await payWechat(payment); } catch { toast("未完成支付，可在订单详情继续支付"); } }
    }
    go(id);
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <view class="page parcel-page create-page">
    <view v-if="alertBanner" class="alert-banner" role="alert" @tap="hideAlertBanner">
      <view class="alert-banner__icon"><text>!</text></view>
      <view class="alert-banner__body">
        <text class="alert-banner__title">请完善以下信息后再提交</text>
        <text class="alert-banner__msg">{{ alertBanner }}</text>
      </view>
      <text class="alert-banner__close">✕</text>
    </view>

    <view v-if="loading" class="parcel-card parcel-empty"><text class="parcel-sub">正在加载服务…</text></view>
    <view v-else-if="failed" class="parcel-card parcel-empty" @tap="load"><view class="parcel-empty__badge">!</view><text class="parcel-empty__title">加载失败</text><text class="parcel-sub">点击重试</text></view>
    <view v-else-if="!entry?.enabled || !entry.open" class="parcel-card parcel-empty"><view class="parcel-empty__badge">休</view><text class="parcel-empty__title">当前暂未营业</text><text class="parcel-sub">暂不接受新单</text></view>
    <template v-else>
      <view class="create-head">
        <text class="create-head__kicker">校园跑腿服务</text>
        <text class="create-head__route">{{ station?.name || "选择取件地址" }} → {{ building?.name || "选择收货楼栋" }}</text>
      </view>

      <!-- 模块 1、2、3：取件地址、收货楼栋、送到哪里 -->
      <view class="parcel-card">
        <view class="card-bar-head">
          <view class="card-bar-head__left">
            <view class="card-bar-head__accent" />
            <text class="card-bar-head__title">取送地址</text>
          </view>
        </view>
        <view id="parcel-stationId" class="parcel-row" :class="{ 'field-invalid': messageFor('stationId') }">
          <text class="p-label">取件地址</text>
          <picker :disabled="immutable" :range="stations" range-key="name" @change="form.stationId = stations[Number($event.detail.value)]!.id">
            <view class="picker-trigger" :class="{ placeholder: !station }"><text>{{ station?.name || "请选择取件驿站" }}</text><text class="picker-caret">›</text></view>
          </picker>
        </view>
        <text v-if="messageFor('stationId')" class="field-message" role="alert">{{ messageFor("stationId") }}</text>

        <view id="parcel-buildingId" class="parcel-row" :class="{ 'field-invalid': messageFor('buildingId') }">
          <text class="p-label">收货楼栋</text>
          <picker :disabled="immutable" :range="entry.service.buildings" range-key="name" @change="form.buildingId = entry!.service.buildings[Number($event.detail.value)]!.id">
            <view class="picker-trigger" :class="{ placeholder: !building }"><text>{{ building?.name || "请选择收货楼栋" }}</text><text class="picker-caret">›</text></view>
          </picker>
        </view>
        <text v-if="messageFor('buildingId')" class="field-message" role="alert">{{ messageFor("buildingId") }}</text>

        <template v-if="building">
          <text id="parcel-mode" class="parcel-section" :class="{ 'field-invalid': messageFor('mode') }">送到哪里</text>
          <view class="mode-grid">
            <view v-for="m in modes" :key="m" class="mode-card" :class="{ active: form.mode === m, disabled: immutable }" @tap="!immutable && (form.mode = m)">
              <text class="mode-card__name">{{ modeLabels[m] }}</text>
              <text v-if="form.size" class="mode-card__price">
                ¥{{ money(allPackages.reduce((sum, p) => sum + (p.size ? entry!.service.prices[p.size][m] : 0), 0)) }}
              </text>
              <text v-else class="mode-card__hint">¥{{ yuanClean(entry.service.prices.small[m]) }} 起</text>
            </view>
          </view>
          <text v-if="messageFor('mode')" class="field-message" role="alert">{{ messageFor("mode") }}</text>
          <text v-if="form.mode === 'downstairs'" class="parcel-note">楼下交接点 · {{ building.point || "楼下门口" }}</text>
          <text v-if="form.mode === 'room'" class="parcel-note">{{ building.requirement || "由可进入该楼的同学直接送到寝室门口" }}</text>
        </template>
      </view>

      <!-- 模块 4：包裹清单（每件含规格、取件码、上传截图；下方「+ 添加新取件单」） -->
      <view id="parcel-size" class="parcel-card">
        <view class="card-bar-head">
          <view class="card-bar-head__left">
            <view class="card-bar-head__accent" />
            <text class="card-bar-head__title">包裹清单</text>
          </view>
          <text class="pkg-counter-text">已选 {{ packageCount }} 件 · 最多 {{ MAX_PACKAGES }} 件</text>
        </view>

        <view class="pkg-cards">
          <view
            v-for="(pkg, idx) in allPackages"
            :key="idx"
            class="pkg-card"
            :class="{ 'field-invalid': (idx === 0 && !!messageFor('size')) || !!messageFor(idx === 0 ? 'pickupCode' : (`pkg:${idx}` as Field)) }"
          >
            <view class="pkg-card__head">
              <view class="pkg-card__badge"><text>{{ idx + 1 }}</text></view>
              <view class="pkg-card__title-wrap">
                <text class="pkg-card__title">{{ pkg.size ? `${sizeLabels[pkg.size]}包裹` : `第 ${idx + 1} 件包裹` }}</text>
                <text class="pkg-card__meta">
                  {{
                    pkg.size
                      ? `${sizeLimits[pkg.size]}${form.mode ? ` · ¥${yuanClean(entry.service.prices[pkg.size][form.mode])}/件` : ""}`
                      : "请选择小件 / 中件 / 大件"
                  }}
                </text>
              </view>
              <view v-if="packageCount > 1 && !immutable" class="pkg-card__del" @tap="removePackage(idx)">
                <text>×</text>
              </view>
            </view>

            <!-- 子模块 1：规格选择 -->
            <view class="pkg-size-grid">
              <view
                v-for="s in sizes"
                :key="s"
                class="pkg-size-pill"
                :class="{ active: pkg.size === s, disabled: immutable }"
                @tap="setPackageSize(idx, s)"
              >
                <text class="pkg-size-pill__name">{{ sizeLabels[s] }}</text>
                <text class="pkg-size-pill__sub">
                  {{ form.mode ? `¥${yuanClean(entry.service.prices[s][form.mode])}/件` : sizeLimits[s] }}
                </text>
              </view>
            </view>
            <text v-if="idx === 0 && messageFor('size')" class="field-message" role="alert">{{ messageFor("size") }}</text>

            <!-- 子模块 2：取件码输入 -->
            <template v-if="hasPickupCodeField">
              <label
                :id="idx === 0 ? 'parcel-pickupCode' : 'parcel-pkg-' + idx"
                class="parcel-row pkg-card__code-row"
              >
                <text class="p-label">{{ pickupCodeLabel }}{{ pickupCodeRequired ? "" : "（选填）" }}</text>
                <input
                  :value="pkg.code"
                  :disabled="immutable"
                  :focus="focusedField === (idx === 0 ? 'pickupCode' : (`pkg:${idx}` as Field))"
                  @input="onPackageCodeInput(idx, $event)"
                  @blur="focusedField = undefined"
                  maxlength="120"
                  placeholder="上传截图自动识别或手动填写"
                />
              </label>
              <text v-if="messageFor(idx === 0 ? 'pickupCode' : (`pkg:${idx}` as Field))" class="field-message" role="alert">
                {{ messageFor(idx === 0 ? "pickupCode" : (`pkg:${idx}` as Field)) }}
              </text>
            </template>

            <!-- 子模块 3：本件截图上传（必传，带 OCR 自动识别） -->
            <view
              :id="idx === 0 ? 'parcel-shot' : 'parcel-shot-' + idx"
              class="pkg-shot-bar"
              :class="{ 'field-invalid': !!messageFor(idx === 0 ? 'shot' : (`shot:${idx}` as Field)) }"
            >
              <view
                v-if="!pkg.shot"
                class="pkg-shot-trigger"
                :class="{ disabled: immutable }"
                hover-class="pkg-shot-trigger--hover"
                @tap="pickPackageShot(idx)"
              >
                <view class="pkg-shot-trigger__left">
                  <view class="pkg-shot-trigger__icon">
                    <view class="pkg-shot-trigger__cam" />
                  </view>
                  <text class="pkg-shot-trigger__txt">上传本件取件截图</text>
                </view>
                <text class="pkg-shot-trigger__req">必传 · 自动识别</text>
              </view>
              <view v-else class="pkg-shot-preview">
                <view class="pkg-shot-thumb-wrap" @tap="previewShot(pkg.shot)">
                  <image class="pkg-shot-thumb" :src="pkg.shot" mode="aspectFill" />
                  <text class="pkg-shot-zoom">放大</text>
                </view>
                <view class="pkg-shot-info">
                  <text class="pkg-shot-status">{{ ocrBusyIndex === idx ? "正在识别取件码…" : "已上传本件截图，点击缩略图可放大" }}</text>
                  <view class="pkg-shot-ops">
                    <text v-if="!immutable" class="pkg-shot-op" @tap="pickPackageShot(idx)">重传</text>
                    <text v-if="!immutable" class="pkg-shot-op pkg-shot-op--del" @tap="removePackageShot(idx)">删除</text>
                  </view>
                </view>
              </view>
              <text v-if="messageFor(idx === 0 ? 'shot' : (`shot:${idx}` as Field))" class="field-message" role="alert">
                {{ messageFor(idx === 0 ? "shot" : (`shot:${idx}` as Field)) }}
              </text>
            </view>
          </view>
        </view>

        <text v-if="ocrNote" class="ocr-note">{{ ocrNote }}</text>

        <button
          v-if="hasPickupCodeField && packageCount < MAX_PACKAGES"
          class="add-pkg-btn"
          hover-class="add-pkg-btn--hover"
          :disabled="immutable"
          @tap="addPackage"
        >
          <view class="add-pkg-btn__icon" />
          <text class="add-pkg-btn__txt">添加新取件单</text>
        </button>

        <view v-for="f in otherStationFields" :key="f.key" style="margin-top: 12rpx">
          <label
            :id="'parcel-pf-' + f.key"
            class="parcel-row"
            :class="{ 'field-invalid': messageFor(`pf:${f.key}` as Field) }"
          >
            <text class="p-label">{{ f.label }}{{ f.required ? "" : "（选填）" }}</text>
            <input
              :value="fieldValue(f.key)"
              :disabled="immutable"
              :focus="focusedField === (`pf:${f.key}` as Field)"
              @input="onFieldInput(f.key, $event)"
              @blur="focusedField = undefined"
              maxlength="120"
              :placeholder="`填写${f.label}`"
            />
          </label>
          <text v-if="messageFor(`pf:${f.key}` as Field)" class="field-message" role="alert">
            {{ messageFor(`pf:${f.key}` as Field) }}
          </text>
        </view>
      </view>

      <!-- 模块 5：是否加急（参考图 2，后台 configuredUrgentFee > 0 时展示） -->
      <view v-if="configuredUrgentFee > 0" class="parcel-card urgent-card">
        <view class="urgent-row">
          <view class="urgent-row__left" @tap="showUrgentHelp">
            <text class="urgent-row__title">是否加急</text>
            <view class="urgent-help"><text>?</text></view>
          </view>
          <view class="urgent-row__right">
            <text class="urgent-row__fee" :class="{ active: form.urgent }">
              {{ form.urgent ? `+${yuanClean(configuredUrgentFee)} 元` : "0 元" }}
            </text>
            <switch
              :checked="form.urgent"
              :disabled="immutable"
              color="#07883b"
              @change="onUrgentChange"
            />
          </view>
        </view>
        <text class="urgent-card__sub">
          {{
            form.urgent
              ? `已加急：加急费 ¥${money(configuredUrgentFee)} 100% 归跑腿员，订单大厅优先置顶`
              : `开启加急 +¥${money(configuredUrgentFee)}/单，100% 归跑腿员，更快被抢单`
          }}
        </text>
      </view>

      <!-- 模块 6：跑腿优惠券 -->
      <view v-if="building" class="parcel-card">
        <view class="parcel-row coupon-card__row">
          <text class="p-label">跑腿优惠券</text>
          <picker :disabled="immutable" :range="couponOptions" range-key="name" @change="onCouponChange">
            <view class="picker-trigger" :class="{ 'picker-trigger--coupon': !!form.couponId, placeholder: !form.couponId && couponOptions.length <= 1 }">
              <text>{{ couponOptions.find((c) => c.id === form.couponId)?.name || (couponOptions.length > 1 ? `${couponOptions.length - 1} 张可用` : "暂无可用优惠券") }}</text>
              <text class="picker-caret">›</text>
            </view>
          </picker>
        </view>
        <text v-for="c in unavailableCoupons" :key="c.id" class="parcel-note">{{ c.name }} · {{ c.reason }}</text>
      </view>

      <!-- 模块 7：联系与收货信息 + 授权确认 -->
      <template v-if="selection">
        <view class="parcel-card">
          <view class="card-bar-head">
            <view class="card-bar-head__left">
              <view class="card-bar-head__accent" />
              <text class="card-bar-head__title">收货联系信息</text>
            </view>
          </view>
          <view v-for="f in visibleContactFields" :key="f.key">
            <label :id="'parcel-' + f.key" class="parcel-row" :class="{ 'field-invalid': messageFor(f.key) }">
              <text class="p-label">{{ f.label }}</text>
              <input v-model.trim="form[f.key]" :disabled="immutable" :focus="focusedField === f.key" @blur="focusedField = undefined" :type="f.type" :maxlength="f.limit" :placeholder="f.placeholder" />
            </label>
            <text v-if="messageFor(f.key)" class="field-message" role="alert">{{ messageFor(f.key) }}</text>
          </view>

          <text v-if="phoneTailWarning" class="shot-warn">{{ phoneTailWarning }}</text>

          <button class="extra-toggle" :disabled="immutable" :aria-expanded="extraOpen" @tap="extraOpen = !extraOpen">
            <text class="p-label">取件人与收货人不同？（选填）</text>
            <text class="extra-toggle__pill">{{ hasDifferentPickup ? "已填写 · " : "" }}{{ extraOpen ? "收起" : "展开" }}</text>
          </button>
          <template v-if="extraOpen">
            <view v-for="f in extraPickupFields" :key="f.key">
              <label :id="'parcel-' + f.key" class="parcel-row" :class="{ 'field-invalid': messageFor(f.key) }">
                <text class="p-label">{{ f.label }}</text>
                <input v-model.trim="form[f.key]" :disabled="immutable" :focus="focusedField === f.key" @blur="focusedField = undefined" :type="f.type" :maxlength="f.limit" :placeholder="f.placeholder" />
              </label>
              <text v-if="messageFor(f.key)" class="field-message" role="alert">{{ messageFor(f.key) }}</text>
            </view>
          </template>
        </view>

        <view id="parcel-authorized" class="parcel-card auth-card" :class="{ 'field-invalid': messageFor('authorized') }">
          <checkbox-group @change="form.authorized = !!$event.detail.value.length">
            <label class="auth-label">
              <checkbox value="yes" :checked="form.authorized" :disabled="immutable" color="#07883b" />
              <text class="auth-text">我授权跑腿员凭本单资料取件，包裹符合所选规格。</text>
            </label>
          </checkbox-group>
          <text v-if="messageFor('authorized')" class="field-message" role="alert">{{ messageFor("authorized") }}</text>
        </view>
      </template>

      <!-- 模块 8：校园快递代取价目表（参考图 3） -->
      <view class="parcel-card guide-card">
        <view class="guide-card__head">
          <text class="guide-card__title">校园快递代取价目表</text>
          <text class="guide-card__sub">不用跑太远，宿舍楼下帮你取</text>
        </view>
        <view class="guide-list">
          <view v-for="g in guideRows" :key="g.key" class="guide-row">
            <view class="guide-row__icon" :class="`guide-row__icon--${g.tone}`">
              <view class="guide-bag" />
            </view>
            <view class="guide-row__info">
              <text class="guide-row__name">{{ g.name }}</text>
              <text class="guide-row__desc">{{ g.desc }}</text>
            </view>
            <text class="guide-row__price">{{ g.price }}</text>
          </view>
          <view class="guide-row guide-row--service" @tap="serviceOpen = true">
            <view class="guide-row__icon guide-row__icon--slate">
              <view class="guide-bag" />
            </view>
            <view class="guide-row__info">
              <text class="guide-row__name">超重超大件</text>
              <text class="guide-row__desc">哑铃、小型冰箱、小型洗衣机</text>
            </view>
            <text class="guide-row__price guide-row__price--link">详询客服 ›</text>
          </view>
        </view>
        <text class="guide-card__note">重量和最长边按较高档计费；超 5 公斤、到付、需本人验身份及冷链件暂不承接。</text>
      </view>

      <text v-if="submissionUncertain" class="parcel-note" style="text-align: center">提交结果待确认，请点击下方按钮重试核对这笔订单。</text>

      <!-- 费用明细弹层 -->
      <view v-if="detailOpen && quote" class="p-mask" style="z-index: 40" @tap="detailOpen = false" />
      <view v-if="detailOpen && quote" class="fee-sheet">
        <view class="fee-sheet__head"><text class="fee-sheet__title">费用明细{{ packageCount > 1 ? `（共 ${packageCount} 件）` : "" }}</text><text class="fee-sheet__close" @tap="detailOpen = false">收起</text></view>
        <template v-if="quote.packages && quote.packages.length > 1">
          <view v-for="(p, i) in quote.packages" :key="i" class="fee-sheet__row">
            <text class="fee-sheet__label">包裹 #{{ i + 1 }} · {{ sizeLabels[p.size] }}</text>
            <text class="fee-sheet__val">¥{{ money(p.fee || 0) }}</text>
          </view>
        </template>
        <view class="fee-sheet__row"><text class="fee-sheet__label">基础服务费</text><text class="fee-sheet__val">¥{{ money(quote.fee) }}</text></view>
        <view v-if="(quote.urgentFee || 0) > 0" class="fee-sheet__row">
          <text class="fee-sheet__label">加急配送费（100%归跑腿员）</text>
          <text class="fee-sheet__val">+¥{{ money(quote.urgentFee || 0) }}</text>
        </view>
        <view class="fee-sheet__row"><text class="fee-sheet__label">优惠券（仅抵基础费）</text><text class="fee-sheet__val" :class="{ 'is-discount': quote.discount > 0 }">{{ quote.discount > 0 ? "-¥" + money(quote.discount) : "¥0.00" }}</text></view>
        <view class="fee-sheet__row fee-sheet__row--total"><text class="fee-sheet__label">合计应付</text><text class="fee-sheet__total">¥{{ money(safePayable) }}</text></view>
      </view>

      <!-- 模块 9：底部固定双行提交栏（参考图 4） -->
      <view class="create-dock">
        <view class="create-dock__top">
          <view class="create-dock__left">
            <template v-if="quote">
              <text class="create-dock__lbl">合计</text>
              <text class="create-dock__yen">¥</text>
              <text class="create-dock__num">{{ money(safePayable) }}</text>
              <view class="detail-trigger" @tap="toggleDetail"><text>明细</text><text class="detail-trigger__arrow">{{ detailOpen ? "▾" : "▴" }}</text></view>
            </template>
            <text v-else-if="selection && !quoting" class="create-dock__retry" @tap="refreshQuote">报价失败，点此重试</text>
            <text v-else class="create-dock__placeholder">{{ quoting ? "正在报价…" : "请选择驿站、楼栋与规格" }}</text>
          </view>
          <view class="create-dock__right">
            <text v-if="quote && quote.discount > 0" class="create-dock__saved">已减 ¥{{ money(quote.discount) }}</text>
            <text class="create-dock__count">共 {{ packageCount }} 件</text>
          </view>
        </view>
        <button class="primary-btn create-dock__submit" :disabled="busy || quoting" @tap="submit">
          {{ busy ? "处理中…" : submissionUncertain ? "核对订单" : created ? "继续处理订单" : !selection ? "请先完善取送与包裹信息" : quoting ? "正在报价…" : !quote ? "重新获取报价" : safePayable === 0 ? "确认提交（免费发布）" : "确认提交" }}
        </button>
      </view>

      <PhotoLightbox :visible="lightboxOpen" :urls="shots" :initial-index="lightboxIndex" @close="lightboxOpen = false" />
      <ServiceSheet :visible="serviceOpen" @close="serviceOpen = false" />
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.create-page { padding-bottom: calc(256rpx + env(safe-area-inset-bottom)); }
.alert-banner { position: fixed; top: 20rpx; left: 22rpx; right: 22rpx; z-index: 90; padding: 26rpx 28rpx; border-radius: 26rpx; background: linear-gradient(135deg, #d92d20 0%, #ea580c 100%); color: #fff; box-shadow: 0 20rpx 48rpx rgba(217, 45, 32, 0.42); display: flex; align-items: center; gap: 18rpx; }
.alert-banner__icon { width: 56rpx; height: 56rpx; border-radius: 50%; background: rgba(255, 255, 255, 0.24); font-size: 34rpx; font-weight: 900; display: flex; align-items: center; justify-content: center; flex: none; }
.alert-banner__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6rpx; }
.alert-banner__title { font-size: 22rpx; font-weight: 700; color: rgba(255, 255, 255, 0.9); }
.alert-banner__msg { font-size: 30rpx; font-weight: 800; color: #fff; line-height: 1.35; }
.alert-banner__close { font-size: 30rpx; font-weight: 700; opacity: 0.9; padding: 8rpx; flex: none; }
.create-head { padding: 6rpx 6rpx 22rpx; }
.create-head__kicker { display: block; font-size: 22rpx; font-weight: 700; color: $p-brand; letter-spacing: 1rpx; }
.create-head__route { display: block; margin-top: 6rpx; font-size: 36rpx; font-weight: 800; color: $p-deep; }
.card-bar-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; margin-bottom: 16rpx; }
.card-bar-head__left { display: flex; align-items: center; gap: 12rpx; }
.card-bar-head__accent { width: 8rpx; height: 30rpx; border-radius: 999rpx; background: $p-brand; }
.card-bar-head__title { font-size: 30rpx; font-weight: 800; color: $p-deep; }
.pkg-counter-text { font-size: 24rpx; font-weight: 700; color: $p-brand; }
.picker-trigger { display: inline-flex; align-items: center; justify-content: flex-end; gap: 8rpx; font-size: 28rpx; font-weight: 700; color: $p-ink; }
.picker-trigger--coupon { color: $p-money; }
.picker-trigger.placeholder { color: #93a198; font-weight: 500; }
.picker-caret { font-size: 32rpx; color: #93a198; line-height: 1; }
.mode-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14rpx; }
.mode-card { padding: 22rpx 20rpx; border-radius: 20rpx; background: #f5f8f6; border: 2rpx solid #e4ece6; display: flex; align-items: center; justify-content: space-between; gap: 10rpx; }
.mode-card.active { background: #eaf7ef; border-color: $p-brand; box-shadow: 0 6rpx 16rpx rgba(7, 136, 59, 0.12); }
.mode-card.disabled { opacity: 0.6; }
.mode-card__name { font-size: 28rpx; font-weight: 800; color: $p-ink; }
.mode-card__price { font-size: 30rpx; font-weight: 800; color: $p-money; font-variant-numeric: tabular-nums; }
.mode-card__hint { font-size: 23rpx; font-weight: 700; color: $p-sub; }

.pkg-cards { display: flex; flex-direction: column; gap: 18rpx; }
.pkg-card { padding: 22rpx; border-radius: 22rpx; background: #fbfdfb; border: 2rpx solid #dfe9e2; }
.pkg-card__head { display: flex; align-items: center; gap: 16rpx; margin-bottom: 16rpx; }
.pkg-card__badge { width: 52rpx; height: 52rpx; border-radius: 14rpx; background: #e8f6ee; color: $p-brand; font-size: 26rpx; font-weight: 800; display: flex; align-items: center; justify-content: center; flex: none; }
.pkg-card__title-wrap { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.pkg-card__title { font-size: 29rpx; font-weight: 800; color: $p-deep; line-height: 1.25; }
.pkg-card__meta { font-size: 22rpx; color: $p-sub; line-height: 1.3; }
.pkg-card__del { width: 56rpx; height: 56rpx; border-radius: 16rpx; background: #ffeceb; color: #e5484d; font-size: 34rpx; font-weight: 700; display: flex; align-items: center; justify-content: center; flex: none; }
.pkg-size-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10rpx; margin-bottom: 10rpx; }
.pkg-size-pill { padding: 14rpx 8rpx; border-radius: 16rpx; background: #fff; border: 2rpx solid #e0e9e3; display: flex; flex-direction: column; align-items: center; gap: 4rpx; }
.pkg-size-pill.active { background: #eaf7ef; border-color: $p-brand; box-shadow: 0 4rpx 12rpx rgba(7, 136, 59, 0.1); }
.pkg-size-pill.disabled { opacity: 0.6; }
.pkg-size-pill__name { font-size: 26rpx; font-weight: 800; color: $p-ink; }
.pkg-size-pill.active .pkg-size-pill__name { color: $p-deep; }
.pkg-size-pill__sub { font-size: 20rpx; font-weight: 700; color: $p-money; }
.pkg-card__code-row { border-bottom: 1px solid #edf3ee; padding: 14rpx 0; }
.pkg-shot-bar { margin-top: 14rpx; }
.pkg-shot-trigger { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; min-height: 82rpx; padding: 12rpx 18rpx; border-radius: 16rpx; background: #f3f7ff; border: 2rpx dashed #93b8f5; box-sizing: border-box; transition: background-color 0.15s ease; }
.pkg-shot-trigger--hover, .pkg-shot-trigger:active { background: #e7f0ff; }
.pkg-shot-trigger.disabled { opacity: 0.55; }
.pkg-shot-trigger__left { display: flex; align-items: center; gap: 14rpx; min-width: 0; }
.pkg-shot-trigger__icon { width: 48rpx; height: 48rpx; border-radius: 12rpx; background: #dceaff; display: flex; align-items: center; justify-content: center; flex: none; }
.pkg-shot-trigger__cam { position: relative; width: 28rpx; height: 20rpx; border: 3rpx solid #2563eb; border-radius: 5rpx; box-sizing: border-box; margin-top: 3rpx; }
.pkg-shot-trigger__cam::before { content: ""; position: absolute; top: -6rpx; left: 50%; transform: translateX(-50%); width: 12rpx; height: 4rpx; border-radius: 3rpx 3rpx 0 0; background: #2563eb; }
.pkg-shot-trigger__cam::after { content: ""; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 8rpx; height: 8rpx; border-radius: 50%; background: #2563eb; }
.pkg-shot-trigger__txt { font-size: 25rpx; font-weight: 700; color: #1d4ed8; }
.pkg-shot-trigger__req { flex: none; font-size: 20rpx; font-weight: 800; color: #fff; background: #ea580c; padding: 6rpx 14rpx; border-radius: 999rpx; white-space: nowrap; }
.pkg-shot-preview { display: flex; align-items: center; gap: 16rpx; padding: 12rpx 14rpx; border-radius: 16rpx; background: #f3faf5; border: 1px solid #d5ecdc; }
.pkg-shot-thumb-wrap { position: relative; width: 108rpx; height: 108rpx; border-radius: 14rpx; overflow: hidden; flex: none; background: #e6f0ea; }
.pkg-shot-thumb { width: 100%; height: 100%; display: block; }
.pkg-shot-zoom { position: absolute; left: 0; right: 0; bottom: 0; text-align: center; font-size: 18rpx; font-weight: 700; color: #fff; background: rgba(15, 23, 42, 0.58); padding: 2rpx 0; }
.pkg-shot-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10rpx; }
.pkg-shot-status { font-size: 22rpx; color: $p-deep-mid; line-height: 1.4; }
.pkg-shot-ops { display: flex; align-items: center; gap: 18rpx; }
.pkg-shot-op { font-size: 22rpx; font-weight: 700; color: $p-brand; }
.pkg-shot-op--del { color: #b53216; }
.ocr-note { display: block; margin-top: 14rpx; padding: 12rpx 16rpx; border-radius: 14rpx; background: #edf8f1; color: $p-deep-mid; font-size: 22rpx; font-weight: 600; line-height: 1.45; }
.add-pkg-btn { width: 100%; margin: 20rpx 0 0; min-height: 88rpx; padding: 0 24rpx; border-radius: 999rpx; background: linear-gradient(180deg, #effbf3 0%, #e1f5e8 100%); border: 2rpx solid $p-brand; color: $p-brand-ink; font-size: 28rpx; font-weight: 800; line-height: 1; display: flex; align-items: center; justify-content: center; gap: 12rpx; box-shadow: 0 6rpx 16rpx rgba(22, 158, 75, 0.12); box-sizing: border-box; }
.add-pkg-btn::after { border: none; }
.add-pkg-btn--hover, .add-pkg-btn:active { background: #d6f1e0; box-shadow: none; }
.add-pkg-btn[disabled] { opacity: 0.55; box-shadow: none; background: #edf5ef; color: $p-brand-ink; border-color: $p-border-strong; }
.add-pkg-btn__icon { position: relative; width: 38rpx; height: 38rpx; border-radius: 50%; background: $p-brand; flex: none; }
.add-pkg-btn__icon::before, .add-pkg-btn__icon::after { content: ""; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); background: #fff; border-radius: 999rpx; }
.add-pkg-btn__icon::before { width: 18rpx; height: 4rpx; }
.add-pkg-btn__icon::after { width: 4rpx; height: 18rpx; }
.add-pkg-btn__txt { font-size: 28rpx; font-weight: 800; color: $p-brand-ink; line-height: 1; }

.urgent-card { padding: 24rpx 26rpx; }
.urgent-row { display: flex; align-items: center; justify-content: space-between; gap: 16rpx; }
.urgent-row__left { display: flex; align-items: center; gap: 10rpx; }
.urgent-row__title { font-size: 30rpx; font-weight: 800; color: $p-deep; }
.urgent-help { width: 34rpx; height: 34rpx; border-radius: 50%; background: #e8eef0; color: $p-sub; font-size: 22rpx; font-weight: 800; display: flex; align-items: center; justify-content: center; }
.urgent-row__right { display: flex; align-items: center; gap: 16rpx; }
.urgent-row__fee { font-size: 28rpx; font-weight: 700; color: $p-sub; font-variant-numeric: tabular-nums; }
.urgent-row__fee.active { color: $p-money; font-weight: 800; }
.urgent-card__sub { display: block; margin-top: 10rpx; font-size: 22rpx; color: $p-sub; line-height: 1.45; }

.coupon-card__row { border-bottom: none; padding: 6rpx 0; }
.shot-warn { display: block; margin-top: 10rpx; padding: 12rpx 16rpx; border-radius: 14rpx; background: #fff7ed; color: #b54708; font-size: 22rpx; line-height: 1.45; }
.extra-toggle { width: 100%; min-height: 82rpx; display: flex; align-items: center; justify-content: space-between; gap: 12rpx; padding: 12rpx 0; margin-top: 6rpx; background: transparent; text-align: left; border: none; }
.extra-toggle::after { border: none; }
.extra-toggle__pill { font-size: 23rpx; font-weight: 700; color: $p-brand; background: #eaf7ef; padding: 6rpx 16rpx; border-radius: 999rpx; }
.auth-card { padding: 26rpx 28rpx; background: #d4f0df; border: 2rpx solid #3ca668; box-shadow: 0 8rpx 22rpx rgba(7, 136, 59, 0.14); }
.auth-label { display: flex; align-items: flex-start; gap: 14rpx; }
.auth-text { font-size: 26rpx; font-weight: 800; color: #0a361d; line-height: 1.5; }

.guide-card { padding: 28rpx 24rpx 24rpx; }
.guide-card__head { text-align: center; margin-bottom: 22rpx; }
.guide-card__title { display: block; font-size: 32rpx; font-weight: 800; color: #0c6b3d; }
.guide-card__sub { display: block; margin-top: 6rpx; font-size: 23rpx; color: $p-sub; }
.guide-list { display: flex; flex-direction: column; gap: 14rpx; }
.guide-row { display: flex; align-items: center; gap: 18rpx; padding: 20rpx 22rpx; border-radius: 22rpx; background: linear-gradient(90deg, #dffdf1 0%, #effef8 100%); }
.guide-row__icon { width: 72rpx; height: 72rpx; border-radius: 18rpx; background: #fff; display: flex; align-items: center; justify-content: center; flex: none; box-shadow: 0 4rpx 12rpx rgba(12, 107, 61, 0.08); }
.guide-bag { width: 32rpx; height: 32rpx; border-radius: 8rpx; border: 4rpx solid currentColor; position: relative; box-sizing: border-box; }
.guide-bag::before { content: ""; position: absolute; top: -10rpx; left: 50%; transform: translateX(-50%); width: 16rpx; height: 10rpx; border: 4rpx solid currentColor; border-bottom: none; border-radius: 8rpx 8rpx 0 0; box-sizing: border-box; }
.guide-row__icon--blue { color: #2563eb; }
.guide-row__icon--amber { color: #d97706; }
.guide-row__icon--green { color: #0f766e; }
.guide-row__icon--slate { color: #64748b; }
.guide-row__info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.guide-row__name { font-size: 28rpx; font-weight: 800; color: $p-deep; }
.guide-row__desc { font-size: 22rpx; color: $p-sub; line-height: 1.4; }
.guide-row__price { flex: none; font-size: 25rpx; font-weight: 800; color: #0c6b3d; white-space: nowrap; }
.guide-row__price--link { color: $p-brand; }
.guide-card__note { display: block; margin-top: 16rpx; font-size: 21rpx; color: $p-sub; line-height: 1.5; text-align: center; }

.fee-sheet { position: fixed; left: 20rpx; right: 20rpx; bottom: calc(210rpx + env(safe-area-inset-bottom)); background: #fff; border-radius: 26rpx; padding: 26rpx 28rpx 22rpx; box-shadow: 0 18rpx 44rpx rgba(15, 23, 42, 0.16); z-index: 45; }
.fee-sheet__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16rpx; }
.fee-sheet__title { font-size: 28rpx; font-weight: 800; color: $p-deep; }
.fee-sheet__close { font-size: 24rpx; font-weight: 700; color: $p-sub; padding: 4rpx 8rpx; }
.fee-sheet__row { display: flex; align-items: center; justify-content: space-between; padding: 12rpx 0; }
.fee-sheet__row--total { margin-top: 8rpx; padding-top: 18rpx; border-top: 2rpx solid #edf3ee; }
.fee-sheet__label { font-size: 26rpx; color: $p-sub; }
.fee-sheet__val { font-size: 27rpx; font-weight: 700; color: $p-ink; font-variant-numeric: tabular-nums; }
.fee-sheet__val.is-discount { color: $p-money; }
.fee-sheet__total { font-size: 34rpx; font-weight: 800; color: $p-money; font-variant-numeric: tabular-nums; }

.create-dock { position: fixed; left: 0; right: 0; bottom: 0; z-index: 35; background: rgba(255, 255, 255, 0.98); backdrop-filter: blur(12px); border-top: 1px solid #e4ece6; padding: 16rpx 28rpx calc(20rpx + env(safe-area-inset-bottom)); box-shadow: 0 -10rpx 30rpx rgba(15, 23, 42, 0.08); display: flex; flex-direction: column; gap: 14rpx; }
.create-dock__top { display: flex; align-items: baseline; justify-content: space-between; gap: 12rpx; }
.create-dock__left { display: flex; align-items: baseline; gap: 6rpx; min-width: 0; }
.create-dock__lbl { font-size: 26rpx; font-weight: 700; color: $p-ink; margin-right: 4rpx; }
.create-dock__yen { font-size: 28rpx; font-weight: 800; color: #e53935; }
.create-dock__num { font-size: 46rpx; font-weight: 800; color: #e53935; line-height: 1; font-variant-numeric: tabular-nums; }
.detail-trigger { display: inline-flex; align-items: center; gap: 4rpx; margin-left: 10rpx; padding: 4rpx 14rpx; border-radius: 999rpx; background: #edf5ef; font-size: 22rpx; font-weight: 700; color: $p-deep; }
.detail-trigger__arrow { font-size: 20rpx; color: $p-brand; }
.create-dock__right { display: flex; align-items: baseline; gap: 12rpx; flex: none; }
.create-dock__saved { font-size: 22rpx; font-weight: 700; color: $p-money; }
.create-dock__count { font-size: 25rpx; font-weight: 700; color: $p-sub; }
.create-dock__placeholder { font-size: 25rpx; font-weight: 700; color: $p-sub; }
.create-dock__retry { font-size: 25rpx; font-weight: 700; color: $p-brand; }
.create-dock__submit { width: 100%; margin: 0; min-height: 92rpx; border-radius: 999rpx; font-size: 31rpx; font-weight: 800; letter-spacing: 1rpx; box-shadow: 0 10rpx 24rpx rgba(7, 136, 59, 0.24); }
.field-invalid { background: #fff6ef; box-shadow: inset 6rpx 0 $p-money; padding-left: 14rpx; border-radius: 12rpx; }
.field-message { color: #b53216; font-size: 23rpx; font-weight: 600; display: block; margin: 6rpx 0 12rpx; }
</style>
