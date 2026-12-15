<script setup lang="ts">
import { onLoad } from "@dcloudio/uni-app";
import { computed, nextTick, reactive, ref, watch } from "vue";
import { api } from "../../api";
import { parcelApi, type Entry, type ParcelCoupon, type ParcelMode, type ParcelOrder, type ParcelQuote, type ParcelSize, type QuoteInput } from "../../api/parcel";
import { useSessionStore } from "../../stores/session";
import { choosePhoto, choosePhotos, ocrPickupPhoto, uploadParcelPhoto } from "./media";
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
  floor: "", room: "", authorized: false,
});
const busy = ref(false);
const shots = ref<string[]>([]);
const shot = computed({
  get: () => shots.value[0] || "",
  set: (v: string) => {
    shots.value = v ? [v] : [];
  },
});
const uploadedShotIds = new Map<string, string>();
const lightboxOpen = ref(false);
const lightboxIndex = ref(0);
const ocrBusy = ref(false);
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
const extraPackages = ref<Array<{ size: ParcelSize; code: string }>>([]);
const allPackages = computed(() => [
  { size: form.size, code: form.pickupCode },
  ...extraPackages.value,
]);
const packageCount = computed(() => 1 + extraPackages.value.length);
const isMultiPackage = computed(() => extraPackages.value.length > 0);
const pickupCodeLabel = computed(() => stationFields.value.find((f) => f.key === "pickupCode")?.label || "取件码");
const otherStationFields = computed(() => stationFields.value.filter((f) => f.key !== "pickupCode"));
const pickupCodeRequired = computed(() => !!stationFields.value.find((f) => f.key === "pickupCode")?.required);

