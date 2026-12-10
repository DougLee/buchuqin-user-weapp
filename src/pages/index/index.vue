<script setup lang="ts">
import { computed, getCurrentInstance, onUnmounted, ref } from "vue";
import {
  onLoad,
  onHide,
  onPullDownRefresh,
  onShareAppMessage,
  onShareTimeline,
  onShow,
} from "@dcloudio/uni-app";
import { api } from "../../api";
import { setSharedCampusId } from "../../utils/bootCampus";
import { useVisibleNow } from "../../utils/visibleNow";
import { track } from "../../utils/track";
import { APP_NAME } from "../../config/app";
import ProductCard from "../../components/ProductCard.vue";
import WheelPanel from "../../components/WheelPanel.vue";
import WelcomeGift from "../../components/WelcomeGift.vue";
import PhoneGate from "../../components/PhoneGate.vue";
import { usableSignupGifts, scopedUiKey, type SignupGiftRow } from "../../utils/signupGifts";
import { nightApi } from "../../api/night";
import { useCartStore } from "../../stores/cart";
import { useNightCartStore } from "../../stores/nightCart";
import { useCampusStore } from "../../stores/campus";
import { parcelApi } from "../../api/parcel";
import { useBusinessStore } from "../../stores/business";
import { useSessionStore } from "../../stores/session";
import { bannerClickable, openBannerTarget } from "../../utils/bannerLink";
import { resolveNightBuildingId } from "../../utils/businessContext";
import { pickCurrentAddress } from "../../utils/currentAddress";
import { categoryImage } from "../../utils/categoryImage";
import { fenToYuan } from "../../utils/money";
import { PROMO_TITLE } from "../../utils/promotion";
import type {
  Address,
  Banner,
  Category,
  HomePromotion,
  Product,
} from "../../types";
import type { NightProduct, NightStoreRow } from "../../types/night";

const session = useSessionStore(); // IKE3HT 强授权门模板绑定
/** IKG1C 打烊停单：闭店态随 /home 同批到位（campusStore.apply 不加请求） */
const campusStore = useCampusStore();
/** IKU0KH：业务渠道 store（entry 60s TTL，过期等待刷新），切页零等待 */
const businessStore = useBusinessStore();
/** IKSW1F 夜宵模式（道哥 2026-11-05）：夜宵场次中首页整体切换夜宵店形态，
 *  白天商品流/搜索/推荐全部隐藏；场次外恢复白天形态零痕迹 */
const nightMode = ref(false);
const homeError = ref(false);
let homeGeneration = 0;
/* ---------- IKTZ7J 夜宵店区（地址定楼）：店头/货架/购物车条 ---------- */
const nightCart = useNightCartStore();
const nightStoreId = ref(""),
  nightBuildingId = ref(""),
  nightBuildingName = ref("");
const nightDetail = ref<NightStoreRow>();
const nightProducts = ref<NightProduct[]>([]);
const nightNoAddress = ref(false),
  nightMissing = ref(false),
  nightError = ref(false),
  nightLoading = ref(false);
const nightOpen = computed(() => nightDetail.value?.state === "open");
/** IKTZ7J 道哥 2026-11-09：夜场推荐网格与白天同款 ProductCard——
 *  NightProduct 行映射为卡片视图（键=楼栋行 id，下单口径不变），
 *  加删走夜宵购物车（秒杀/限购/库存上限口径同货架 change） */
const nightCardMap = new Map<string, NightProduct>();
/** IKTU033 道哥 2026-11-09：首页推荐=楼长勾选（楼栋行 featured 优先，服务端
 *  storeProducts 已按此排序），未勾满时其余商品补齐；≤18 与白天推荐位对齐 */
const nightCards = computed<Product[]>(() => {
  nightCardMap.clear();
  return nightProducts.value.slice(0, 18).map((p) => {
    const onSeckill = !!p.asSeckill && !!p.seckill;
    const view = {
      id: p.id,
      name: p.name,
      subtitle: p.subtitle || "",
      price: onSeckill && p.seckill ? p.seckill.price : p.price,
      originalPrice: p.originalPrice ?? 0,
      stock: p.stock,
      image: p.image,
    } as Product;
    nightCardMap.set(p.id, p);
    return view;
  });
});
const nightQty = (id: string) => {
  const p = nightCardMap.get(id);
  if (!p) return 0;
  return nightCart.quantityOf(
    nightStoreId.value,
    p.id,
    !!p.asSeckill,
    p.asSeckill ? p.seckill?.id : undefined,
  );
};
const nightCap = (p: NightProduct) =>
  Math.min(p.stock, p.asSeckill ? 1 : 999, p.purchaseLimitMeta?.qty ?? 999);
function addNight(p: Product) {
  const np = nightCardMap.get(p.id);
  if (!np || homeError.value || loading.value || nightError.value || nightLoading.value) return;
  if (session.needsPhone) {
    pendingProduct = p;
    phoneGateOpen.value = true;
    return;
  }
  if (!nightOpen.value) {
    uni.showToast({ title: "店铺休息中，开门后再来选购", icon: "none" });
    return;
  }
  if (np.soldOut || nightQty(p.id) >= nightCap(np)) {
    uni.showToast({
      title: np.stock ? "已达到可购数量" : "这件商品暂时售罄",
      icon: "none",
    });
    return;
  }
  const result = nightCart.setQuantity(
    { id: nightStoreId.value, buildingId: nightBuildingId.value, buildingName: nightBuildingName.value },
    np,
    nightQty(p.id) + 1,
  );
  if (result === false) uni.showToast({ title: "请先处理购物车中的该商品", icon: "none" });
}
function removeNight(p: Product) {
  const np = nightCardMap.get(p.id);
  if (!np || homeError.value || loading.value || nightError.value || nightLoading.value) return;
  void nightCart.setQuantity(
    { id: nightStoreId.value, buildingId: nightBuildingId.value, buildingName: nightBuildingName.value },
    np,
    nightQty(p.id) - 1,
  );
}
/** 夜商品卡片点击 → 独立详情页（IKU0KZ，与白天详情体验一致） */
function openNight(id: string) {
  uni.navigateTo({
    url: `/pages/night/product-detail?storeId=${nightStoreId.value}&buildingId=${nightBuildingId.value}&id=${encodeURIComponent(id)}`,
  });
}
/** 解析并加载当前地址楼栋的夜宵店（地址事实源，失败提供重试）。
 *  alive=loadHome 代际守卫，晚到响应不落位。 */
async function loadNightStore(alive: () => boolean, buildingId: string) {
  nightError.value = false;
  nightNoAddress.value = false;
  nightMissing.value = false;
  const keep = buildingId === nightBuildingId.value && !!nightStoreId.value && nightProducts.value.length > 0;
  nightLoading.value = !keep;
  if (!keep) {
    nightStoreId.value = "";
    nightProducts.value = [];
    nightDetail.value = undefined;
    nightBuildingId.value = buildingId;
  }
  try {
    if (!buildingId) {
      nightNoAddress.value = true;
      nightStoreId.value = "";
      nightProducts.value = [];
      return;
    }
    const bundle = await nightApi.stores(buildingId);
    if (!alive()) return;
    const row = bundle.stores.find((r) => r.buildingId === buildingId);
    if (!row || !row.storeId) {
      nightMissing.value = true;
      nightBuildingName.value = row?.buildingName || "";
      return;
    }
    const [detail, goods] = await Promise.all([
      nightApi.storeDetail(row.storeId),
      nightApi.storeProducts(row.storeId),
    ]);
    if (!alive()) return;
    nightStoreId.value = row.storeId;
    nightBuildingId.value = row.buildingId;
    nightBuildingName.value = row.buildingName;
    nightDetail.value = detail;
    nightProducts.value = goods;
    nightCart.refreshProducts(row.storeId, goods);
  } catch {
    if (alive()) nightError.value = true;
  } finally {
    if (alive()) nightLoading.value = false;
  }
}
/** 筹备态（本楼无店）：去楼长招募报名 */
function goNightRecruit() {
  uni.navigateTo({ url: "/pages/recruit/index?intent=night" });
}
/** IKS0W7：栏目名称（校区级可配，空回落默认）——首页栏目与分类页侧栏同源 */
const homeFeaturedName = computed(
  () => campusStore.homeFeaturedLabel || "为你推荐",
);
const promoTitle = (type: string) =>
  type === "seckill"
    ? campusStore.seckillLabel || PROMO_TITLE.seckill
    : campusStore.clearanceLabel || PROMO_TITLE.clearance;
const cart = useCartStore(),
  // IKAJT2：校区名接口下发（home().campus.name），空串时模板兜底「选择校区」
  campus = ref(""),
  defaultAddress = ref<Address | null>(null),
  categories = ref<Category[]>([]),
  products = ref<Product[]>([]),
  /** 首页轮播（IK9RX2）：DB 数据为准，本地渐变仅为兜底占位（后台无 Banner 时极简展示） */
  banners = ref<Banner[]>([]),
  /** 促销分组（IKAHFG/ADR-0006）：进行中活动，空 = 不渲染模块卡 */
  promotions = ref<HomePromotion[]>([]),
  /** IKHM1P 公告：生效窗内多条「｜」拼接；空串整条隐藏 */
  notice = ref(""),
  loading = ref(true);
/** IKHM1P：文字超宽才滚动（约 20 字超出单行视口；短文本静态展示） */
const noticeScrolls = computed(() => notice.value.length > 20);
/** 分类图标：共享 categoryImage（IK9VD3），商品页侧栏同款回退，两边恒一致 */
/** 地址栏：默认地址的楼栋+寝室；无地址时引导去选择 */
const addressText = computed(() =>
  defaultAddress.value
    ? `${defaultAddress.value.buildingName} ${defaultAddress.value.room}`
    : "请选择地址",
);
/** IKGZSU：带校区的分享落地（tabbar 页冷启动 onLoad 可拿 query）——
 *  新用户首登落分享校区（session.pendingCampus 消费），老用户忽略。
 *  IKQXK6：?cat= 分类分享深链——存 categoryPick（分类页 onShow 消费选中）
 *  后直接切到分类页。 */
