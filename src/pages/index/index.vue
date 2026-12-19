<script setup lang="ts">
import { computed, ref, watch } from "vue";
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
import HomeBannerSwiper from "./components/HomeBannerSwiper.vue";
import HomeEntryBlocks from "./components/HomeEntryBlocks.vue";
import HomePromoSection from "./components/HomePromoSection.vue";
import HomeGroupModal from "./components/HomeGroupModal.vue";
import { usableSignupGifts, scopedUiKey, type SignupGiftRow } from "../../utils/signupGifts";
import { nightApi } from "../../api/night";
import { useCartStore } from "../../stores/cart";
import { useNightCartStore } from "../../stores/nightCart";
import { useCampusStore } from "../../stores/campus";
import { parcelApi } from "../../api/parcel";
import { PARCEL_HALL_BANNER_IMAGE } from "../parcel/ui";
import { useBusinessStore } from "../../stores/business";
import { useSessionStore } from "../../stores/session";
import { resolveNightBuildingId } from "../../utils/businessContext";
import { pickCurrentAddress } from "../../utils/currentAddress";
import type {
  Address,
  Banner,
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
const cart = useCartStore(),
  // IKAJT2：校区名接口下发（home().campus.name），空串时模板兜底「选择校区」
  campus = ref(""),
  defaultAddress = ref<Address | null>(null),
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
  products.value = []; banners.value = []; promotions.value = [];
  defaultAddress.value = null;
  nightStoreId.value = ""; nightBuildingId.value = "";
  nightProducts.value = []; nightDetail.value = undefined;
}
async function loadHome(forceRefresh = true, refreshAddresses = forceRefresh) {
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
  const entry = forceRefresh ? await businessStore.refresh() : await businessStore.ensureEntry();
  if (!alive()) return;
  if (nightMode.value !== (entry.inNightSession === true)) clearHomeData();
  nightMode.value = entry.inNightSession === true;
  const needAddresses = refreshAddresses || !defaultAddress.value;
  const [home, addresses] = await Promise.all([
    api.home(nightMode.value ? "night" : "day"),
    needAddresses
      ? nightApi.addresses()
      : Promise.resolve(defaultAddress.value ? [defaultAddress.value] : []),
  ]);
  if (!alive()) return;
  // 当前地址统一走 pickCurrentAddress（道哥 2026-09-09：切地址后首页跟随）
  if (needAddresses) defaultAddress.value = pickCurrentAddress(addresses);
  // IKTZ7J：夜场按当前地址定店（复用刚拉的地址列表，避免二次请求）；
  // IKTU033：首页排序=楼长推荐优先（服务端 storeProducts 排序），前端 ≤18
  if (nightMode.value) await loadNightStore(alive, await resolveNightBuildingId(addresses));
  if (current !== homeGeneration) return;
  campus.value = home.campus.name;
  notice.value = home.notice ?? "";
  // IKG1C：闭店五字段并入共享 campus 状态（详情/分类页从这里取，避免各自再拉）
  campusStore.apply(home.campus);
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
  } catch {
    if (current === homeGeneration) homeError.value = true;
  } finally {
    if (current === homeGeneration) loading.value = false;
  }
}
let addressDirty = false;
onShow(() => {
  const dirty = addressDirty;
  addressDirty = false;
  void loadHome(false, dirty);
});
const parcelEntryEnabled = ref(false);
const parcelWaitingCount = ref(0);
const parcelMaxReward = ref(0);
function openParcelHall() {
  uni.navigateTo({ url: "/pages/parcel/send" });
}
const displayBanners = computed(() => {
  const list = banners.value || [];
  if (businessStore.channel !== "day" || !parcelEntryEnabled.value) return list;
  const hasHall = list.some(
    (b) => b.linkType === "page" && /pages\/parcel\/hall/.test(b.linkUrl || ""),
  );
  if (hasHall) return list;
  return [
    ...list,
    {
      id: "__parcel-hall-banner__",
      title: "校园跑腿 · 抢单大厅",
      subtitle: "回寝室顺手带一件，最快 5 分钟赚一单",
      badge: "顺路赚零花",
      color: "green",
      image: PARCEL_HALL_BANNER_IMAGE,
      detailImage: "",
      content: "",
      linkType: "page" as const,
      linkUrl: "/pages/parcel/hall",
      businessType: "day" as const,
      placement: "home" as const,
      sort: 9999,
      status: "active",
    },
  ];
});
let parcelEntryRequest = 0;
watch(
  () => `${session.user?.id || ""}:${session.user?.campusId || ""}`,
  () => {
    parcelEntryEnabled.value = false;
    parcelWaitingCount.value = 0;
    parcelMaxReward.value = 0;
  },
);
async function loadParcelEntry() {
  const current = ++parcelEntryRequest;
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
  void loadHome(true);
  void loadParcelEntry();
}
onShow(loadParcelEntry);
onHide(() => {
  parcelEntryRequest++;
});
onHide(() => { homeGeneration++; closeHomeOverlays(); });
// IKX23R 首页下拉刷新：用户主动保底刷新手段
onPullDownRefresh(async () => {
  try {
    await Promise.all([loadHome(true), loadParcelEntry()]);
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
      if ((entry.inNightSession === true) !== nightMode.value) await loadHome(false);
    } catch { /* 刷新失败保留当前态，下轮再试 */ }
  }, 60_000);
});
onHide(() => clearInterval(statePollTimer));
function closeHomeOverlays() {
  giftOpen.value = false; groupOpen.value = false; wheelOpen.value = false;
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
  await Promise.all([
    // IKTZ7J 道哥 2026-11-09：双卡视觉与白天一致——夜场同样按转盘配置渲染，
    // 不再强制隐藏抽奖卡（点击仍受 P08 夜场抽奖未开放约束，见 goWheel）
    api.wheel()
      .then((res) => { if (current()) wheelActive.value = res.active; })
      .catch(() => { if (current()) wheelActive.value = false; }),
    (night ? nightApi.coupons() : api.coupons())
      .then((bundle) => {
        if (!current()) return;
        signupCoupons.value = usableSignupGifts([...bundle.mine]);
        signupLoaded.value = true;
        session.setSignupCouponState(night ? "night" : "day", signupCoupons.value.length > 0);
      })
      .catch(() => {
        if (current()) {
          signupCoupons.value = [];
          homeBlocksError.value = true;
          session.setSignupCouponState(night ? "night" : "day");
        }
      }),
  ]);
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
/* ---------- IKQYUD 每日福利群弹窗（道哥 2026-10-27）：当日首进弹一次，与主动点卡共用同一弹层 ---------- */
const groupScopeKey = () => scopedUiKey("groupAdShownDate", session.user?.id, session.user?.campusId);
function maybeShowGroupAd() {
  // 校区配了码才弹；当日已弹过不再弹
  if (!campusStore.afterSalesGroupQrcode) return;
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  if (uni.getStorageSync(groupScopeKey()) === today) return;
  uni.setStorageSync(groupScopeKey(), today);
  groupOpen.value = true;
}
function onGiftUse() {
  giftOpen.value = false;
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
/* ---------- 促销模块卡（IKAHFG/ADR-0006）：倒计时心跳与显隐同步 ---------- */
/** 倒计时心跳：存在未过期促销才启动秒级刷新；离开页面即停 */
const now = useVisibleNow(() =>
  promotions.value.some((x) => Date.parse(x.endsAt) > Date.now()),
);
const pageVisible = ref(false);
onShow(() => {
  pageVisible.value = true;
});
onHide(() => {
  pageVisible.value = false;
});
/** 配送栏双入口（IKAJT2）：校区切换页 / 寝室地址页 */
function goCampus() {
  uni.navigateTo({ url: "/pages/campus/index" });
}
function goAddress() {
  addressDirty = true;
  uni.navigateTo({ url: "/pages/address/index" });
}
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
    <view v-if="homeBlocksError" class="card" style="padding: 16px; margin-bottom: 16px"><text>优惠券暂时加载失败，购物车已保留</text><button @tap="loadHome(true)">重新加载优惠信息</button></view>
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
    <HomeBannerSwiper :banners="displayBanners" :loading="loading" />
    <HomeEntryBlocks
      :loading="loading"
      :wheel-active="wheelActive"
      :has-group="!!group"
      :parcel-entry-enabled="parcelEntryEnabled"
      :parcel-waiting-count="parcelWaitingCount"
      :parcel-max-reward="parcelMaxReward"
      @wheel="goWheel"
      @group="groupOpen = true"
      @parcel="openParcelHall"
    />
    <HomePromoSection
      :promotions="promotions"
      :now="now"
      :visible="pageVisible"
      :seckill-label="campusStore.seckillLabel"
      :clearance-label="campusStore.clearanceLabel"
      @select="goPromoCategory"
    />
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

  <HomeGroupModal
    :open="groupOpen"
    :qrcode="group || ''"
    :tip="campusStore.groupQrcodeTip"
    @close="groupOpen = false"
  />
</template>

<style scoped lang="scss">
@import "../../styles/theme.scss";
.home-error { margin: 20px 0; padding: 24px; display: flex; flex-direction: column; gap: 12px; color: #173d2e; }
.home-error__hint { color: #52675e; font-size: 14px; line-height: 1.6; }
.home-error button { min-height: 44px; margin: 4px 0 0; background: #e2f5e9; color: #174c34; font-size: 15px; }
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
  animation: shimmer-pulse 1.2s infinite;
}
/* ---------- IKDB7W：天天抽奖弹层（结果弹窗在组件内 z-100） ---------- */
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
/* IKTZ7J 道哥 2026-11-09：双卡视觉与白天完全一致——夜场换肤 CSS 已移除；
   仅保留底部补偿（夜宵购物车条悬浮留空间） */
.home--night {
  padding-bottom: calc(260rpx + env(safe-area-inset-bottom));
}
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