function addPackage() {
  if (immutable.value || packageCount.value >= MAX_PACKAGES) return;
  if (!form.size) form.size = "small";
  const fallbackSize = (extraPackages.value[extraPackages.value.length - 1]?.size || form.size || "small") as ParcelSize;
  extraPackages.value.push({ size: fallbackSize, code: "" });
}
function resetToSinglePackage() {
  if (immutable.value) return;
  extraPackages.value = [];
}
function removePackage(index: number) {
  if (immutable.value || packageCount.value <= 1) return;
  if (index === 0) {
    const next = extraPackages.value.shift();
    if (next) {
      form.size = next.size;
      form.pickupCode = next.code;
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
const unavailableCoupons = computed(() => owned.value.map((c) => ({ id: c.id, name: c.name, reason: couponReason(c) })).filter((c) => c.reason));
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

function fillRecognizedCode(code: string): boolean {
  const c = code.trim();
  if (!c) return false;
  const existing = new Set(allPackages.value.map((p) => p.code.trim()).filter(Boolean));
  if (existing.has(c)) return false;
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
    extraPackages.value.push({ size: fallbackSize, code: c });
    return true;
  }
  return false;
}

async function pickShot() {
  if (immutable.value) return;
  const remain = MAX_PACKAGES - shots.value.length;
  if (remain <= 0) { toast(`最多上传 ${MAX_PACKAGES} 张取件截图`); return; }
  let picked: string[] = [];
  try {
    picked = typeof choosePhotos === "function"
      ? await choosePhotos(Math.min(9, remain))
      : [await choosePhoto(false)].filter(Boolean);
  } catch { return; }
  picked = picked.filter((p) => !!p && !shots.value.includes(p)).slice(0, remain);
  if (!picked.length) return;
  shots.value = [...shots.value, ...picked];
  screenshotId = "";
  const version = ++shotVersion;
  ocrBusy.value = true;
  try {
    const addedCodes: string[] = [];
    let matchedPhoneTail = "";
    let anyAvailable = false;
    let lastMsg = "";
    for (const path of picked) {
      const res = await ocrPickupPhoto(path);
      if (version !== shotVersion) return;
      if (res.available) anyAvailable = true;
      if (res.message) lastMsg = res.message;
      const codes = res.pickupCodes?.length ? res.pickupCodes : res.pickupCode ? [res.pickupCode] : [];
      if (hasPickupCodeField.value) {
        for (const c of codes) {
          if (fillRecognizedCode(c)) addedCodes.push(c);
        }
      }
      if (res.phone) {
        if (!form.contactPhone) form.contactPhone = res.phone;
        else if (form.contactPhone !== res.phone) { extraOpen.value = true; form.pickupPhone = res.phone; }
      }
      if (res.phoneTail) {
        ocrPhoneTail.value = res.phoneTail;
        matchedPhoneTail = res.phoneTail;
      }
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
      ocrNote.value = !anyAvailable ? lastMsg || "暂无法自动识别，请手动填写取件码" : "未识别到新取件码，请手动核对填写";
    }
  } finally {
    if (version === shotVersion) ocrBusy.value = false;
  }
}

const previewShot = (currentPath?: string) => {
  if (!shots.value.length) return;
  const idx = currentPath ? shots.value.indexOf(currentPath) : 0;
  lightboxIndex.value = idx >= 0 ? idx : 0;
  lightboxOpen.value = true;
};
const removeShotAt = (idx: number) => {
  if (immutable.value) return;
  const removed = shots.value[idx];
  if (removed) uploadedShotIds.delete(removed);
  shots.value = shots.value.filter((_, i) => i !== idx);
  if (!shots.value.length) {
    shotVersion++;
    screenshotId = "";
    ocrBusy.value = false;
    ocrNote.value = "";
    ocrPhoneTail.value = "";
  }
};
const removeShot = () => {
  shotVersion++;
  shots.value = [];
  uploadedShotIds.clear();
  screenshotId = "";
  ocrBusy.value = false;
  ocrNote.value = "";
  ocrPhoneTail.value = "";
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

type Field = keyof typeof form | `pf:${string}` | `pkg:${number}`;
interface FormProblem { field: Field; message: string; }
const phonePattern = /^1\d{10}$/;
const firstProblem = computed<FormProblem | undefined>(() => {
  if (!station.value) return { field: "stationId", message: "请选择取件地点" };
  if (!form.size) return { field: "size", message: "请选择包裹规格" };
  if (!building.value) return { field: "buildingId", message: "请选择收货楼栋" };
  if (!modes.value.includes(form.mode as ParcelMode)) return { field: "mode", message: "请选择送到楼下或寝室" };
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
  if (!form.contactName.trim()) return { field: "contactName", message: "请填写联系人姓名" };
  if (!phonePattern.test(form.contactPhone)) return { field: "contactPhone", message: "请填写有效的手机号" };
  if (form.mode === "room" && !form.floor.trim()) return { field: "floor", message: "请填写收货楼层" };
  if (form.mode === "room" && !form.room.trim()) return { field: "room", message: "请填写寝室号" };
  if (form.pickupPhone && !phonePattern.test(form.pickupPhone)) return { field: "pickupPhone", message: "请填写有效的取件手机号" };
  if (!form.authorized) return { field: "authorized", message: "请先确认授权跑腿员取件" };
});

const markedField = ref<Field>();
const focusedField = ref<Field>();
const shownProblem = computed(() => (firstProblem.value?.field === markedField.value ? firstProblem.value : undefined));
const messageFor = (field: Field) => (shownProblem.value?.field === field ? shownProblem.value.message : "");
watch(firstProblem, (problem) => { if (problem?.field !== markedField.value) markedField.value = undefined; });

async function mark(problem: FormProblem) {
  toast(problem.message);
  markedField.value = problem.field;
  focusedField.value = undefined;
  if (problem.field === "pickupPhone" || problem.field === "pickupName") extraOpen.value = true;
  await nextTick();
  const domId = problem.field.startsWith("pf:")
    ? "parcel-pf-" + problem.field.slice(3)
    : problem.field.startsWith("pkg:")
      ? "parcel-pkg-" + problem.field.slice(4)
      : "parcel-" + problem.field;
  uni.pageScrollTo({ selector: "#" + domId, offsetTop: -16, duration: 180 });
  if (!["stationId", "size", "buildingId", "mode", "authorized"].includes(problem.field)) focusedField.value = problem.field;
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
          for (const p of shots.value) {
            let sid = uploadedShotIds.get(p);
            if (!sid) {
              sid = await uploadParcelPhoto(null, p, "screenshot");
              uploadedShotIds.set(p, sid);
            }
            shotIds.push(sid);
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
      const itemsPayload =
        hasPickupCodeField.value && isMultiPackage.value
          ? allPackages.value.map((p) => ({ size: p.size as ParcelSize, code: p.code.trim() }))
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
          requestId, quotedFee: quote.value.fee, ...(screenshotId ? { pickupScreenshot: screenshotId } : {}), ...(shotIds.length ? { pickupScreenshots: shotIds } : {}),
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
  <view class="page parcel-page parcel-page--dock">
    <view v-if="loading" class="parcel-card parcel-empty"><text class="parcel-sub">正在加载服务…</text></view>
    <view v-else-if="failed" class="parcel-card parcel-empty" @tap="load"><view class="parcel-empty__badge">!</view><text class="parcel-empty__title">加载失败</text><text class="parcel-sub">点击重试</text></view>
    <view v-else-if="!entry?.enabled || !entry.open" class="parcel-card parcel-empty"><view class="parcel-empty__badge">休</view><text class="parcel-empty__title">当前暂未营业</text><text class="parcel-sub">暂不接受新单</text></view>
    <template v-else>
      <view class="create-head">
        <text class="create-head__kicker">校园跑腿服务</text>
        <text class="create-head__route">{{ station?.name || "选择取件驿站" }} → {{ building?.name || "选择收货楼栋" }}</text>
      </view>

      <view class="parcel-card">
        <text class="parcel-card-title">取送服务</text>
        <view id="parcel-stationId" class="parcel-row" :class="{ 'field-invalid': messageFor('stationId') }">
          <text class="p-label">取件驿站</text>
          <picker :disabled="immutable" :range="stations" range-key="name" @change="form.stationId = stations[Number($event.detail.value)]!.id">
            <view class="picker-trigger" :class="{ placeholder: !station }"><text>{{ station?.name || "请选择驿站" }}</text><text class="picker-caret">›</text></view>
          </picker>
        </view>
        <text v-if="messageFor('stationId')" class="field-message" role="alert">{{ messageFor("stationId") }}</text>

        <view id="parcel-buildingId" class="parcel-row" :class="{ 'field-invalid': messageFor('buildingId') }">
          <text class="p-label">收货楼栋</text>
          <picker :disabled="immutable" :range="entry.service.buildings" range-key="name" @change="form.buildingId = entry!.service.buildings[Number($event.detail.value)]!.id">
            <view class="picker-trigger" :class="{ placeholder: !building }"><text>{{ building?.name || "请选择楼栋" }}</text><text class="picker-caret">›</text></view>
          </picker>
        </view>
        <text v-if="messageFor('buildingId')" class="field-message" role="alert">{{ messageFor("buildingId") }}</text>

        <view class="section-head">
          <text id="parcel-size" class="parcel-section" :class="{ 'field-invalid': messageFor('size') }">{{ isMultiPackage ? `包裹规格（共 ${packageCount} 件）` : "包裹规格" }}</text>
          <text v-if="hasPickupCodeField && packageCount < MAX_PACKAGES" class="add-pkg-link" @tap="addPackage">+ 多件同取（最多 {{ MAX_PACKAGES }} 件）</text>
        </view>
        <view v-if="!isMultiPackage" class="size-grid">
          <view v-for="s in sizes" :key="s" class="size-card" :class="{ active: form.size === s, disabled: immutable }" @tap="!immutable && (form.size = s)">
            <text class="size-card__name">{{ sizeLabels[s] }}</text>
            <text class="size-card__limit">{{ sizeLimits[s] }}</text>
          </view>
        </view>
        <view v-else class="pkg-summary-note">
          <text>{{ selection ? `已添加 ${packageCount} 件包裹，可在下方为每件独立选择规格并填写取件码（按件计费）。` : `已添加 ${packageCount} 件包裹，请先选好收货楼栋与送达方式，随后在下方逐件调整规格并填写取件码。` }}</text>
          <text v-if="!immutable" class="pkg-summary-note__reset" @tap="resetToSinglePackage">切回单件</text>
        </view>
        <text v-if="messageFor('size')" class="field-message" role="alert">{{ messageFor("size") }}</text>
        <text class="parcel-note">重量和最长边按较高档计费；超 5 公斤、到付、需本人验身份及冷链件暂不承接。</text>

        <template v-if="building">
          <text id="parcel-mode" class="parcel-section" :class="{ 'field-invalid': messageFor('mode') }">送到哪里</text>
          <view class="mode-grid">
            <view v-for="m in modes" :key="m" class="mode-card" :class="{ active: form.mode === m, disabled: immutable }" @tap="!immutable && (form.mode = m)">
              <text class="mode-card__name">{{ modeLabels[m] }}</text>
              <text v-if="form.size" class="mode-card__price">
                ¥{{ money(allPackages.reduce((sum, p) => sum + (p.size ? entry!.service.prices[p.size][m] : 0), 0)) }}
              </text>
              <text v-else class="mode-card__hint">先选规格看报价</text>
            </view>
          </view>
          <text v-if="messageFor('mode')" class="field-message" role="alert">{{ messageFor("mode") }}</text>
          <text v-if="form.mode === 'downstairs'" class="parcel-note">楼下交接点 · {{ building.point || "楼下门口" }}</text>
          <text v-if="form.mode === 'room'" class="parcel-note">{{ building.requirement || "由可进入该楼的同学直接送到寝室门口" }}</text>

          <view class="coupon-inline">
            <view class="parcel-row coupon-inline__row">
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
        </template>
      </view>

      <template v-if="selection">
        <view class="parcel-card">
          <text class="parcel-card-title">取件与收货信息</text>
          <view class="shot-box">
            <view v-if="!shots.length" class="shot-upload" :class="{ disabled: immutable }" @tap="pickShot">
              <view class="shot-upload__icon">+</view>
              <view class="shot-upload__copy">
                <text class="shot-upload__title">{{ hasPickupCodeField ? "上传取件短信 / 菜鸟截图（支持多张）" : "上传取货凭证截图（选填）" }}</text>
                <text class="shot-upload__sub">{{ hasPickupCodeField ? "支持一次选多张或单图多码自动识别，自动填入取件码" : "可上传订单截图，方便跑腿员核对取货" }}</text>
              </view>
              <text class="shot-upload__cta">去上传</text>
            </view>
            <view v-else class="shot-multi">
              <view class="shot-multi__head">
                <text class="p-shot-title">取件截图（{{ shots.length }}/{{ MAX_PACKAGES }}）</text>
                <text v-if="!immutable" class="shot-multi__clear" @tap="removeShot">清空</text>
              </view>
              <scroll-view scroll-x class="shot-strip">
                <view class="shot-strip__row">
                  <view v-for="(sPath, sIdx) in shots" :key="sPath" class="shot-tile">
                    <image class="shot-tile__img" :src="sPath" mode="aspectFill" @tap="previewShot(sPath)" />
                    <text v-if="!immutable" class="shot-tile__del" @tap.stop="removeShotAt(sIdx)">✕</text>
                  </view>
                  <view v-if="!immutable && shots.length < MAX_PACKAGES" class="shot-tile shot-tile--add" @tap="pickShot">
                    <text class="shot-tile__plus">+</text>
                    <text class="shot-tile__lbl">加截图</text>
                  </view>
                </view>
              </scroll-view>
              <text class="p-shot-status">{{ ocrBusy ? "正在识别截图取件码与尾号…" : ocrNote || "点击缩略图可放大核对，支持继续追加多张截图" }}</text>
            </view>
          </view>

          <!-- 取件码 / 多包裹独立规格列表（最多 10 件，按件计费） -->
          <template v-if="hasPickupCodeField">
            <template v-if="!isMultiPackage">
              <label id="parcel-pickupCode" class="parcel-row" :class="{ 'field-invalid': messageFor('pickupCode') }">
                <text class="p-label">{{ pickupCodeLabel }}{{ pickupCodeRequired ? "" : "（选填）" }}</text>
                <input
                  :value="form.pickupCode"
                  :disabled="immutable"
                  :focus="focusedField === 'pickupCode'"
                  @input="onPackageCodeInput(0, $event)"
                  @blur="focusedField = undefined"
                  maxlength="120"
                  placeholder="上传截图自动识别或手动填写"
                />
              </label>
              <text v-if="messageFor('pickupCode')" class="field-message" role="alert">{{ messageFor("pickupCode") }}</text>
              <view class="pkg-add-bar">
                <button class="pkg-add-btn" :disabled="immutable" @tap="addPackage">+ 再加一个取件码（同驿站最多 {{ MAX_PACKAGES }} 件，按件计费）</button>
              </view>
            </template>

            <view v-else class="pkg-list">
              <view class="pkg-list__head">
                <text class="pkg-list__title">多件包裹清单（{{ packageCount }}/{{ MAX_PACKAGES }}）</text>
                <text class="pkg-list__sub">每件可单独选规格，按件累计服务费</text>
              </view>
              <view v-for="(pkg, idx) in allPackages" :key="idx" class="pkg-item">
                <view class="pkg-item__top">
                  <text class="pkg-item__index">包裹 #{{ idx + 1 }}</text>
                  <view class="pkg-item__right">
                    <text v-if="pkg.size && form.mode" class="pkg-item__fee">¥{{ money(entry.service.prices[pkg.size][form.mode]) }}</text>
                    <text class="pkg-item__del" @tap="removePackage(idx)">删除</text>
                  </view>
                </view>
                <view class="pkg-size-pills">
                  <view
                    v-for="s in sizes"
                    :key="s"
                    class="pkg-size-pill"
                    :class="{ active: pkg.size === s, disabled: immutable }"
                    @tap="setPackageSize(idx, s)"
                  >
                    <text>{{ sizeLabels[s] }}</text>
                    <text v-if="form.mode" class="pkg-size-pill__p">¥{{ money(entry.service.prices[s][form.mode]) }}</text>
                  </view>
                </view>
                <label
                  :id="idx === 0 ? 'parcel-pickupCode' : 'parcel-pkg-' + idx"
                  class="parcel-row pkg-item__code-row"
                  :class="{ 'field-invalid': messageFor(idx === 0 ? 'pickupCode' : (`pkg:${idx}` as Field)) }"
                >
                  <text class="p-label">{{ pickupCodeLabel }}</text>
                  <input
                    :value="pkg.code"
                    :disabled="immutable"
                    :focus="focusedField === (idx === 0 ? 'pickupCode' : (`pkg:${idx}` as Field))"
                    @input="onPackageCodeInput(idx, $event)"
                    @blur="focusedField = undefined"
                    maxlength="120"
                    :placeholder="`填写第 ${idx + 1} 件${pickupCodeLabel}`"
                  />
                </label>
                <text v-if="messageFor(idx === 0 ? 'pickupCode' : (`pkg:${idx}` as Field))" class="field-message" role="alert">
                  {{ messageFor(idx === 0 ? "pickupCode" : (`pkg:${idx}` as Field)) }}
                </text>
              </view>
              <button v-if="packageCount < MAX_PACKAGES" class="pkg-add-btn" :disabled="immutable" @tap="addPackage">
                + 再加一件（还可加 {{ MAX_PACKAGES - packageCount }} 件）
              </button>
            </view>
          </template>

          <view v-for="f in otherStationFields" :key="f.key">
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

      <text v-if="submissionUncertain" class="parcel-note" style="text-align: center">提交结果待确认，请点击下方按钮重试核对这笔订单。</text>

      <view v-if="detailOpen && quote" class="p-mask" style="z-index: 40" @tap="detailOpen = false" />
      <view v-if="detailOpen && quote" class="fee-sheet">
        <view class="fee-sheet__head"><text class="fee-sheet__title">费用明细{{ packageCount > 1 ? `（共 ${packageCount} 件）` : "" }}</text><text class="fee-sheet__close" @tap="detailOpen = false">收起</text></view>
        <template v-if="quote.packages && quote.packages.length > 1">
          <view v-for="(p, i) in quote.packages" :key="i" class="fee-sheet__row">
            <text class="fee-sheet__label">包裹 #{{ i + 1 }} · {{ sizeLabels[p.size] }}</text>
            <text class="fee-sheet__val">¥{{ money(p.fee || 0) }}</text>
          </view>
        </template>
        <view class="fee-sheet__row"><text class="fee-sheet__label">服务费合计</text><text class="fee-sheet__val">¥{{ money(quote.fee) }}</text></view>
        <view class="fee-sheet__row"><text class="fee-sheet__label">优惠券</text><text class="fee-sheet__val" :class="{ 'is-discount': quote.discount > 0 }">{{ quote.discount > 0 ? "-¥" + money(quote.discount) : "¥0.00" }}</text></view>
        <view class="fee-sheet__row fee-sheet__row--total"><text class="fee-sheet__label">应付</text><text class="fee-sheet__total">¥{{ money(safePayable) }}</text></view>
      </view>

      <view class="p-dock">
        <view class="create-dock-price">
          <view v-if="quote" class="create-dock-row">
            <view class="create-dock-amt"><text class="create-dock-label">{{ packageCount > 1 ? `共${packageCount}件 应付` : "应付" }}</text><text class="p-money create-dock-num">¥{{ money(safePayable) }}</text></view>
            <view class="detail-trigger" @tap="toggleDetail"><text>明细</text><text class="detail-trigger__arrow">{{ detailOpen ? "▾" : "▴" }}</text></view>
          </view>
          <text v-else-if="selection && !quoting" class="parcel-sub create-dock-retry" @tap="refreshQuote">报价失败，点此重试</text>
          <text v-else class="parcel-sub create-dock-placeholder">{{ quoting ? "正在报价…" : "待选规格" }}</text>
          <text v-if="quote && quote.discount > 0" class="create-dock-saved">已自动抵扣 ¥{{ money(quote.discount) }}</text>
        </view>
        <button class="primary-btn create-dock-btn" :disabled="busy || quoting" @tap="submit">
          {{ busy ? "处理中…" : submissionUncertain ? "核对订单" : created ? "继续处理订单" : !selection ? "请先选择服务" : quoting ? "正在报价…" : !quote ? "重新获取报价" : safePayable === 0 ? "免费发布" : "支付并发布" }}
        </button>
      </view>
      <PhotoLightbox :visible="lightboxOpen" :urls="shots" :initial-index="lightboxIndex" @close="lightboxOpen = false" />
    </template>
  </view>
</template>
<style scoped lang="scss">
@import "./parcel.scss";
.create-head { padding: 6rpx 6rpx 22rpx; }
.create-head__kicker { display: block; font-size: 22rpx; font-weight: 700; color: $p-brand; letter-spacing: 1rpx; }
.create-head__route { display: block; margin-top: 6rpx; font-size: 36rpx; font-weight: 800; color: $p-deep; }
.picker-trigger { display: inline-flex; align-items: center; justify-content: flex-end; gap: 8rpx; font-size: 28rpx; font-weight: 700; color: $p-ink; }
.picker-trigger--coupon { color: $p-money; }
.picker-trigger.placeholder { color: #93a198; font-weight: 500; }
.picker-caret { font-size: 32rpx; color: #93a198; line-height: 1; }
.size-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14rpx; }
.size-card { padding: 20rpx 12rpx; border-radius: 20rpx; background: #f5f8f6; border: 2rpx solid #e4ece6; display: flex; flex-direction: column; align-items: center; gap: 6rpx; text-align: center; }
.size-card.active, .mode-card.active { background: #eaf7ef; border-color: $p-brand; box-shadow: 0 6rpx 16rpx rgba(7, 136, 59, 0.12); }
.size-card.disabled, .mode-card.disabled, .shot-upload.disabled { opacity: 0.6; }
.size-card__name { font-size: 29rpx; font-weight: 800; color: $p-ink; }
.size-card.active .size-card__name { color: $p-deep; }
.size-card__limit { font-size: 20rpx; color: $p-sub; }
.mode-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 14rpx; }
.mode-card { padding: 22rpx 20rpx; border-radius: 20rpx; background: #f5f8f6; border: 2rpx solid #e4ece6; display: flex; align-items: center; justify-content: space-between; gap: 10rpx; }
.mode-card__name { font-size: 28rpx; font-weight: 800; color: $p-ink; }
.mode-card__price { font-size: 30rpx; font-weight: 800; color: $p-money; font-variant-numeric: tabular-nums; }
.mode-card__hint { font-size: 21rpx; color: $p-sub; }
.coupon-inline { margin-top: 20rpx; padding-top: 8rpx; border-top: 2rpx solid #edf3ee; }
.coupon-inline__row { border-bottom: none; }
.shot-box { margin: 4rpx 0 18rpx; }
.shot-upload { display: flex; align-items: center; gap: 18rpx; padding: 22rpx; border-radius: 20rpx; background: #f2f9f4; border: 2rpx dashed #95d3ab; }
.shot-upload__icon { width: 68rpx; height: 68rpx; border-radius: 18rpx; background: #fff; color: $p-brand; font-size: 42rpx; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.shot-upload__copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4rpx; }
.shot-upload__title { font-size: 27rpx; font-weight: 800; color: $p-deep; }
.shot-upload__sub { font-size: 21rpx; color: $p-sub; line-height: 1.4; }
.shot-upload__cta { flex-shrink: 0; font-size: 23rpx; font-weight: 700; color: $p-brand; background: #fff; padding: 8rpx 18rpx; border-radius: 999rpx; }
.shot-multi { padding: 18rpx 20rpx; border-radius: 20rpx; background: #f5fbf7; border: 1px solid #d5ecdc; display: flex; flex-direction: column; gap: 12rpx; }
.shot-multi__head { display: flex; align-items: center; justify-content: space-between; }
.shot-multi__clear { font-size: 22rpx; font-weight: 700; color: $p-sub; padding: 4rpx 12rpx; }
.shot-strip { width: 100%; white-space: nowrap; }
.shot-strip__row { display: inline-flex; align-items: center; gap: 14rpx; padding: 4rpx 0; }
.shot-tile { position: relative; width: 126rpx; height: 126rpx; border-radius: 16rpx; overflow: hidden; background: #e8f1eb; flex: none; }
.shot-tile__img { width: 100%; height: 100%; display: block; }
.shot-tile__del { position: absolute; top: 4rpx; right: 4rpx; width: 34rpx; height: 34rpx; border-radius: 50%; background: rgba(15, 23, 42, 0.65); color: #fff; font-size: 19rpx; display: flex; align-items: center; justify-content: center; }
.shot-tile--add { border: 2rpx dashed #95d3ab; background: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4rpx; color: $p-brand; }
.shot-tile__plus { font-size: 38rpx; line-height: 1; font-weight: 700; }
.shot-tile__lbl { font-size: 20rpx; font-weight: 700; }
.shot-warn { display: block; margin-top: 10rpx; padding: 12rpx 16rpx; border-radius: 14rpx; background: #fff7ed; color: #b54708; font-size: 22rpx; line-height: 1.45; }
.extra-toggle { width: 100%; min-height: 82rpx; display: flex; align-items: center; justify-content: space-between; gap: 12rpx; padding: 12rpx 0; margin-top: 6rpx; background: transparent; text-align: left; border: none; }
.extra-toggle::after { border: none; }
.extra-toggle__pill { font-size: 23rpx; font-weight: 700; color: $p-brand; background: #eaf7ef; padding: 6rpx 16rpx; border-radius: 999rpx; }
.auth-card { padding: 22rpx 26rpx; }
.auth-label { display: flex; align-items: flex-start; gap: 12rpx; }
.auth-text { font-size: 25rpx; color: $p-ink; line-height: 1.5; }
.fee-sheet { position: fixed; left: 20rpx; right: 20rpx; bottom: calc(146rpx + env(safe-area-inset-bottom)); background: #fff; border-radius: 26rpx; padding: 26rpx 28rpx 22rpx; box-shadow: 0 18rpx 44rpx rgba(15, 23, 42, 0.16); z-index: 45; }
.fee-sheet__head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16rpx; }
.fee-sheet__title { font-size: 28rpx; font-weight: 800; color: $p-deep; }
.fee-sheet__close { font-size: 24rpx; font-weight: 700; color: $p-sub; padding: 4rpx 8rpx; }
.fee-sheet__row { display: flex; align-items: center; justify-content: space-between; padding: 12rpx 0; }
.fee-sheet__row--total { margin-top: 8rpx; padding-top: 18rpx; border-top: 2rpx solid #edf3ee; }
.fee-sheet__label { font-size: 26rpx; color: $p-sub; }
.fee-sheet__val { font-size: 27rpx; font-weight: 700; color: $p-ink; font-variant-numeric: tabular-nums; }
.fee-sheet__val.is-discount { color: $p-money; }
.fee-sheet__total { font-size: 34rpx; font-weight: 800; color: $p-money; font-variant-numeric: tabular-nums; }
.create-dock-price { display: flex; flex-direction: column; justify-content: center; gap: 4rpx; min-width: 240rpx; }
.create-dock-row { display: flex; align-items: baseline; gap: 12rpx; }
.create-dock-amt { display: flex; align-items: baseline; gap: 6rpx; }
.create-dock-label { font-size: 22rpx; color: $p-sub; font-weight: 600; }
.create-dock-num { font-size: 40rpx; line-height: 1.05; }
.detail-trigger { display: inline-flex; align-items: center; gap: 4rpx; padding: 4rpx 12rpx; border-radius: 999rpx; background: #edf5ef; font-size: 22rpx; font-weight: 700; color: $p-deep; }
.detail-trigger__arrow { font-size: 20rpx; color: $p-brand; }
.create-dock-saved { font-size: 21rpx; color: $p-money; font-weight: 600; }
.create-dock-placeholder { font-size: 26rpx; font-weight: 700; }
.create-dock-retry { font-size: 24rpx; font-weight: 700; color: $p-brand; }
.create-dock-btn { flex: 1; margin: 0; min-height: 88rpx; font-size: 29rpx; }
.field-invalid { background: #fff6ef; box-shadow: inset 6rpx 0 $p-money; padding-left: 14rpx; border-radius: 12rpx; }
.field-message { color: #b53216; font-size: 23rpx; font-weight: 600; display: block; margin: 6rpx 0 12rpx; }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 12rpx; }
.add-pkg-link { font-size: 22rpx; font-weight: 700; color: $p-brand; background: #eaf7ef; padding: 6rpx 16rpx; border-radius: 999rpx; margin-top: 20rpx; }
.pkg-summary-note { padding: 14rpx 18rpx; border-radius: 16rpx; background: #f2f9f4; border: 1px solid #d5ecdc; font-size: 23rpx; color: $p-deep-mid; line-height: 1.45; display: flex; align-items: center; justify-content: space-between; gap: 14rpx; }
.pkg-summary-note__reset { flex: none; font-size: 22rpx; font-weight: 700; color: $p-brand; padding: 4rpx 14rpx; border-radius: 999rpx; background: #fff; border: 1px solid #b7dec4; }
.pkg-add-bar { margin: 12rpx 0 6rpx; }
.pkg-add-btn { width: 100%; min-height: 70rpx; line-height: 70rpx; border-radius: 16rpx; background: #f2f9f4; border: 2rpx dashed #95d3ab; color: $p-brand; font-size: 24rpx; font-weight: 700; padding: 0 20rpx; }
.pkg-add-btn::after { border: none; }
.pkg-list { display: flex; flex-direction: column; gap: 14rpx; margin: 6rpx 0 16rpx; }
.pkg-list__head { display: flex; align-items: baseline; justify-content: space-between; gap: 10rpx; }
.pkg-list__title { font-size: 26rpx; font-weight: 800; color: $p-deep; }
.pkg-list__sub { font-size: 21rpx; color: $p-sub; }
.pkg-item { padding: 16rpx 18rpx 8rpx; border-radius: 18rpx; background: #f8fbf9; border: 1px solid #dfeae2; }
.pkg-item__top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12rpx; }
.pkg-item__index { font-size: 25rpx; font-weight: 800; color: $p-deep; }
.pkg-item__right { display: flex; align-items: center; gap: 16rpx; }
.pkg-item__fee { font-size: 25rpx; font-weight: 800; color: $p-money; font-variant-numeric: tabular-nums; }
.pkg-item__del { font-size: 23rpx; font-weight: 700; color: #b53216; padding: 4rpx 12rpx; border-radius: 999rpx; background: #fff0ed; }
.pkg-size-pills { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10rpx; margin-bottom: 8rpx; }
.pkg-size-pill { padding: 12rpx 8rpx; border-radius: 14rpx; background: #fff; border: 2rpx solid #e0e9e3; display: flex; flex-direction: column; align-items: center; gap: 2rpx; font-size: 24rpx; font-weight: 700; color: $p-ink; }
.pkg-size-pill.active { background: #eaf7ef; border-color: $p-brand; color: $p-deep; }
.pkg-size-pill__p { font-size: 20rpx; font-weight: 700; color: $p-money; }
.pkg-item__code-row { border-bottom: none; padding: 10rpx 0; }
</style>