onLoad((q) => {
  const c = String(q?.campus || "");
  if (c) {
    session.pendingCampus = c;
    // IKSN19：同步写 storage 中转键——App onLaunch 的登录抢先于本 onLoad，
    // 校区门在列表返回后才读键（本行必然已执行），预选才能落到分享校区
    setSharedCampusId(c);
  }
  // IKTZ7J：夜宵分享深链不再转选楼页——留在首页按当前地址自动定店
  //（buildingId/catalogProductId 参数弃用，以接收者地址为准）
  const cat = String(q?.cat || "");
  if (cat) {
    uni.setStorageSync("categoryPick", cat);
    uni.switchTab({ url: "/pages/category/index" });
  }
  track("page_view", "index"); // IKRGLV 转化漏斗
});
let homeOwner = "";
function clearHomeData() {
  nightCardMap.clear();
  products.value = []; banners.value = []; promotions.value = []; categories.value = [];
  defaultAddress.value = null;
  nightStoreId.value = ""; nightBuildingId.value = "";
  nightProducts.value = []; nightDetail.value = undefined;
}
async function loadHome() {
  const current = ++homeGeneration;
  closeHomeOverlays();
  const owner = `${uni.getStorageSync("token") || ""}:${uni.getStorageSync("nightCartOwner") || ""}:${uni.getStorageSync("selectedAddressId") || ""}`;
  if (owner !== homeOwner) { clearHomeData(); homeOwner = owner; }
  signupCoupons.value = []; signupLoaded.value = false;
  homeError.value = false;
  // IKU0KH 道哥拍板 B 档延伸（数据层）：已有上次数据先渲染 + 后台静默刷新，
  // 「正在准备店铺信息」只在冷启动首屏出现；刷新失败保留旧内容
  const hasData = products.value.length > 0 || banners.value.length > 0;
  loading.value = !hasData;
  try {
  // 道哥 2026-10-29：回到首页即清空搜索框（搜索词已带去分类页执行，
  // 首页框不留残留，避免二次点搜索重复跳转同词）
  keyword.value = "";
  await useSessionStore().ensureLogin();
  // IKSW1F 夜宵模式判定：以服务端 entry 三元组为准（客户端不自算时钟）；
  // 只复用新鲜缓存，过期必须确认新渠道后加载商品
  const identity = String(uni.getStorageSync("token") || "");
  const alive = () => current === homeGeneration && identity === String(uni.getStorageSync("token") || "");
  const entry = await businessStore.refresh();
  if (!alive()) return;
  if (nightMode.value !== (entry.inNightSession === true)) clearHomeData();
  nightMode.value = entry.inNightSession === true;
  const [home, addresses] = await Promise.all([api.home(nightMode.value ? "night" : "day"), nightApi.addresses()]);
  if (!alive()) return;
  // 当前地址统一走 pickCurrentAddress（道哥 2026-09-09：切地址后首页跟随）
  defaultAddress.value = pickCurrentAddress(addresses);
  // IKTZ7J：夜场按当前地址定店（复用刚拉的地址列表，避免二次请求）；
  // IKTU033：首页排序=楼长推荐优先（服务端 storeProducts 排序），前端 ≤18
  if (nightMode.value) await loadNightStore(alive, await resolveNightBuildingId(addresses));
  if (current !== homeGeneration) return;
  campus.value = home.campus.name;
  notice.value = home.notice ?? "";
  // IKG1C：闭店五字段并入共享 campus 状态（详情/分类页从这里取，避免各自再拉）
  campusStore.apply(home.campus);
  categories.value = home.categories;
  banners.value = home.banners;
  products.value = home.hotProducts;
  promotions.value = home.promotions ?? [];
  // IKU0KH：购物车红点后台刷新不阻塞首屏（旧数量先渲染，返回即更新）
  if (!nightMode.value) void cart.load().catch(() => {});
  if (current !== homeGeneration) return;
  loading.value = false;
  // IKD6FA：双版块数据静默拉取；IKDETO 迎新礼包内容同批拉取后判定弹窗
  await loadHomeBlocks(current, nightMode.value);
  if (current !== homeGeneration) return;
  maybeShowWelcomeGift();
  // IKQYUD：迎新弹窗在场时群码让位（避免叠加双弹），当日标记由 maybe 内部守卫
  if (!giftOpen.value) maybeShowGroupAd();
  // IKCNRB：数据渲染后量宽判溢出（决定右缘指示是否显示）
  setTimeout(measureCategoryOverflow, 200);
  } catch {
    if (current === homeGeneration) homeError.value = true;
  } finally {
    if (current === homeGeneration) loading.value = false;
  }
}
onShow(loadHome);
const parcelEntryEnabled = ref(false);
const parcelWaitingCount = ref(0);
const parcelMaxReward = ref(0);
const parcelMaxRewardText = computed(() =>
  parcelMaxReward.value > 0
    ? (parcelMaxReward.value / 100).toFixed(2).replace(/\.?0+$/, "")
    : "",
);
const parcelWaitingBadge = computed(() =>
  parcelWaitingCount.value > 99
    ? "99+单待抢"
    : `${parcelWaitingCount.value}单待抢`,
);
const homeEntryCount = computed(
  () =>
    Number(wheelActive.value) +
    Number(!!group.value) +
    Number(parcelEntryEnabled.value),
);
function openParcelHall() {
  uni.navigateTo({ url: "/pages/parcel/hall" });
}
let parcelEntryRequest = 0;
async function loadParcelEntry() {
  const current = ++parcelEntryRequest;
  parcelEntryEnabled.value = false;
  parcelWaitingCount.value = 0;
  parcelMaxReward.value = 0;
  try {
    await useSessionStore().ensureLogin();
    const identity = String(uni.getStorageSync("token") || "");
    if (current !== parcelEntryRequest || !identity) return;
    const config = await parcelApi.entry(true);
    if (
      current === parcelEntryRequest &&
      identity === String(uni.getStorageSync("token") || "")
    ) {
      const enabled = config.enabled === true;
      parcelEntryEnabled.value = enabled;
      parcelWaitingCount.value = enabled ? Math.max(0, Number(config.waitingCount || 0)) : 0;
      parcelMaxReward.value = enabled ? Math.max(0, Number(config.maxReward || 0)) : 0;
    }
  } catch { /* A parcel outage must not interrupt shopping. */ }
}
function reloadHome() {
  void loadHome();
  void loadParcelEntry();
}
onShow(loadParcelEntry);
onHide(() => {
  parcelEntryRequest++;
  parcelEntryEnabled.value = false;
  parcelWaitingCount.value = 0;
  parcelMaxReward.value = 0;
});
onHide(() => { homeGeneration++; closeHomeOverlays(); });
// IKX23R 首页下拉刷新：用户主动保底刷新手段
onPullDownRefresh(async () => {
  try {
    await Promise.all([loadHome(), loadParcelEntry()]);
  } finally {
    uni.stopPullDownRefresh();
  }
});
// IKX23R 首页停留 60 秒轻轮询：夜宵窗开启/楼长开业后，停留首页的用户
// 最多 60 秒自动切换（inNightSession 翻转才全量重载，未翻转零请求零渲染）；
// 仅首页前台时轮询（onShow 启动 / onHide 清除），离开即停不空转
let statePollTimer: ReturnType<typeof setInterval> | undefined;
onShow(() => {
  clearInterval(statePollTimer);
  statePollTimer = setInterval(async () => {
    try {
      const entry = await businessStore.ensureEntry();
      if ((entry.inNightSession === true) !== nightMode.value) await loadHome();
    } catch { /* 刷新失败保留当前态，下轮再试 */ }
  }, 60_000);
});
onHide(() => clearInterval(statePollTimer));
function closeHomeOverlays() {
  giftOpen.value = false; groupOpen.value = false; groupAdOpen.value = false; wheelOpen.value = false;
}
/* ---------- 首页双版块（IKD6FA）：左「天天抽奖」入口 + 右「楼栋福利群」 ---------- */
/** 转盘配置：active=false（未配置/已下线）时不渲染左卡 */
const wheelActive = ref(false);
/** 群码（IKAJSZ 同源接口）：null = 未配置楼栋群与校级大群，右卡不渲染 */
/** IKQXSD 统一：售后福利群数据源=校区配置 afterSalesGroupQrcode
 * （与售后页同一张码）；原 wechatGroup（楼栋群）通道下线首页。 */
const group = computed(() => campusStore.afterSalesGroupQrcode);
const groupOpen = ref(false);
const homeBlocksError = ref(false), signupLoaded = ref(false);
async function loadHomeBlocks(generation: number, night: boolean) {
  homeBlocksError.value = false; signupLoaded.value = false;
  const current = () => generation === homeGeneration && night === nightMode.value;
  try {
    // IKTZ7J 道哥 2026-11-09：双卡视觉与白天一致——夜场同样按转盘配置渲染，
    // 不再强制隐藏抽奖卡（点击仍受 P08 夜场抽奖未开放约束，见 goWheel）
    const active = (await api.wheel()).active;
    if (current()) wheelActive.value = active;
  } catch { if (current()) wheelActive.value = false; }
  try {
    const bundle = await (night ? nightApi.coupons() : api.coupons());
    if (!current()) return;
    signupCoupons.value = usableSignupGifts([...bundle.mine]);
    signupLoaded.value = true;
    session.setSignupCouponState(night ? 'night' : 'day', signupCoupons.value.length > 0);
  } catch { if (current()) { signupCoupons.value = []; homeBlocksError.value = true; session.setSignupCouponState(night ? 'night' : 'day'); } }
}
/* ---------- IKDETO 迎新礼包：注册当次弹一次（storage 防重） ---------- */
const signupCoupons = ref<SignupGiftRow[]>([]),
  giftOpen = ref(false),
  giftScopeKey = () => scopedUiKey("welcomeGiftShown", session.user?.id, session.user?.campusId, nightMode.value ? "night" : "day");
function maybeShowWelcomeGift() {
  const session = useSessionStore();
  if (!session.justSignedUp || !signupLoaded.value) return;
  if (uni.getStorageSync(giftScopeKey())) { session.justSignedUp = false; return; }
  if (!signupCoupons.value.length) return;
  uni.setStorageSync(giftScopeKey(), true);
  giftOpen.value = true;
  session.justSignedUp = false;
}
/* ---------- IKQYUD 每日福利群弹窗（道哥 2026-10-27）：当日首进弹一次 ---------- */
const groupAdOpen = ref(false);
const groupScopeKey = () => scopedUiKey("groupAdShownDate", session.user?.id, session.user?.campusId);
function maybeShowGroupAd() {
  // 校区配了码才弹；当日已弹过不再弹
  if (!campusStore.afterSalesGroupQrcode) return;
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  if (uni.getStorageSync(groupScopeKey()) === today) return;
  uni.setStorageSync(groupScopeKey(), today);
  groupAdOpen.value = true;
}
function onGiftUse() {
  giftOpen.value = false;
  uni.switchTab({ url: "/pages/category/index" });
}
/** IKDERY：右卡（福利群）恒渲染（未配置走筹备中态），左卡仍随转盘配置显隐 */
/** IKDERY：筹备中弹窗「先去逛逛」——关弹窗直达分类页 */
function goBrowseFromGroup() {
  groupOpen.value = false;
  uni.switchTab({ url: "/pages/category/index" });
}
/** IKDB7W：点击入口原地弹层抽奖（不跳转）；pages/wheel 薄壳仅作分享落地。
 *  IKTZ7J：视觉与白天一致后，夜场点击仍不开放抽奖（P08：夜场抽奖未开放，
 *  且转盘发白天渠道券，夜场抽取会「抽到看不见」） */
const wheelOpen = ref(false);
function goWheel() {
  if (!wheelActive.value) return;
  if (nightMode.value) {
    uni.showToast({ title: "转盘白天开放，欢迎白天来玩", icon: "none" });
    return;
  }
  wheelOpen.value = true;
}
/* ---------- 促销模块卡（IKAHFG/ADR-0006）：秒杀/临期各一块，倒计时走秒级跳动 ---------- */
/** 倒计时心跳：模块卡存在才渲染时间，秒级刷新；页面卸载即清 */
const now = useVisibleNow();
/** 按 type 分组渲染（同组共用标题），组倒计时取最早结束的活动。
 *  IKB3NR：条目/分组按剩余时间过滤——归零那一秒本地即回落，不等下次 onShow。 */
const promoGroups = computed(() => {
  const groups: Array<{
    type: string;
    title: string;
    endsAt: string;
    items: HomePromotion[];
  }> = [];
  for (const type of ["seckill", "clearance"]) {
    // 先剔除本地时钟已归零的活动（后端窗口判断的兜底）
    const alive = promotions.value.filter(
      (x) => x.type === type && new Date(x.endsAt).getTime() > now.value,
    );
    if (!alive.length) continue;
    groups.push({
      type,
      title: promoTitle(type),
      endsAt: alive.reduce(
        (min, x) => (x.endsAt < min ? x.endsAt : min),
        alive[0].endsAt,
      ),
      items: alive,
    });
  }
  return groups;
});
/** 秒杀版块固定窗口（IKC1A9 → PM 0831 细化 → IKCN5W → 0902 终稿：一行 4 个、
 *  无倒计时、3s 自动换批（换批时整组从下往上滑入，见模板 :key=offset）；
 *  整卡点击跳分类页专区 */
const SECKILL_PAGE_SIZE = 4;
const SECKILL_ROTATE_MS = 3000;
const seckillOffset = ref(0);
const seckillWindow = computed(() => {
  const g = promoGroups.value.find((x) => x.type === "seckill");
  if (!g) return [];
  const items = g.items;
  if (items.length <= SECKILL_PAGE_SIZE) return items;
  const out: HomePromotion[] = [];
  for (let i = 0; i < SECKILL_PAGE_SIZE; i++)
    out.push(items[(seckillOffset.value + i) % items.length]);
  return out;
});
function nextSeckillBatch() {
  seckillOffset.value += SECKILL_PAGE_SIZE;
}
let seckillTicker: ReturnType<typeof setInterval> | undefined;
function stopSeckillRotation() {
  if (seckillTicker !== undefined) clearInterval(seckillTicker);
  seckillTicker = undefined;
}
onShow(() => { stopSeckillRotation(); seckillTicker = setInterval(nextSeckillBatch, SECKILL_ROTATE_MS); });
onHide(stopSeckillRotation);
onUnmounted(stopSeckillRotation);
/** Banner 主题：预置键映射渐变，自定义 hex 走内联底色。 */
const BANNER_THEMES: Record<string, string> = {
  green: "linear-gradient(120deg, #07883b 0%, #25b95a 60%, #41ce69 100%)",
  orange: "linear-gradient(120deg, #e25c05 0%, #ff7a21 60%, #ffa24d 100%)",
  dark: "linear-gradient(120deg, #1e2520 0%, #2f4436 60%, #159447 100%)",
};
/** 配送栏双入口（IKAJT2）：校区切换页 / 寝室地址页 */
function goCampus() {
  uni.navigateTo({ url: "/pages/campus/index" });
}
function goAddress() {
  uni.navigateTo({ url: "/pages/address/index" });
}
function bannerStyle(banner: Banner) {
  const theme = BANNER_THEMES[banner.color];
  if (theme) return { background: theme };
  // 自定义 hex：纯色底，文字白字可读
  return { background: banner.color || "#07883b" };
}
/**
 * Banner 点击分发（IKE9YC）：配置了站内跳转优先（tab 页 switchTab），
 * 否则走图文详情（IK9SNN/IKC1AD 老逻辑）——统一收口 utils/bannerLink。
 */
function openBanner(banner: Banner) {
  openBannerTarget(banner);
}
/** Banner 可点性（IKE9YC）：配了跳转或图文详情都可点（驱动按压反馈样式） */
const hasBannerDetail = (banner: Banner) => bannerClickable(banner);
/** IKE3HT 加购收网（拍板A 不可跳过）：未绑手机号先弹授权，
 *  绑定成功（@bound）补执行被拦的加购——用户不必再点一次 */
const phoneGateOpen = ref(false);
let pendingProduct: Product | undefined;
const add = (p: Product) => {
  if (session.needsPhone) {
    pendingProduct = p;
    phoneGateOpen.value = true;
    return;
  }
  cart.set(p, cart.quantity(p.id) + 1);
};
const onPhoneBound = () => {
  phoneGateOpen.value = false;
  if (pendingProduct) {
    const p = pendingProduct;
    pendingProduct = undefined;
    // IKTZ7J：夜场补执行走夜车分流，白天仍走服务端购物车
    if (nightMode.value) addNight(p);
    else cart.set(p, cart.quantity(p.id) + 1);
  }
};
/** 分享（IKC7V6）：默认分享——微信自动截当前页为分享图，落地首页；
 *  IKGZSU：path 带分享者校区，新用户点开静默落同校区 */
onShareAppMessage(() => {
  track("share", "index"); // IKRGLV
  // IKTZ7J：夜场分享落首页（businessType=night），接收者按自己地址定店
  if (nightMode.value) {
    const c = session.user?.campusId;
    return { title: "本楼夜宵店，好物送到寝室", path: c ? `/pages/index/index?campus=${c}&businessType=night` : "/pages/index/index?businessType=night" };
  }
  const c = session.user?.campusId;
  return {
    title: "不出寝，零食送到寝室",
    path: c ? `/pages/index/index?campus=${c}` : "/pages/index/index",
  };
});
onShareTimeline(() => {
  if (nightMode.value) {
    const c = session.user?.campusId;
    return { title: "本楼夜宵店，好物送到寝室", query: c ? `campus=${c}&businessType=night` : "businessType=night" };
  }
  return { title: '不出寝，零食送到寝室' };
});
/** 首页分类横滑条：与商品页侧栏同源同序，含「全部」（DB 配图）；
 *  横滑一行浏览全部分类（2026-08-22 需求），不再按 6 列折行，仅留防御上限 */
const rowCategories = computed(() => categories.value.slice(0, 24));
/* ---------- IKCNRB：分类横滑可滑动感知——右缘「›」指示（滑到最右淡出） ---------- */
const categoryOverflow = ref(false);
const categoryCanScrollRight = ref(false);
let categoryViewportW = 0;
/** 量宽判定内容是否溢出（溢出才显示右缘指示） */
function measureCategoryOverflow() {
  const instance = getCurrentInstance()?.proxy;
  if (!instance) return;
  uni
    .createSelectorQuery()
    .in(instance)
    .select(".categories__scroll")
    .boundingClientRect()
    .select(".categories__row")
    .boundingClientRect()
    .exec((res) => {
      if (!res?.[0] || !res?.[1]) return;
      categoryViewportW = res[0].width ?? 0;
      categoryOverflow.value = (res[1].width ?? 0) > categoryViewportW + 8;
      if (categoryOverflow.value) categoryCanScrollRight.value = true;
    });
}
function onCategoryScroll(event: {
  detail: { scrollLeft: number; scrollWidth: number };
}) {
  const { scrollLeft, scrollWidth } = event.detail;
  const max = scrollWidth - categoryViewportW;
  categoryCanScrollRight.value = scrollLeft < max - 8;
}
/** 计数器减件（IK9AWL）：ProductCard 数量>0 时展开 − n ＋ */
const remove = (p: Product) => cart.set(p, cart.quantity(p.id) - 1);
const open = (id: string) =>
  uni.navigateTo({ url: `/pages/product/detail?id=${id}` });
const goCategory = () => uni.switchTab({ url: "/pages/category/index" });
/** 促销版块入口（IKBW0K）：整卡跳分类页「限时秒杀」特殊分类——点击秒杀商品
 *  /版块都进专区列表（switchTab 不支持 query，走 storage 传递）；
 *  临期版块暂无专区，直接进分类页。
 *  IKTZ7J：夜场分类页无专区语义（平铺货架），直接进分类页逛。 */
function goPromoCategory(type: string) {
  if (nightMode.value) {
    goCategory();
    return;
  }
  if (type === "seckill") uni.setStorageSync("categoryPick", "seckill");
  goCategory();
}
/**
 * 金刚区点击带分类 id 跳商品页（IK9SOB）：switchTab 不支持 query，
 * 与搜索词同走 storage 传递；商品页 onShow 消费后选中对应分类。
 */
function pickCategory(item: Category) {
  uni.setStorageSync("categoryPick", item.id);
  goCategory();
}
/** 首页真搜索（IK9AWP）：确认后带关键词去分类页（switchTab 不支持参数，走 storage 传递） */
const keyword = ref("");
function search() {
  uni.setStorageSync("searchKeyword", keyword.value.trim());
  goCategory();
}
</script>

<template>
  <view class="page home" :class="{ 'home--night': nightMode }">
    <view class="brand-row"
      ><text class="brand">{{ APP_NAME }}</text><view class="brand-dot"
    /></view>
    <view class="location"
      ><!-- IKAJT2：校区/地址双入口——点校区名换校区（商品价格随之刷新），点地址去选寝室 -->
      <text class="pin">●</text
      ><text class="loc-campus" @tap.stop="goCampus">{{
        campus || "选择校区"
      }}</text
      ><text class="loc-sep"> · </text
      ><text class="loc-addr" @tap.stop="goAddress">{{ addressText }}</text
      ><text class="down" @tap.stop="goCampus">⌄</text></view
    >
    <view v-if="homeError" class="home-error card">
      <text>首页暂时没加载出来</text>
      <text class="home-error__hint">请检查网络后重试，购物车已保留</text>
      <button @tap="reloadHome">重新加载</button>
    </view>
    <!-- IKU0KH 对齐配送端骨架屏标准：加载态=页内结构骨架（非文案卡） -->
    <view v-show="!homeError">
    <view v-if="homeBlocksError" class="card" style="padding: 16px; margin-bottom: 16px"><text>优惠券暂时加载失败，购物车已保留</text><button @tap="loadHome">重新加载优惠信息</button></view>
    <!-- IKTZ7J 打烊横幅：夜场由店头承担身份与营业状态，打烊横幅仅白天渲染 -->
    <view v-if="!nightMode && campusStore.closedNow" class="closed-banner"
      ><text class="closed-banner__dot">●</text
      ><text class="closed-banner__text">{{
        campusStore.closedBanner
      }}</text></view
    >
    <!-- IKSW1F 通用区块（公告条/banner/双卡售后群）夜场同样显示，白天顺序一位不动（道哥 2026-11-06 反馈找回） -->
    <!-- IKHM1P 公告条：小喇叭+文字，超宽滚动（双份文本无缝循环），空=隐藏 -->
    <view v-if="notice" class="notice-bar"
      ><text class="notice-bar__icon">📢</text
      ><view class="notice-bar__viewport"
        ><view
          class="notice-bar__track"
          :class="{ 'notice-bar__track--roll': noticeScrolls }"
          :style="
            noticeScrolls
              ? { animationDuration: `${Math.max(8, notice.length * 0.45)}s` }
              : undefined
          "
          ><text class="notice-bar__text">{{ notice }}</text
          ><text
            v-if="noticeScrolls"
            class="notice-bar__text notice-bar__gap"
            >{{ notice }}</text
          ></view
        ></view
      ></view
    >
    <view class="search"
      ><text class="search__glass">⌕</text
      ><input
        v-model="keyword"
        class="search__input"
        placeholder="今天想吃什么？"
        placeholder-class="search__placeholder"
        confirm-type="search"
        @confirm="search"
      /><text class="search__button" @tap="search">搜索</text></view
    >
    <swiper
      v-if="!loading && banners.length"
      class="hero"
      autoplay
      circular
      :interval="4000"
      :duration="400"
      indicator-dots
      indicator-color="rgba(255, 255, 255, 0.45)"
      indicator-active-color="#ffffff"
      ><swiper-item v-for="banner in banners" :key="banner.id"
        ><view
          class="hero__slide"
          :class="{ 'hero__slide--link': hasBannerDetail(banner) }"
          :style="bannerStyle(banner)"
          @tap="openBanner(banner)"
          ><image
            v-if="banner.image"
            class="hero__bg"
            :src="banner.image"
            mode="scaleToFill"
          /><!-- IKDEUR 三修（道哥方案）：scaleToFill 严格铺满——图边缘完整展示、
               零裁切零留白，展示对称性完全由设计图决定；防变形由 admin 上传口
               自动裁切到 2.55:1 兜底 --><!-- IKC1AD：用户端 Banner 只显示图片，标题/副标题/角标退为内部字段；
               文字仅在无图兜底帧（渐变底）保留，纯色块无字不可读 --><view
            class="hero__mask"
            v-if="!banner.image && banner.badge"
          ></view
          ><template v-if="!banner.image"
            ><text v-if="banner.badge" class="hero__tag">{{
              banner.badge
            }}</text
            ><text v-if="banner.title" class="hero__title">{{
              banner.title
            }}</text
            ><text v-if="banner.subtitle" class="hero__sub">{{
              banner.subtitle
            }}</text></template
          ></view
        ></swiper-item
      ></swiper
    >
    <!-- 未配置 Banner 时不渲染营销内容；loading 期间保留同构骨架。 -->
    <view v-else-if="loading" class="hero hero--skeleton" />
    <!-- 首页双版块（IKD6FA）：左天天抽奖（进转盘页）+ 右楼栋福利群（弹二维码）。
         左卡转盘未配置/已下线时隐藏，右卡群码未配置时隐藏，都无则整块不渲染；
         卡片背景图走 COS（static.buchuqin.com，图自带右侧装饰，不再叠加 CSS 装饰） -->
    <!-- 2026-09-05 骨架屏：双卡区 loading 期间同构 shimmer 占位（与最终
         版块同栅格），数据到达零跳变；真卡见下方 v-if -->
    <view v-if="loading" class="homeblocks"
      ><view
        v-for="n in 2"
        :key="n"
        class="homeblocks__card homeblocks__card--skeleton"
      ></view
    ></view>
    <view
      v-else-if="homeEntryCount > 0"
      class="homeblocks"
      :class="`homeblocks--${homeEntryCount}`"
    >
      <template v-if="homeEntryCount === 3">
        <view
          v-if="wheelActive"
          class="homeblocks__tile homeblocks__tile--wheel"
          @tap="goWheel"
        >
          <view class="homeblocks__tile-icon homeblocks__tile-icon--wheel">
            <text class="homeblocks__tile-glyph">奖</text>
          </view>
          <text class="homeblocks__tile-title">天天抽奖</text>
          <text class="homeblocks__tile-sub">每日抽券</text>
        </view>
        <view
          v-if="group"
          class="homeblocks__tile homeblocks__tile--group"
          @tap="groupOpen = true"
        >
          <view class="homeblocks__dot" />
          <view class="homeblocks__tile-icon homeblocks__tile-icon--group">
            <text class="homeblocks__tile-glyph">群</text>
          </view>
          <text class="homeblocks__tile-title">售后福利群</text>
          <text class="homeblocks__tile-sub">进群领福利</text>
        </view>
        <view
          v-if="parcelEntryEnabled"
          class="homeblocks__tile homeblocks__tile--parcel"
          @tap="openParcelHall"
        >
          <text v-if="parcelWaitingCount > 0" class="homeblocks__tile-badge">{{ parcelWaitingBadge }}</text>
          <view class="homeblocks__tile-icon homeblocks__tile-icon--parcel">
            <text class="homeblocks__tile-glyph">跑</text>
          </view>
          <text class="homeblocks__tile-title">跑腿服务</text>
          <text
            class="homeblocks__tile-sub"
            :class="{ 'homeblocks__tile-sub--hot': parcelWaitingCount > 0 }"
          >{{ parcelWaitingCount > 0 && parcelMaxRewardText ? `最高 ¥${parcelMaxRewardText}` : "顺路帮拿" }}</text>
        </view>
      </template>
      <template v-else>
        <view
          v-if="wheelActive"
          class="homeblocks__card homeblocks__card--wheel"
          @tap="goWheel"
        >
          <text class="homeblocks__title">天天抽奖</text>
          <text class="homeblocks__sub">每日 1 次 · 优惠券等你拿</text>
          <view class="homeblocks__cta">去试试手气 ›</view>
        </view>
        <view
          v-if="group"
          class="homeblocks__card homeblocks__card--group"
          @tap="groupOpen = true"
        >
          <view class="homeblocks__dot" />
          <text class="homeblocks__title">售后福利群</text>
          <text class="homeblocks__sub">进群领福利 · 优惠早知道</text>
          <view class="homeblocks__cta">一键加入 ›</view>
        </view>
        <view
          v-if="parcelEntryEnabled"
          class="homeblocks__card homeblocks__card--parcel"
          @tap="openParcelHall"
        >
          <view class="homeblocks__parcel-head">
            <text class="homeblocks__title">跑腿服务</text>
            <text
              class="homeblocks__parcel-pill"
              :class="{ 'homeblocks__parcel-pill--hot': parcelWaitingCount > 0 }"
            >{{ parcelWaitingCount > 0 ? `${parcelWaitingCount} 单待抢` : "顺路赚零花" }}</text>
          </view>
          <text class="homeblocks__sub">{{
            parcelWaitingCount > 0 && parcelMaxRewardText
              ? `当前最高报酬 ¥${parcelMaxRewardText} · 顺路就能赚`
              : "顺路接单 · 2 元起送到寝室"
          }}</text>
          <view class="homeblocks__cta homeblocks__cta--parcel">{{ parcelWaitingCount > 0 ? "去抢单 ›" : "抢单大厅 ›" }}</view>
        </view>
      </template>
    </view>
    <!-- 分类横滑条（2026-08-22）：单行展示，左右滑动看更多。
         IKCNRB：可滑动感知——右缘渐隐+「›」指示，滑到最右淡出
         IKDBFT（2026-09-04）：首页分类条下线（道哥），同款移至商品页搜索框下方；
         整块保留，恢复 = 删除 v-if="false" -->
    <view v-if="false" class="categories card"
      ><scroll-view
        scroll-x
        class="categories__scroll"
        enhanced
        :show-scrollbar="false"
        @scroll="onCategoryScroll"
        ><view class="categories__row"
          ><!-- 加载占位（2026-08-24）：骨架圆+名条与真条同构，数据到达零跳变 --><template
            v-if="loading"
            ><view v-for="n in 8" :key="n" class="category category--skeleton"
              ><view class="category__image" /><text class="category__name"
                >　</text
              ></view
            ></template
          ><template v-else
            ><view
              v-for="item in rowCategories"
              :key="item.id"
              class="category"
              @tap="pickCategory(item)"
              ><view class="category__image"
                ><image :src="categoryImage(item)" mode="aspectFit" /></view
              ><text class="category__name">{{ item.name }}</text></view
            ></template
          ></view
        ></scroll-view
      ><!-- 右缘滑动指示：纯视觉不拦截手势（pointer-events:none） --><view
        v-if="categoryOverflow"
        class="categories__hint"
        :class="{ 'categories__hint--end': !categoryCanScrollRight }"
        ><text class="categories__hint-arrow">›</text></view
      ></view
    >
    <!-- 促销模块卡（IKAHFG/ADR-0006）：秒杀/临期分组，横滑，无活动不占位。
         IKBW0K：倒计时移除（多活动结束时间不一，单一倒计时失真）；整卡改为
         分类页「限时秒杀」入口——点击秒杀商品/版块均跳分类页特殊分类 -->
    <view
    ><view
      v-for="g in promoGroups"
      :key="g.type"
      class="promo card"
      role="button"
      @tap="goPromoCategory(g.type)"
      ><view class="promo__head"
        ><!-- IKCN5W 终稿：倒计时移除（道哥 0902），头部只留标题 --><text
          class="promo__title"
          :class="{ 'promo__title--hot': g.type === 'seckill' }"
          >{{ g.title }}</text
        ></view
      ><!-- IKCN5W：一行 4 个（去商品名，图即锚点）；:key=offset 换批时整组
           重建触发从下往上入场动画（四项同步，无错峰） -->
      <view v-if="g.type === 'seckill'" class="promo__grid" :key="seckillOffset"
        ><view
          v-for="item in seckillWindow"
          :key="seckillOffset + '-' + item.id"
          class="promo__item promo__item--grid"
          ><image
            class="promo__image promo__image--grid"
            :src="item.product.image"
            mode="aspectFit"
            :alt="item.product.name"
          /><view class="promo__bottom promo__bottom--grid"
            ><text class="price"
              ><text class="price__symbol">¥</text
              >{{ fenToYuan(item.product.price) }}</text
            ><text class="promo__strike"
              >¥{{ fenToYuan(item.product.originalPrice) }}</text
            ></view
          ></view
        ></view
      ><scroll-view
        v-else
        scroll-x
        class="promo__scroll"
        enhanced
        :show-scrollbar="false"
        ><view class="promo__row"
          ><view v-for="item in g.items" :key="item.id" class="promo__item"
            ><image
              class="promo__image"
              :src="item.product.image"
              mode="aspectFit"
              :alt="item.product.name"
            /><text class="promo__name">{{ item.product.name }}</text
            ><view class="promo__bottom"
              ><text class="price"
                ><text class="price__symbol">¥</text
                >{{ fenToYuan(item.product.price) }}</text
              ><text class="promo__strike"
                >¥{{ fenToYuan(item.product.originalPrice) }}</text
              ></view
            ></view
          ></view
        ></scroll-view
      ></view
    >
    <view class="section-title"
      ><text class="section-title__main">{{ homeFeaturedName }}</text
      ><text class="section-title__sub" @tap="goCategory"
        ><!-- IK9VQ3：chevron 形状即 >，改 chip 暗示可点 -->
        <text class="link-chip">更多</text></text
      ></view
    >
    <!-- IKTZ7J 夜宵店区（地址定楼）：店头引导态 / 店头身份+夜货架；
         白天仍为推荐网格，日夜结构一一对应 -->
    <template v-if="nightMode">
      <view v-if="nightError" class="nhm__guide card"
        ><text class="nhm__guide-title">夜宵好物暂时没加载出来</text
        ><text class="nhm__guide-sub">保留了你的购物车</text
        ><button class="nhm__guide-btn" @tap="loadHome">重新加载</button></view
      >
      <view v-else-if="nightNoAddress" class="nhm__guide card"
        ><text class="nhm__guide-title">先完善收货地址</text
        ><text class="nhm__guide-sub">添加本楼寝室地址后，自动进入本楼夜宵店</text
        ><button class="nhm__guide-btn" @tap="goAddress">添加地址</button></view
      >
      <view v-else-if="nightMissing" class="nhm__guide card"
        ><text class="nhm__guide-title">{{ nightBuildingName }}·夜宵店筹备中</text
        ><text class="nhm__guide-sub">本楼夜宵店正在招募楼长，开业后即可下单送到寝室</text
        ><button class="nhm__guide-btn" @tap="goNightRecruit">了解楼长招募</button></view
      >
      <view v-else-if="nightLoading" class="grid"
        ><view v-for="n in 4" :key="n" class="skeleton" /></view
      >
      <view v-else-if="!nightStoreId" class="nhm__guide card"
        ><text class="nhm__guide-sub">正在准备今晚的好物…</text></view
      >
      <!-- 道哥 2026-11-09：夜场推荐网格与白天同款 ProductCard（店头卡/独立货架/常驻车条全部去除） -->
      <view v-else-if="!nightCards.length" class="grid-empty"
        ><text class="muted">货架暂时空着，去「商品」页逛逛</text></view
      >
      <view v-else class="grid"
        ><ProductCard
          v-for="p in nightCards"
          :key="p.id"
          :product="p"
          :quantity="nightQty(p.id)"
          @add="addNight"
          @remove="removeNight"
          @open="openNight"
      /></view>
    </template>
    <view v-else>
    <view v-if="loading" class="grid"
      ><view v-for="n in 4" :key="n" class="skeleton" /></view
    ><view v-else-if="!products.length" class="grid-empty"
      ><text class="muted">货架暂时空着，去「商品」页逛逛</text></view
    ><view v-else class="grid"
      ><ProductCard
        v-for="p in products"
        :key="p.id"
        :product="p"
        :quantity="cart.quantity(p.id)"
        @add="add"
        @remove="remove"
        @open="open"
    /></view>
  </view>
  </view><!-- ↑ IKTZ7J 首页日夜同构完成：区块/卡片/交互完全一致，仅数据源按渠道 -->
  </view>

  <!-- 进群弹窗（IKD6FA 复用 IKAJSZ）：show-menu-by-longpress 长按识别；
       IKDERY 未配置态：气泡占位 + 筹备中文案 + 去逛逛引导 -->
  <view v-if="groupOpen" class="group-mask" @tap="groupOpen = false"
    ><view class="group-pop" @tap.stop
      ><!-- 已配置态：二维码 + 长按识别 -->
      <template v-if="group"
        ><text class="group-pop__title">售后福利群</text
        ><image
          class="group-pop__qr"
          :src="group"
          mode="widthFix"
          show-menu-by-longpress
        ></image
        ><!-- IKRSJ3 #114：文案校区可配（groupQrcodeTip），空=默认。注释后直接开新标签，游离 > 六复现 -->
        <text class="group-pop__tip">{{
          campusStore.groupQrcodeTip || "长按识别二维码，加入群聊"
        }}</text
        ><button class="group-pop__close" @tap="groupOpen = false">
          我知道了
        </button></template
      ><!-- 未配置态（IKDERY）：CSS 对话气泡占位 -->
      <template v-else
        ><text class="group-pop__title">售后福利群</text
        ><view class="group-pop__placeholder"
          ><view class="group-pop__bubble"
            ><view class="group-pop__bubble-dots"
              ><view /><view /><view /></view></view></view
        ><text class="group-pop__empty-title">福利群筹备中</text
        ><text class="group-pop__tip"
          >{{
            campusStore.groupQrcodeTip ||
            "楼栋专属福利与优惠早知道，群码上线后第一时间开放"
          }}</text
        ><view class="group-pop__btns"
          ><button class="group-pop__close" @tap="groupOpen = false">
            我知道了
          </button>
          <button class="group-pop__primary" @tap="goBrowseFromGroup">
            先去逛逛
          </button></view
        ></template
      ></view
    ></view
  >
  <!-- IKDETO 迎新礼包：注册当次弹一次 -->
  <!-- IKE3HT 加购收网：未绑手机号点「＋」弹授权（拍板A 不可跳过），绑定成功补执行加购 -->
  <PhoneGate
    v-if="phoneGateOpen && session.needsPhone"
    @bound="onPhoneBound"
    @close="phoneGateOpen = false"
  />
  <WelcomeGift
    v-if="giftOpen"
    :coupons="signupCoupons"
    :night="nightMode"
    @use="onGiftUse"
    @close="giftOpen = false"
  />
  <!-- IKDB7W：天天抽奖原地弹层（WheelPanel 公共组件，pages/wheel 仅作分享落地） -->
  <view v-if="wheelOpen && !nightMode" class="wheel-sheet-mask" @tap="wheelOpen = false">
    <view class="wheel-sheet" @tap.stop>
      <view class="wheel-sheet__close" @tap="wheelOpen = false">✕</view>
      <view class="wheel-sheet__inner">
        <view class="wheel-sheet__head"></view>
        <view class="wheel-sheet__panel"><WheelPanel /></view>
      </view>
    </view>
  </view>
  <TabBar :current="0" />
  <CartOverlay v-if="!nightMode && !homeError" /><!-- IKTZ7J 夜场无常驻车条（与白天一致），购物车走 Tab -->

<!-- IKQYUD 每日福利群弹窗：居中大卡，长按识别进群 -->
<view v-if="groupAdOpen" class="gad-mask" @tap="groupAdOpen = false">
  <view class="gad" @tap.stop>
    <view class="gad__head">
      <view class="gad__badge"></view>
      <view class="gad__titles">
        <text class="gad__title">售后福利群</text>
        <text class="gad__sub">专属售后通道 · 福利优先享</text>
      </view>
      <text class="gad__close" role="button" aria-label="关闭" @tap="groupAdOpen = false">✕</text>
    </view>
    <view class="gad__body">
      <image
        :src="campusStore.afterSalesGroupQrcode"
        class="gad__qr"
        mode="aspectFit"
        show-menu-by-longpress
      />
      <text class="gad__hint">长按识别二维码 · 加入福利群</text>
      <text class="gad__hint--sub">售后进度提醒 · 专属优惠券第一时间掌握</text>
      <button class="gad__btn" @tap="groupAdOpen = false">我知道了</button>
    </view>
    </view>
  </view>
</view>
</template>

<style scoped lang="scss">
.home-error { margin: 20px 0; padding: 24px; display: flex; flex-direction: column; gap: 12px; color: #173d2e; }
.home-error__hint { color: #52675e; font-size: 14px; line-height: 1.6; }
.home-error button { min-height: 44px; margin: 4px 0 0; background: #e2f5e9; color: #174c34; font-size: 15px; }
@import "../../styles/theme.scss";
.home {
  padding-top: calc(30rpx + env(safe-area-inset-top));
  /* 底部补偿（2026-08-23）：推荐网格末行不压在自绘 TabBar 下 */
  padding-bottom: calc(140rpx + env(safe-area-inset-bottom));
}
.brand-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
}
.brand {
  font-size: 40rpx;
  font-weight: 900;
  color: $primary-dark;
  letter-spacing: 1rpx;
}
.brand-dot {
  width: 10rpx;
  height: 10rpx;
  border-radius: 50%;
  background: $primary;
}
.location {
  min-height: 82rpx;
  display: flex;
  align-items: center;
  gap: 12rpx;
  font-weight: 700;
}
.pin {
  color: $primary;
  font-size: 30rpx;
}
.down {
  color: $primary-dark;
}
/* ---------- 打烊停单横幅（IKG1C）：浅底深字柔和提示，导航区下首位 ---------- */
.closed-banner {
  margin-top: 20rpx;
  display: flex;
  align-items: center;
  gap: 14rpx;
  padding: 18rpx 26rpx;
  border-radius: 20rpx;
  background: $cream;
  border: 2rpx solid rgba(230, 162, 60, 0.35);
}
/* IKHM1P 公告条：喇叭+跑马灯——双份文本 translateX(-50%) 无缝循环；
   短文本不开动画静态展示；动效仅 transform（低端机不掉帧） */
.notice-bar {
  margin-top: 16rpx;
  display: flex;
  align-items: center;
  gap: 14rpx;
  padding: 14rpx 24rpx;
  border-radius: 18rpx;
  background: rgba(7, 136, 59, 0.06);
  border: 2rpx solid rgba(7, 136, 59, 0.18);
}
.notice-bar__icon {
  font-size: 28rpx;
  flex-shrink: 0;
  line-height: 1;
}
.notice-bar__viewport {
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
}
.notice-bar__track {
  display: inline-flex;
  align-items: center;
}
.notice-bar__track--roll {
  animation-name: notice-roll;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
  /* 时长按文本量由内联 style 下发（小程序 CSS 变量在动效上不可靠） */
}
.notice-bar__text {
  font-size: 26rpx;
  color: #1f7a3f;
  white-space: nowrap;
}
.notice-bar__gap {
  padding-right: 64rpx;
}
@keyframes notice-roll {
  from {
    transform: translateX(0);
  }
  to {
    transform: translateX(-50%);
  }
}
.closed-banner__dot {
  color: $orange;
  font-size: 20rpx;
  flex-shrink: 0;
}
.closed-banner__text {
  font-size: 24rpx;
  font-weight: 700;
  color: #8a5a1e;
  line-height: 1.5;
}
/* IKAJT2：双入口命中区放大（IK9AWL 同款 ≥88rpx 热区规范） */
.loc-campus,
.loc-addr {
  min-height: 88rpx;
  display: inline-flex;
  align-items: center;
}
.loc-sep {
  color: $muted;
}
.search {
  height: 84rpx;
  background: #fff;
  border: 3rpx solid $primary;
  border-radius: 44rpx;
  display: flex;
  align-items: center;
  padding-left: 24rpx;
  overflow: hidden;
}
.search__glass {
  font-size: 40rpx;
  color: $muted;
}
.search__input {
  flex: 1;
  color: $ink;
  margin-left: 12rpx;
  font-size: 25rpx;
  height: 100%;
}
.search__placeholder {
  color: #707973;
}
.search__button {
  align-self: stretch;
  min-width: 126rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(135deg, #41ce69, $primary);
  color: #fff;
  font-weight: 800;
  font-size: 28rpx;
}
.hero {
  aspect-ratio: 2.55/1;
  /* IKDEUR 五修（真凶落网）：实测 banner 渲染宽 = 视口 − 仅左 padding
     （右 padding 不参与 swiper 宽度计算，右侧贴边 25px）——工具端老内核
     对 swiper 组件 width:100% 的计算怪癖。视口锚定显式宽绕开百分比链，
     左右各 28rpx 数学必然对称 */
  width: calc(100vw - 56rpx);
  max-width: calc(100vw - 56rpx);
  border-radius: 28rpx;
  overflow: hidden;
  margin-top: 24rpx;
  background: $primary-soft;
  box-shadow: 0 12rpx 32rpx rgba(21, 117, 54, 0.1);
}
.hero__slide {
  position: relative;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 44rpx 40rpx;
  display: flex;
  flex-direction: column;
  justify-content: center;
  overflow: hidden;
}
/* 真图 Banner：背景图铺满 + 底部深色渐变遮罩，文字置顶保证可读。
 * IKDEUK 二修：image 是微信原生组件（有内在尺寸），inset 定界对它不
 * 生效——上轮删掉显式宽高后图回落默认尺寸直接摆烂。稳妥写法 =
 * left/top 锚定 + 显式 width/height:100%（image 必须显式宽高），不写
 * right/bottom 避免过约束；swiper-item 已 overflow:hidden 兜底裁切 */
.hero__bg {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
}
.hero__mask {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    180deg,
    rgba(7, 40, 20, 0.05) 0%,
    rgba(7, 40, 20, 0.35) 55%,
    rgba(7, 40, 20, 0.72) 100%
  );
}
.hero__slide > text {
  position: relative;
  z-index: 1;
}
/* 可点击 Banner（IK9SNN）：轻按压反馈 */
.hero__slide--link:active {
  opacity: 0.92;
}
.hero__slide--green {
  background: linear-gradient(120deg, #07883b 0%, #25b95a 60%, #41ce69 100%);
}
.hero__slide--orange {
  background: linear-gradient(120deg, #e25c05 0%, #ff7a21 60%, #ffa24d 100%);
}
.hero__slide--dark {
  background: linear-gradient(120deg, #1e2520 0%, #2f4436 60%, #159447 100%);
}
.hero__tag {
  align-self: flex-start;
  font-size: 20rpx;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.92);
  border: 1rpx solid rgba(255, 255, 255, 0.55);
  border-radius: 999rpx;
  padding: 6rpx 20rpx;
}
.hero__title {
  margin-top: 20rpx;
  font-size: 44rpx;
  font-weight: 900;
  color: #fff;
  letter-spacing: 2rpx;
}
.hero__sub {
  margin-top: 12rpx;
  font-size: 24rpx;
  color: rgba(255, 255, 255, 0.85);
}
/* 分类横滑条（2026-08-22）：单行 scroll-x，项不压缩；右缘白色渐隐提示可滑 */
/* IKAHBA 方案A：整条放大一档（图标 88→112 / 文字 20→24 加粗 / 项宽 112→136 /
   间距 24→28），触控目标≥44px、间距≥8px；横滑与渐隐逻辑不动 */
.categories {
  position: relative;
  margin-top: 22rpx;
  padding: 28rpx 0;
  overflow: hidden;
}
.categories__scroll {
  width: 100%;
  white-space: nowrap;
}
/* H5 端隐藏滚动条（微信端靠 enhanced show-scrollbar） */
.categories__scroll ::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
.categories__row {
  display: inline-flex;
  gap: 28rpx;
  /* IKBW0J：右侧不留 padding——末位分类被卡片边缘硬切「只露一半」，暗示可滑动 */
  padding: 0 0 0 28rpx;
}
.category {
  flex-shrink: 0;
  width: 136rpx;
  text-align: center;
  font-size: 24rpx;
  color: $ink;
  font-weight: 700;
}
.category__name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* IKBW0J：原右缘 48rpx 白色渐隐已移除——渐隐会把「露一半」的末位图标罩白，
   改由 overflow:hidden 硬裁切出半个图标（更明确的可滑动暗示） */
.category__image {
  width: 112rpx;
  height: 112rpx;
  margin: 0 auto 12rpx;
  border-radius: 50%;
  background: $primary-soft;
  overflow: hidden;
  transition: transform 0.12s ease;
}
/* IKAHBA：按压反馈，图标缩到 0.92 不移位 */
.category:active .category__image {
  transform: scale(0.92);
}
.category:nth-child(2n) .category__image {
  background: $cream;
}
.category__image image {
  width: 100%;
  height: 100%;
}
/* 加载占位（2026-08-24）：圆图+名条与真条同宽高，shimmer 与全端同款 */
.category--skeleton .category__image {
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: categories-pulse 1.2s infinite;
}
.category--skeleton .category__name {
  height: 24rpx;
  margin: 12rpx auto 0;
  border-radius: 12rpx;
  overflow: hidden;
  color: transparent;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: categories-pulse 1.2s infinite;
}
@keyframes categories-pulse {
  50% {
    opacity: 0.55;
  }
}
/* IKCNRB：右缘滑动指示——白色渐隐 + 浮动「›」圆钮（纯视觉，不拦截手势）；
   滑到最右整体淡出；首次进入另有 scroll-left 引导动画（见脚本） */
.categories__hint {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 88rpx;
  pointer-events: none;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  transition: opacity 0.2s ease;
}
.categories__hint::before {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0), #fff 78%);
}
.categories__hint-arrow {
  position: relative;
  width: 40rpx;
  height: 40rpx;
  margin-right: 12rpx;
  border-radius: 50%;
  background: #fff;
  border: 2rpx solid rgba(21, 117, 54, 0.16);
  box-shadow: 0 4rpx 12rpx rgba(21, 117, 54, 0.14);
  font-size: 26rpx;
  font-weight: 900;
  color: $primary;
  line-height: 36rpx;
  text-align: center;
  animation: hint-nudge 1.6s ease-in-out infinite;
}
@keyframes hint-nudge {
  50% {
    transform: translateX(5rpx);
  }
}
@media (prefers-reduced-motion: reduce) {
  .categories__hint-arrow {
    animation: none;
  }
}
.categories__hint--end {
  opacity: 0;
}
/* ---------- 促销模块卡（IKAHFG/ADR-0006）：形态对齐分类横滑条 ---------- */
.promo {
  position: relative;
  margin-top: 22rpx;
  overflow: hidden;
}
.promo::after {
  content: "";
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 48rpx;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0), #fff);
  pointer-events: none;
}
.promo__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 26rpx 28rpx 8rpx;
}
.promo__title {
  font-size: 30rpx;
  font-weight: 900;
}
/* 秒杀标题红色强调（截图促销调，与价格色呼应） */
.promo__title--hot {
  color: #ff4d18;
}
/* 倒计时/「超值购 ›」均已随 IKCN5W 终稿移除（道哥 0902） */
.promo__scroll {
  width: 100%;
  white-space: nowrap;
}
.promo__scroll ::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}
.promo__row {
  display: inline-flex;
  gap: 20rpx;
  padding: 16rpx 28rpx 24rpx;
}
.promo__item {
  flex-shrink: 0;
  width: 176rpx;
}
/* IKCN5W 0902 定稿：3 列风格（干净图+价无卡底）+ 一行 4 个——图缩小到
   132rpx、margin 20rpx（flex 等分，不用 grid gap：部分微信内核不认） */
.promo__grid {
  display: flex;
  padding: 24rpx 28rpx 28rpx;
}
.promo__item--grid {
  flex: 1;
  width: auto;
  min-width: 0;
  margin-left: 30rpx;
  animation: seckill-rise 0.32s ease both;
  transition: opacity 0.15s ease;
}
.promo__item--grid:first-child {
  margin-left: 0;
}
.promo__item--grid:active {
  opacity: 0.88;
}
@keyframes seckill-rise {
  from {
    transform: translateY(48rpx);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .promo__item--grid {
    animation: none;
  }
}
.promo__image--grid {
  display: block;
  width: 100%;
  /* 126rpx：道哥手调 100 偏小（aspectFit 扁框两侧灰边吃图）与不挤的平衡点 */
  height: 126rpx;
  border-radius: 12rpx;
  background: #f7f8f7;
}
.promo__bottom--grid {
  display: block;
  margin-top: 8rpx;
}
.promo__bottom--grid .price {
  display: block;
  font-size: 26rpx;
  font-weight: 900;
}
.promo__bottom--grid .price__symbol {
  font-size: 16rpx;
}
.promo__bottom--grid .promo__strike {
  display: block;
  margin-top: 2rpx;
  font-size: 16rpx;
}
/* 右上角「换一组」icon 已随 IKCN5W 移除（自动轮换 + 上滑过渡承担“换”的感知） */
.promo__image {
  width: 130rpx;
  height: 130rpx;
  border-radius: 20rpx;
  background: $primary-soft;
  display: block;
}
.promo__name {
  display: block;
  font-size: 24rpx;
  font-weight: 700;
  margin-top: 10rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.promo__bottom {
  display: flex;
  align-items: baseline;
  gap: 8rpx;
  margin-top: 4rpx;
}
.promo__bottom .price {
  color: #ff4d18;
}
.promo__strike {
  text-decoration: line-through;
  color: $muted;
  font-size: 20rpx;
}
.grid-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 390rpx;
}
.grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 18rpx;
}
.skeleton {
  height: 390rpx;
  border-radius: 26rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: pulse 1.2s infinite;
}
@keyframes pulse {
  50% {
    opacity: 0.55;
  }
}
/* ---------- 首页双版块（IKD6FA）：左天天抽奖 + 右楼栋福利群 ---------- */
.homeblocks {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16rpx;
  margin-top: 20rpx;
}
.homeblocks--1 {
  grid-template-columns: 1fr;
}
.homeblocks--2 {
  grid-template-columns: 1fr 1fr;
}
.homeblocks--3 {
  grid-template-columns: repeat(3, 1fr);
  gap: 14rpx;
}
.homeblocks--1 .homeblocks__card {
  min-height: 156rpx;
  padding: 26rpx 30rpx;
}
.homeblocks__card--parcel {
  background: linear-gradient(135deg, #e5f6eb 0%, #f3fbf6 100%);
  border-color: #cfe6d7;
  box-shadow: 0 8rpx 24rpx rgba(15, 62, 34, 0.06);
}
.homeblocks__card--parcel .homeblocks__title {
  color: #0f331e;
}
.homeblocks__card--parcel .homeblocks__sub {
  color: #476855;
}
.homeblocks__parcel-head {
  display: flex;
  align-items: center;
  gap: 10rpx;
  flex-wrap: wrap;
}
.homeblocks__parcel-pill {
  font-size: 18rpx;
  font-weight: 700;
  color: #11803b;
  background: #ffffff;
  border: 1px solid #cce5d5;
  padding: 2rpx 12rpx;
  border-radius: 999rpx;
}
.homeblocks__parcel-pill--hot {
  color: #ffffff;
  background: linear-gradient(135deg, #ff6b2c 0%, #ef4444 100%);
  border-color: transparent;
  box-shadow: 0 4rpx 12rpx rgba(239, 68, 68, 0.24);
}
.homeblocks__tile-badge {
  position: absolute;
  top: 10rpx;
  right: 10rpx;
  padding: 3rpx 10rpx;
  border-radius: 999rpx;
  background: linear-gradient(135deg, #ff6b2c 0%, #ef4444 100%);
  color: #ffffff;
  font-size: 18rpx;
  font-weight: 800;
  line-height: 1.25;
  box-shadow: 0 4rpx 10rpx rgba(239, 68, 68, 0.26);
}
.homeblocks__tile-sub--hot {
  color: #d9480f !important;
  font-weight: 700;
}
.homeblocks__cta--parcel {
  display: inline-flex;
  align-items: center;
  padding: 6rpx 18rpx;
  border-radius: 999rpx;
  background: #169e4b;
  color: #ffffff !important;
  font-size: 20rpx;
}
/* 3 项并排：图标 + 文字轻巧金刚格 */
.homeblocks__tile {
  position: relative;
  border-radius: 26rpx;
  padding: 24rpx 12rpx 22rpx;
  background: #ffffff;
  border: 1px solid #e4ede7;
  box-shadow: 0 6rpx 20rpx rgba(15, 42, 26, 0.045);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8rpx;
}
.homeblocks__tile:active {
  transform: scale(0.97);
  opacity: 0.92;
}
.homeblocks__tile-icon {
  width: 72rpx;
  height: 72rpx;
  border-radius: 22rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4rpx;
}
.homeblocks__tile-icon--wheel {
  background: linear-gradient(145deg, #e2f7e4 0%, #c8f0cf 100%);
  color: #0f7a38;
}
.homeblocks__tile-icon--group {
  background: linear-gradient(145deg, #fff1e2 0%, #ffe0c2 100%);
  color: #c2570f;
}
.homeblocks__tile-icon--parcel {
  background: linear-gradient(145deg, #e5f6eb 0%, #c6eed6 100%);
  color: #169e4b;
}
.homeblocks__tile-glyph {
  font-size: 34rpx;
  font-weight: 900;
  line-height: 1;
}
.homeblocks__tile-title {
  font-size: 26rpx;
  font-weight: 800;
  color: #13221a;
  line-height: 1.2;
}
.homeblocks__tile-sub {
  font-size: 20rpx;
  color: #6f8076;
  line-height: 1.2;
}
.homeblocks__card {
  position: relative;
  /* 加高（道哥 25.png 反馈）：164→200rpx */
  min-height: 200rpx;
  border-radius: 28rpx;
  padding: 24rpx 24rpx;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  overflow: hidden;
  border: 2rpx solid rgba(21, 148, 71, 0.06);
}
/* 卡片背景图 v3（COS static.buchuqin.com）：v1 源图自带白边 → v2 裁边后右缘仍带
   一圈柔光渐变（贴边像描边）→ v3 在包围盒基础上四边再内缩 24px 切进纯填充区；
   图自带右侧装饰，right center/cover 保住装饰区，文字压左侧留白区，同色兜底 */
.homeblocks__card--wheel {
  background:
    url("https://static.buchuqin.com/app/public/home-card-wheel-v4.webp") right
      center / cover no-repeat,
    #e2f7e4;
  border-color: rgba(37, 185, 90, 0.28);
  box-shadow: 0 8rpx 24rpx rgba(7, 136, 59, 0.08);
}
.homeblocks__card--wheel .homeblocks__title,
.homeblocks__card--wheel .homeblocks__cta {
  color: $primary-dark;
}
.homeblocks__card--wheel .homeblocks__sub {
  color: #2f8a52;
}
.homeblocks__card--group {
  background:
    url("https://static.buchuqin.com/app/public/home-card-group-v4.webp") right
      center / cover no-repeat,
    #fff1e2;
  border-color: rgba(255, 122, 33, 0.24);
  box-shadow: 0 8rpx 24rpx rgba(217, 95, 16, 0.08);
}
.homeblocks__card--group .homeblocks__title,
.homeblocks__card--group .homeblocks__cta {
  color: #c2570f;
}
.homeblocks__card--group .homeblocks__sub {
  color: #b96f33;
}
.homeblocks__title {
  font-size: 30rpx;
  font-weight: 900;
  letter-spacing: 1rpx;
}
.homeblocks__sub {
  font-size: 20rpx;
  margin-top: 6rpx;
}
.homeblocks__cta {
  font-size: 18rpx;
  font-weight: 800;
  margin-top: 12rpx;
}
/* 右上红点：群卡暗示新福利 */
.homeblocks__dot {
  position: absolute;
  top: 18rpx;
  right: 22rpx;
  width: 16rpx;
  height: 16rpx;
  background: #ff4d2e;
  border-radius: 50%;
  border: 3rpx solid #fdf8ef;
}
/* 按压反馈：轻缩放不位移 */
.homeblocks__card:active {
  transform: scale(0.97);
  opacity: 0.92;
}
/* ---------- 2026-09-05 首页骨架屏：banner/双卡与真模块同构占位，
   shimmer 与购物车/分类条/网格全端同款（pulse 复用 .skeleton 的 keyframes） */
.hero--skeleton {
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: pulse 1.2s infinite;
  box-shadow: none;
}
.homeblocks__card--skeleton {
  border: none;
  box-shadow: none;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: pulse 1.2s infinite;
}
/* ---------- 进群弹窗（IKD6FA 复用 IKAJSZ 同款交互） ---------- */
.group-mask {
  position: fixed;
  inset: 0;
  background: rgba(10, 30, 18, 0.55);
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
}
.group-pop {
  width: 560rpx;
  background: #fff;
  border-radius: 28rpx;
  padding: 40rpx 36rpx 30rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.group-pop__title {
  font-size: 32rpx;
  font-weight: 900;
  color: $primary-dark;
}
.group-pop__qr {
  width: 440rpx;
  margin: 28rpx 0 8rpx;
  border-radius: 12rpx;
}
.group-pop__tip {
  font-size: 24rpx;
  color: $muted;
  margin-bottom: 26rpx;
}
.group-pop__close {
  width: 100%;
  min-height: 84rpx;
  background: $primary-soft;
  border-radius: 20rpx;
  font-size: 28rpx;
  font-weight: 700;
  color: $primary-dark;
}
/* IKDERY：未配置态——CSS 对话气泡占位 + 双按钮（次级知道了/主级先去逛逛） */
.group-pop__placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.group-pop__bubble {
  width: 160rpx;
  height: 120rpx;
  margin: 30rpx 0 26rpx;
  background: linear-gradient(135deg, #ff9a5c, #ff7a21);
  border-radius: 36rpx 36rpx 36rpx 8rpx;
  box-shadow: 0 10rpx 24rpx rgba(217, 95, 16, 0.25);
  display: flex;
  align-items: center;
  justify-content: center;
}
.group-pop__bubble-dots {
  display: flex;
  gap: 14rpx;
}
.group-pop__bubble-dots view {
  width: 16rpx;
  height: 16rpx;
  border-radius: 50%;
  background: #fff;
  opacity: 0.92;
}
.group-pop__empty-title {
  font-size: 34rpx;
  font-weight: 900;
  color: #c2570f;
  margin-bottom: 10rpx;
}
.group-pop__btns {
  display: flex;
  gap: 20rpx;
  margin-top: 34rpx;
}
.group-pop__btns .group-pop__close {
  flex: 1;
  min-width: 0;
}
.group-pop__primary {
  flex: 1;
  min-height: 84rpx;
  background: linear-gradient(120deg, #ff7a21, #e25c05);
  border-radius: 20rpx;
  font-size: 28rpx;
  font-weight: 700;
  color: #fff;
}
.group-pop__primary::after {
  border: none;
}
.group-pop__close::after {
  border: none;
}
/* ---------- IKDB7W：天天抽奖弹层（压过 group-mask z-30，结果弹窗在组件内 z-100） ---------- */
.wheel-sheet-mask {
  position: fixed;
  inset: 0;
  background: rgba(8, 30, 18, 0.6);
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
}
.wheel-sheet {
  position: relative;
  width: 620rpx;
  animation: wheel-sheet-in 0.26s cubic-bezier(0.34, 1.3, 0.64, 1);
}
@keyframes wheel-sheet-in {
  from {
    transform: scale(0.88);
    opacity: 0;
  }
}
.wheel-sheet__close {
  position: absolute;
  top: 20rpx;
  right: 20rpx;
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background: rgba(150, 20, 8, 0.55);
  border: 3rpx solid #f2cf6e;
  color: #ffedbe;
  font-size: 26rpx;
  font-weight: 900;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2;
}
/* IKDDHF：节庆红底背景图 v2（COS：static.buchuqin.com/app/public/wheel-bg-festive-v2.webp，
   图自带「天天抽奖」金色立体标题 + 「不出寝食社·每日抽奖领福利」金胶囊副标题），
   底部朱红淡入防截断感；高度上限 80vh（IKDDHF 二轮：弹层过高被屏幕底边遮挡） */
.wheel-sheet__inner {
  max-height: 80vh;
  overflow-y: auto;
  /* 灯串灯泡沿转盘环外圈分布，弹层边缘会透出 1-2px 横向溢出 → 横向裁掉 */
  overflow-x: hidden;
  border-radius: 32rpx;
  background:
    linear-gradient(
      180deg,
      rgba(230, 58, 23, 0) 0%,
      rgba(230, 58, 23, 0) 82%,
      rgba(230, 58, 23, 0.85) 100%
    ),
    url("https://static.buchuqin.com/app/public/wheel-bg-festive-v2.webp")
      center top / 100% auto no-repeat,
    #e63a17;
  padding-bottom: 28rpx;
}
/* 弹层头（IKDDHF 四轮）：v2 背景图自带标题+副标题胶囊，页头纯留白避让。
   背景 100% auto 宽度锁定（cover 在 tall 屏按高度放大会把胶囊压低导致指针叠压），
   图 750×1333 在 620rpx 宽弹层内恒显示 1102rpx 高，图中胶囊下沿恒在 24.8% ≈ 273rpx；
   留白 326rpx → 转盘整体下移，指针与图中胶囊留约 39rpx 间距 */
.wheel-sheet__head {
  padding-top: 326rpx;
}
.wheel-sheet__panel {
  padding: 0 24rpx;
}

/* IKQYUD 每日福利群弹窗：居中大卡，与订单页福利群卡同语言 */
.gad-mask {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(6, 46, 35, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 48rpx;
}
.gad {
  width: 100%;
  max-width: 580rpx;
  background: #fff;
  border-radius: 28rpx;
  overflow: hidden;
  animation: gad-pop 0.2s ease;
}
@keyframes gad-pop {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
}
.gad__head {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 26rpx 28rpx;
  background: linear-gradient(135deg, $primary-dark, $primary);
  color: #fff;
}
.gad__badge {
  position: relative;
  width: 44rpx;
  height: 36rpx;
  border: 3rpx solid rgba(255, 255, 255, 0.95);
  border-radius: 12rpx;
  flex: 0 0 auto;
}
.gad__badge::after {
  content: "";
  position: absolute;
  right: -10rpx;
  bottom: -6rpx;
  width: 16rpx;
  height: 14rpx;
  border: 3rpx solid rgba(255, 255, 255, 0.95);
  border-radius: 6rpx 6rpx 6rpx 2rpx;
  background: linear-gradient(135deg, $primary-dark, $primary);
}
.gad__titles {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  flex: 1;
  min-width: 0;
}
.gad__title {
  font-size: 30rpx;
  font-weight: 800;
  letter-spacing: 2rpx;
}
.gad__sub {
  font-size: 21rpx;
  opacity: 0.85;
}
.gad__close {
  flex: 0 0 auto;
  padding: 6rpx 4rpx 6rpx 20rpx;
  font-size: 28rpx;
  color: rgba(255, 255, 255, 0.85);
}
.gad__body {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 34rpx 34rpx 30rpx;
}
.gad__qr {
  width: 400rpx;
  height: 400rpx;
  border-radius: 20rpx;
  border: 1rpx solid rgba(32, 74, 45, 0.08);
  background: #fafbfa;
}
.gad__hint {
  margin-top: 20rpx;
  font-size: 26rpx;
  font-weight: 700;
  color: #153628;
  letter-spacing: 1rpx;
}
.gad__hint--sub {
  margin-top: 8rpx;
  font-size: 22rpx;
  font-weight: 400;
  color: $muted;
  line-height: 1.6;
}
.gad__btn {
  margin-top: 26rpx;
  width: 100%;
  height: 84rpx;
  line-height: 84rpx;
  border-radius: 42rpx;
  background: linear-gradient(135deg, $primary-dark, $primary);
  color: #fff;
  font-size: 28rpx;
  font-weight: 700;
  border: none;
  box-shadow: 0 10rpx 24rpx rgba(7, 136, 59, 0.18);
}
.gad__btn::after {
  border: none;
}
</style>

<style scoped>
/* IKTZ7J 道哥 2026-11-09：双卡视觉与白天完全一致——夜场换肤 CSS 已移除；
   仅保留底部补偿（夜宵购物车条悬浮留空间） */
.home--night { padding-bottom: calc(260rpx + env(safe-area-inset-bottom)); }
.homeblocks--single { grid-template-columns: minmax(0, 1fr); }

.nhm__guide {
  padding: 60rpx 40rpx;
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  align-items: center;
  text-align: center;
}
.nhm__guide-title {
  font-size: 32rpx;
  font-weight: 800;
}
.nhm__guide-sub {
  font-size: 24rpx;
  color: #999;
}
.nhm__guide-btn {
  margin-top: 8rpx;
  background: #0d6b3a;
  color: #fff;
  font-size: 28rpx;
  border-radius: 999rpx;
  padding: 8rpx 48rpx;
}
.nhm__guide-btn::after {
  border: none;
}
</style>
