<script setup lang="ts">
import { nightStoreLink, nightTimelineQuery } from "../../utils/nightLink";
import { resolveNightBuildingId, resolveBusinessType, createBusinessRequestScope } from "../../utils/businessContext";
import { computed, nextTick, onUnmounted, ref, shallowRef } from "vue";
import { onLoad, onPageScroll, onShow } from "@dcloudio/uni-app";
import { api } from "../../api";
import { track } from "../../utils/track";
import { getAuthToken, isRetryable } from "../../api/request";
import { useCartStore } from "../../stores/cart";
import { useCampusStore } from "../../stores/campus";
import { fenToYuan } from "../../utils/money";
import { nightDeliveryHint } from "../../utils/nightCartValidation";
import type { Category, Product } from "../../types";
import { setSharedCampusId } from "../../utils/bootCampus";
import { useSessionStore } from "../../stores/session";
import { APP_NAME } from "../../config/app";
import { nightApi } from "../../api/night";
import { useNightCartStore } from "../../stores/nightCart";
import type { NightProduct } from "../../types/night";
import NightProductShelf from '../../components/NightProductShelf.vue';
import { onShareAppMessage, onShareTimeline } from "@dcloudio/uni-app";
/** IKQXK6 分类分享：选中有效分类时分享带 cat 深链（首页 onLoad 消费后
 *  switchTab 回本页并选中该分类）；all/秒杀回落默认品牌分享。
 *  imageUrl 用分类图（无图不传，微信截流首屏）。 */
onShareAppMessage(() => {
  if (nightMode.value) return { title: `${nightBuildingName.value}夜宵店`, path: nightStoreLink({ campusId: useSessionStore().user?.campusId }) };
  const id = active.value;
  track("share", id === "all" || id === "seckill" ? "category" : id); // IKRGLV
  const cat =
    id !== "all" && id !== "seckill"
      ? categories.value.find((c) => c.id === id)
      : undefined;
  const campusId = useSessionStore().user?.campusId;
  if (!cat)
    return {
      title: `${APP_NAME}，零食送到寝室`,
      path: campusId
        ? `/pages/index/index?campus=${campusId}`
        : "/pages/index/index",
    };
  return {
    title: `${cat.name} · ${APP_NAME}零食送到寝室`,
    path: `/pages/index/index?cat=${cat.id}${campusId ? `&campus=${campusId}` : ""}`,
    imageUrl: cat.image || undefined,
  };
});
/** IKQXK6 朋友圈分享：tab 页朋友圈落地=小程序首页+query 拼接——首页
 *  onLoad 的 ?cat= 消费逻辑天然兼容，query 同款即可。 */
onShareTimeline(() => {
  if (nightMode.value) return { title: `${nightBuildingName.value}夜宵店`, query: nightTimelineQuery({ campusId: useSessionStore().user?.campusId }) };
  const id = active.value;
  const cat =
    id !== "all" && id !== "seckill"
      ? categories.value.find((c) => c.id === id)
      : undefined;
  const campusId = useSessionStore().user?.campusId;
  if (!cat) return { title: `${APP_NAME}，零食送到寝室` };
  return {
    title: `${cat.name} · ${APP_NAME}零食送到寝室`,
    query: `cat=${cat.id}${campusId ? `&campus=${campusId}` : ""}`,
    imageUrl: cat.image || undefined,
  };
});
onLoad(query => {
  if (query?.businessType !== 'night') return;
  const campus = String(query?.campus || '');
  if (campus) { useSessionStore().pendingCampus = campus; setSharedCampusId(campus); }
  // IKTZ7J：夜宵深链落首页（地址定店），楼栋/商品参数弃用
  uni.switchTab({ url: "/pages/index/index" });
});
/**
 * 分类页（IKG8PC 终版·美团式完整流；IKH0H9 去「全部」+秒杀进流首段）：
 * - 全量商品与秒杀并行拉取 → [秒杀段, ...分类段] 一次性渲染（零接续/零等待/零闪骨架）
 * - 页面级原生滚动；标题吸顶实时显示当前分类名
 * - 左侧高亮随滚动联动（段头越过吸顶标题下沿即切换；顶部回落=首段，侧栏无「全部」项）
 * - 点侧栏直达段头（秒杀=流内首段同款直达）；侧栏秒杀项随秒杀段有无动态注入
 */
const MOCK = !!import.meta.env.VITE_CAT_MOCK;
const MOCK_CATS: Category[] = Array.from({ length: 6 }, (_, i) => ({
  id: `cat${i + 1}`,
  name: ["零食饮料", "方便速食", "甜品烘焙", "日用百货", "酒水专区", "水果生鲜"][i],
}));
const mockAll = (): Product[] =>
  MOCK_CATS.flatMap((c, ci) =>
    Array.from({ length: 14 }, (_, i) => ({
      id: `${c.id}-p${i + 1}`,
      name: `${c.name}·商品${i + 1}`,
      subtitle: "",
      tag: "",
      weight: 0,
      price: 300 + ((i * 137) % 1500),
      originalPrice: 0,
      stock: 50,
      image: "",
      status: "on-sale",
      sales: 999 - ci * 10 - i,
      categoryId: c.id,
    })),
  );

const active = ref("all");
const keyword = ref("");
const draft = ref("");
const categories = ref<Category[]>([]);
const loading = ref(true);
const error = ref(false);
const cart = useCartStore();
const campusStore = useCampusStore();
const closedNow = computed(() => campusStore.closedNow);
/* ==================== IKSW1F 夜宵模式（道哥 2026-11-06）：场次中本页整体
   换当前楼栋夜宵店数据——页面结构/段制渲染机器原样复用，侧栏「全部夜宵」
   单项（夜主档无分类体系，将来扩分类自动多段）；加购与购物车条走夜宵
   购物车；搜索/秒杀/推荐等白天专属入口隐藏；场次外回白天零痕迹 ==================== */
const nightMode = ref(false);
const contextError = ref(false), contextPending = ref(true);
let pendingInvocation = 0;
let contextGeneration = 0;
const nightLoadScope = createBusinessRequestScope();
const nightStoreId = ref("");
const nightBuildingId = ref("");
const nightBuildingName = ref("");
const nightOpen = ref(false);
const nightThreshold = ref(0);
const nightProducts = ref<NightProduct[]>([]);
/** IKTZ7J：无地址 / 该楼无店（招募中）引导态 */
const nightNoAddress = ref(false);
const nightMissing = ref(false);
const nightCart = useNightCartStore();
const nightCartCount = computed(() => nightCart.countOf(nightStoreId.value));
const nightCartAmount = computed(() => nightCart.amountOf(nightStoreId.value));
const deliveryHint = computed(() => nightDeliveryHint(nightCartAmount.value, nightThreshold.value));
/** 加购禁用：白天=闭店拦截；夜宵=店未开业（商品上/上架/许可已由接口过滤） */
const addDisabled = computed(() =>
  nightMode.value ? !nightOpen.value : closedNow.value,
);
/** 夜宵使用与首页一致的商品货架；白天的渐进分类流保持独立。 */
async function loadNight() {
  const current = nightLoadScope.begin();
  // 地址或身份尚未确认时不允许沿用上一楼栋的货架。
  nightOpen.value = false; nightProducts.value = [];
  nightStoreId.value = ""; nightBuildingId.value = "";
  loading.value = true;
  error.value = false;
  nightNoAddress.value = false;
  nightMissing.value = false;
  renderSegs.value = 1;
  sections.value = [];
  try {
    // IKTZ7J：地址定楼栋——当前收货地址的 buildingId 是夜宵店事实源
    const memo = await resolveNightBuildingId();
    if (!current()) return;
    if (!memo) {
      nightNoAddress.value = true;
      nightStoreId.value = "";
      nightProducts.value = [];
      nightBuildingName.value = "";
      nightOpen.value = false;
      return;
    }
    const bundle = await nightApi.stores(memo);
    if (!current()) return;
    const row = bundle.stores.find((r) => r.buildingId === memo);
    if (!row || !row.storeId) {
      // 该楼无店（楼长招募中）：筹备态，不再有选楼页
      nightMissing.value = true;
      nightStoreId.value = "";
      nightProducts.value = [];
      nightBuildingName.value = row?.buildingName || "";
      nightOpen.value = false;
      return;
    }
    const [detail, goods] = await Promise.all([
      nightApi.storeDetail(row.storeId),
      nightApi.storeProducts(row.storeId),
    ]);
    if (!current()) return;
    nightStoreId.value = row.storeId;
    nightBuildingId.value = row.buildingId;
    nightBuildingName.value = row.buildingName;
    nightOpen.value = detail.state === "open";
    nightThreshold.value = detail.nightDeliveryThreshold ?? 0;
    nightProducts.value = goods;
    nightCart.refreshProducts(row.storeId, goods);
  } catch {
    if (current.isLatest()) error.value = true;
  } finally {
    if (current.isLatest()) { if (!current()) error.value = true; loading.value = false; if (!nightMode.value) void ensureScrollable(); }
  }
}
/** O(1) 购物车数量索引，避免卡片渲染时每次对 cart.items 线性 find */
const dayQtyMap = computed(() => {
  const map = new Map<string, number>();
  for (const item of cart.cart.items) {
    map.set(item.product.id, item.quantity);
  }
  for (const [id, qty] of Object.entries(cart.pending)) {
    map.set(id, qty);
  }
  return map;
});
/** 加购数量/写入分流：白天=day cart；夜宵=nightCart（按店分桶）。
 *  第三参秒杀标记仅白天语义（夜宵无秒杀段，透传 false） */
function qtyOf(p: Product) {
  return nightMode.value
    ? nightCart.quantityOf(nightStoreId.value, p.id)
    : (dayQtyMap.value.get(p.id) ?? 0);
}
function setQty(p: Product, qty: number, seckill = false) {
  if (nightMode.value) {
    if (!nightOpen.value) return;
    nightCart.setQuantity(
      {
        id: nightStoreId.value,
        buildingId: nightBuildingId.value,
        buildingName: nightBuildingName.value,
      },
      p as unknown as NightProduct,
      qty,
    );
    return;
  }
  void cart.set(p, qty, seckill);
}
/** 夜宵商品卡不跳详情（夜主档资料只有图/名/价，无详情内容） */
function openCard(p: Product) {
  if (nightMode.value) return;
  open(p.id);
}
/** IKTZ7J：地址定楼栋——无地址引导去地址页（不再有选楼页） */
function goNightAddress() {
  uni.navigateTo({ url: "/pages/address/index" });
}
/** 筹备态（本楼无店）：去楼长招募报名 */
function goRecruitNight() {
  uni.navigateTo({ url: "/pages/recruit/index?intent=night" });
}
function goNightCheckout() {
  if (!nightCartCount.value) return;
  if (deliveryHint.value) { uni.showToast({ title: deliveryHint.value, icon: "none" }); return; }
  if (!nightOpen.value) { uni.showToast({ title: '店铺休息中，开门后再来结算', icon: 'none' }); return; }
  uni.navigateTo({
    url: `/pages/night/checkout?storeId=${nightStoreId.value}&buildingId=${nightBuildingId.value}`,
  });
}
/** IKS0W7：栏目标签文案（校区级可配，空回落默认）——侧栏项与段标题同源 */
const seckillName = computed(() => campusStore.seckillLabel || "限时秒杀");
const featuredName = computed(() => campusStore.featuredLabel || "推荐");

/** 完整流：每分类一段（空分类段不渲染，点空分类走空态视图） */
interface CatSeg {
  catId: string;
  catName: string;
  items: Product[];
}
const sections = shallowRef<CatSeg[]>([]);

/** 渐进渲染（2026-09-19 道哥验收纠偏）：**以段为单位生长**——进页面只渲染
 *  首段（身处首分类，不是全目录摊开），滚近尾部续下一段（「滚到分类底部继续
 *  下一分类」的原始体验）；数据仍一次拉全（续段零网络等待，零跳变） */
const renderSegs = ref(1);
function extendRender() {
  renderSegs.value += 1;
}

/** IKGNMV 一单一秒杀：购物车里已有**其他**秒杀品时，本秒杀品不可再加 */
function seckillLocked(p: Product): boolean {
  return (
    p.promotion?.type === "seckill" &&
    !!cart.cart.seckillIdInCart &&
    cart.cart.seckillIdInCart !== p.id
  );
}
/** 2026-09-19 道哥：限制改为点击提示（原置灰禁用） */
const toastSeckillOnly = () =>
  uni.showToast({ title: "秒杀商品只可选购一件", icon: "none" });

/** 渲染出口统一：完整流（秒杀段置顶）/ 搜索伪段 / 空分类空态；
 *  完整流按段制渐进渲染（首段起步，滚近尾部续下一段）——秒杀进流后同享 */
const viewSecs = computed<CatSeg[]>(() => {
  // IKR861：搜索段优先——分类内搜索时 active 停在原分类（不在 sections 段里），
  // 不先判搜索段会误入「空分类」分支渲染整页空
  if (sections.value[0]?.catId === "search")
    return sections.value.slice(0, renderSegs.value);
  if (
    active.value !== "all" &&
    !sections.value.some((s) => s.catId === active.value)
  ) {
    const cat = categories.value.find((c) => c.id === active.value);
    return [{ catId: active.value, catName: cat?.name ?? "", items: [] }];
  }
  return sections.value.slice(0, renderSegs.value);
});
/** 是否已全量渲染（流尾「没有更多了」判定） */
const allRendered = computed(() => renderSegs.value >= sections.value.length);
const products = computed<Product[]>(() =>
  viewSecs.value.flatMap((s) => s.items),
);

/** 首屏加载：全量商品与秒杀并行拉取 → 客户端组装 [秒杀段, ...分类段]
 *  （IKGQ6R 数据核查：单校区 267 SKU 一次请求约 50KB；
 *  IKH0H9 秒杀失败/为空不插段不挡流——促销接口挂了不能连累分类页） */
/** IKR861：load 序号——防抖窗口内连续输入/点击分类时，仅最新一次请求结果
 *  落 sections（旧请求晚到不覆盖新状态，防搜索结果盖掉已切换的分类流） */
let loadSeq = 0;
async function load(opts: { silent?: boolean } = {}) {
  const seq = ++loadSeq;
  const silent = !!opts.silent && sections.value.length > 0;
  if (!silent) {
    loading.value = true;
    renderSegs.value = 1; // 段制渐进：随数据集重置为首段
  }
  error.value = false;
  try {
    const prefetchedProducts = productsPrefetch;
    productsPrefetch = null;
    const rowsP = MOCK
      ? Promise.resolve(mockAll())
      // IKR861：搜索态=分类内搜索——但仅限用户**主动**点过的分类
      // （userPickedCat）；进页自动高亮不算，直接搜索走全品类。
      // 全量分支固定拉全品类——分组流需要全部分类段，误用 active 过滤
      // 会只出单分类段，切分类全空（道哥 2026-10-28 实测）
      : keyword.value
        ? api.products(
            userPickedCat && active.value !== "all" ? active.value : "all",
            keyword.value,
          )
        : (prefetchedProducts ?? api.products("all"));
    if (keyword.value) {
      // 搜索态（IKAHBJ）：结果平铺单段，不参与滚动联动、不插秒杀段（保持现状）
      const rows = await rowsP;
      if (seq !== loadSeq) return;
      sections.value = [{ catId: "search", catName: `“${keyword.value}”`, items: rows }];
    } else {
      // 秒杀复用 onShow 预取（分类接口并行时就拉，侧栏秒杀项与分类项同拍出现）；
      // 预取缺席（异常路径）再自拉兜底
      const prefetchedSeckill = seckillPrefetch;
      seckillPrefetch = null;
      const secsP = MOCK
        ? Promise.resolve(mockAll().slice(0, 2))
        : (prefetchedSeckill ?? api.seckillProducts().catch(() => [] as Product[]));
      // 推荐专区（道哥 2026-09-24）：仅运营勾选的 featured 商品，并行拉取同秒杀模式；
      // 拉不到不插段不挡流（同秒杀容错口径）
      const prefetchedFeatured = featuredPrefetch;
      featuredPrefetch = null;
      const featP = MOCK
        ? Promise.resolve([])
        : (prefetchedFeatured ?? api.featuredProducts().catch(() => [] as Product[]));
      const [rows, secs, feats] = await Promise.all([rowsP, secsP, featP]);
      if (seq !== loadSeq) return;
      const order = categories.value.filter(
        (c) => c.id !== "all" && c.id !== "seckill" && c.id !== "featured",
      );
      const byCat = new Map<string, Product[]>();
      rows.forEach((p) => {
        const k = p.categoryId ?? "";
        if (!byCat.has(k)) byCat.set(k, []);
        byCat.get(k)!.push(p);
      });
      const catSegs = order
        .filter((c) => byCat.get(c.id)?.length)
        .map((c) => ({ catId: c.id, catName: c.name, items: byCat.get(c.id)! }));
      // 段顺序：秒杀（限时）→ 推荐（勾选）→ 分类段；空段不插
      const specialSegs = [
        ...(secs.length
          ? [{ catId: "seckill", catName: seckillName.value, items: secs }]
          : []),
        ...(feats.length
          ? [{ catId: "featured", catName: featuredName.value, items: feats }]
          : []),
      ];
      sections.value = [...specialSegs, ...catSegs];
    }
  } catch (e) {
    // ADR-0005(IKA00Q)：仅网络/服务故障进整页错误态，业务拒绝由 request 层 toast；静默刷新保留旧数据
    if (seq === loadSeq && !silent && isRetryable(e)) error.value = true;
  } finally {
    if (seq === loadSeq) { syncSeckillSide(); loading.value = false; void ensureScrollable(); }
  }
}

/** IKH0H9：侧栏秒杀项跟流走——sections 含秒杀段才注入（unshift 头部），
 *  无（无活动/搜索态）则移除；幂等，重复 load 不重复注入 */
function syncSeckillSide() {
  const has = sections.value.some((s) => s.catId === "seckill");
  const idx = categories.value.findIndex((c) => c.id === "seckill");
  if (has && idx < 0)
    categories.value.unshift({ id: "seckill", name: seckillName.value });
  else if (!has && idx >= 0) categories.value.splice(idx, 1);
  // IKS0W7：已注入项同步校区配置文案（后台改文案重进页面即生效）
  else if (has && idx >= 0) categories.value[idx].name = seckillName.value;
  // 推荐专区（道哥 2026-09-24）：同秒杀模式——有段才注入侧栏（排秒杀项后）
  const hasFeat = sections.value.some((s) => s.catId === "featured");
  const fIdx = categories.value.findIndex((c) => c.id === "featured");
  if (hasFeat && fIdx < 0) {
    const at = categories.value.findIndex((c) => c.id === "seckill");
    categories.value.splice(at >= 0 ? at + 1 : 0, 0, {
      id: "featured",
      name: featuredName.value,
    });
  } else if (!hasFeat && fIdx >= 0) categories.value.splice(fIdx, 1);
  else if (hasFeat && fIdx >= 0) categories.value[fIdx].name = featuredName.value;
}

let cachedWindowHeight = 0;
function getWindowHeight(): number {
  if (!cachedWindowHeight) {
    // #ifdef H5
    cachedWindowHeight = window.innerHeight || 667;
    // #endif
    // #ifndef H5
    cachedWindowHeight = uni.getSystemInfoSync().windowHeight || 667;
    // #endif
  }
  return cachedWindowHeight;
}

/** 严格段制的物理兜底：首段太短（<1.2 屏）时页面滚不动、续段永远触发不了——
 *  静默续段到刚好超出 1.2 屏（下一段只露头，滚动功能可用，初始视觉仍以首段为主） */
async function ensureScrollable() {
  const viewport = getWindowHeight();
  // #ifdef H5
  for (let i = 0; i < sections.value.length; i++) {
    if (allRendered.value) return;
    if (document.body.scrollHeight > viewport * 1.2) return;
    extendRender();
    await nextTick();
  }
  // #endif
  // #ifndef H5
  for (let i = 0; i < sections.value.length; i++) {
    if (allRendered.value) return;
    const h = await new Promise<number>((resolve) => {
      uni
        .createSelectorQuery()
        .select(".page")
        .boundingClientRect((r) => resolve((r as UniApp.NodeInfo)?.height ?? 0))
        .exec();
    });
    if (h > viewport * 1.2) return;
    extendRender();
    await nextTick();
  }
  // #endif
}

/** 秒杀预取（IKH0H9 体验）：onShow 与分类接口并行拉，侧栏秒杀项与分类项同拍
 *  出现（不再等商品全量+分组完成才注入）；load 复用此 Promise 不重拉 */
let seckillPrefetch: Promise<Product[]> | null = null;
/** 推荐专区预取（IKI 道哥 2026-09-24）：仅勾选 featured 商品，空=不插段 */
let featuredPrefetch: Promise<Product[]> | null = null;
/** 全量商品预取：与 cart.load / categories 并行发起 */
let productsPrefetch: Promise<Product[]> | null = null;
let lastDayOwner = "";

/** 搜索（IKAHBJ 改 IKR861）：在当前选中分类内检索——高亮保持不动，
 *  「全部」态搜索=全品类。原「强制切 all」会让选中的类别高亮丢失
 *  （道哥 2026-10-28 实测反馈） */
/** IKR861（道哥 2026-10-29）：搜索框内 ✕ 一键清空——与手动删光同语义
 *  （清词恢复全品类分组流+定位回当前分类段），直接复用 search() 空词路径 */
function clearSearch() {
  draft.value = "";
  void search();
}

async function search() {
  if (searchDebounce) {
    clearTimeout(searchDebounce);
    searchDebounce = null;
  }
  keyword.value = draft.value.trim();
  if (keyword.value) track("search", keyword.value); // IKRGLV 搜索词热度
  scrollTopTo(0);
  await load();
  // IKR861（道哥 2026-10-28）：删光清词恢复分组流后，定位回当前选中分类段
  // （而非回落流头部）——「饮料搜水删光」应停在饮料段继续逛
  if (!keyword.value && active.value && active.value !== "all") {
    const idx = sections.value.findIndex((s) => s.catId === active.value);
    if (idx >= 0) {
      renderSegs.value = Math.max(renderSegs.value, idx + 1);
      await nextTick();
      await scrollToCat(active.value);
    }
  }
}

/** IKR861 输入即搜：内容变动（含删光）防抖 300ms 自动搜索——删光即按空词
 *  搜索恢复全量分类流（修复清空后 keyword 残留导致切分类整页空）。
 *  边沿控制：与生效搜索词相同不重复搜；按钮/键盘确认走 search() 立即搜并清防抖。 */
let searchDebounce: ReturnType<typeof setTimeout> | null = null;
function onDraftInput() {
  if (searchDebounce) clearTimeout(searchDebounce);
  const next = draft.value.trim();
  if (next === keyword.value) return;
  searchDebounce = setTimeout(() => {
    searchDebounce = null;
    void search();
  }, 300);
}

/** IKQX2A 修正版：跳详情时自打标记（goProduct 是唯一入口），onShow 消费。
 *  首版用页面栈 length-2 判断——返回时详情页已出栈，取到的是分类页下面
 *  的页面，守卫永不命中（道哥实测复现）。标记法精确且零歧义。 */
let backFromDetail = false;

/** IKR861（道哥 2026-10-29 实测补）：用户是否**主动**点过分类——搜索范围的
 *  依据。进页面 onShow 会自动高亮首段（秒杀/首分类），那不是用户意图：
 *  没点过分类直接搜索必须全品类，否则「进页搜水」被锁死在自动高亮的
 *  分类里搜不到。点「限时秒杀/推荐」不算分类意图（伪分类无搜索语义）。 */
let userPickedCat = false;

onShow(enterPage);
async function enterPage() {
  const invocation = ++pendingInvocation;
  // IKU0KH 道哥拍板 B 档延伸（数据层）：已有上次数据先渲染 + 后台静默刷新，
  // 整页占位只在冷启动首屏出现；刷新失败保留旧内容（无旧数据才进错误态）
  const hasData = sections.value.length > 0 || !!nightStoreId.value;
  contextPending.value = !hasData;
  try { await loadCategoryPage(); }
  catch { if (invocation === pendingInvocation && !hasData) contextError.value = true; }
  finally { if (invocation === pendingInvocation) contextPending.value = false; }
}
async function loadCategoryPage() {
  const generation = ++contextGeneration;
  nightLoadScope.invalidate();
  ++loadSeq;
  contextError.value = false;
  track('page_view', 'category');
  try {
    await useSessionStore().ensureLogin();
    const type = await resolveBusinessType();
    if (generation !== contextGeneration) return;
    nightMode.value = type === 'night';
  } catch { if (generation === contextGeneration) contextError.value = true; return; }
  if (nightMode.value) {
    await loadNight();
    return;
  }
  // IKQX2A（道哥 2026-10-27）：从商品详情返回——不重置选中分类与浏览位置。
  // 仅轻刷新购物车红点（加购/数量变化跨页可见），数据流/侧栏高亮/滚动
  // 全部保持原样。其余进入（tab 切换/深链/搜索）走原有全量重置逻辑。
  if (backFromDetail && sections.value.length) {
    backFromDetail = false;
    void cart.load();
    return;
  }
  // mock 联调短路：绕过微信登录墙，只渲染完整流（mock 秒杀段=前两个商品验证流结构）
  if (MOCK) {
    categories.value = [...MOCK_CATS];
    active.value = "all";
    await load();
    if (sections.value.length) active.value = sections.value[0].catId;
    return;
  }
  // 切号/切校区时必须清空旧缓存，避免跨校区商品短暂露出
  const dayOwner = `${getAuthToken()}:${useSessionStore().user?.campusId || ""}`;
  if (lastDayOwner && lastDayOwner !== dayOwner) {
    sections.value = [];
    categories.value = [];
    active.value = "all";
    renderSegs.value = 1;
  }
  lastDayOwner = dayOwner;
  const kw = (uni.getStorageSync("searchKeyword") as string) || "";
  if (kw) {
    keyword.value = kw;
    draft.value = kw;
    active.value = "all";
  }
  uni.removeStorageSync("searchKeyword");
  const pickCat = (uni.getStorageSync("categoryPick") as string) || "";
  uni.removeStorageSync("categoryPick");
  if (pickCat) {
    keyword.value = "";
    draft.value = "";
    userPickedCat = true; // 分类深链=用户明确分类意图（首页分类条进来）
  } else {
    userPickedCat = false; // 新一次进入：分类意图清零（搜索默认全品类）
  }
  // Stale-while-revalidate：已有分类流且无新搜索/深链时保留现有内容静默刷新，避免 tab 返回闪骨架
  const canKeep =
    !kw &&
    !pickCat &&
    !keyword.value &&
    sections.value.length > 0 &&
    sections.value[0]?.catId !== "search";
  if (!canKeep) {
    loading.value = true;
    sections.value = [];
    renderSegs.value = 1;
  }
  // cart.load()、categories()、products("all")、seckill、featured 全量并行发起
  const cartP = cart.load().catch(() => {});
  void campusStore.refresh();
  seckillPrefetch = api.seckillProducts().catch(() => [] as Product[]);
  featuredPrefetch = api.featuredProducts().catch(() => [] as Product[]);
  if (!keyword.value) {
    const p = api.products("all");
    p.catch(() => {});
    productsPrefetch = p;
  } else {
    productsPrefetch = null;
  }
  try {
    const loadedCategories = await api.categories();
    if (generation !== contextGeneration) return;
    categories.value = loadedCategories;
  } catch {
    if (generation !== contextGeneration) return;
    try {
      const home = await api.home();
      if (generation !== contextGeneration) return;
      categories.value = home.categories;
    } catch {
      // IKH0H9：双败不再伪造「全部」项——静默刷新保留旧侧栏，首屏清空由 load 兜错误态
      if (generation === contextGeneration && !canKeep) categories.value = [];
    }
  }
  // 预取已到则秒杀项即刻注入（与分类项同帧渲染）；未到则等 load 尾部 syncSeckillSide 兜
  const secsEarly = seckillPrefetch;
  if (secsEarly) {
    void secsEarly.then((rows) => {
      if (generation !== contextGeneration) return;
      if (rows.length && !categories.value.some((c) => c.id === "seckill"))
        categories.value.unshift({ id: "seckill", name: seckillName.value });
    });
  }
  const featEarly = featuredPrefetch;
  if (featEarly) {
    void featEarly.then((rows) => {
      if (generation !== contextGeneration) return;
      if (rows.length && !categories.value.some((c) => c.id === "featured")) {
        const at = categories.value.findIndex((c) => c.id === "seckill");
        categories.value.splice(at >= 0 ? at + 1 : 0, 0, {
          id: "featured",
          name: featuredName.value,
        });
      }
    });
  }
  await load({ silent: canKeep });
  await cartP;
  if (generation !== contextGeneration) return;
  // IKH0H9：深链在 load 后校验（侧栏秒杀项此时才随秒杀段注入，'seckill' 深链同款生效）；
  // 静默刷新且原高亮分类仍在时保留原高亮；否则高亮首段（秒杀段或首个分类）
  if (pickCat && categories.value.some((c) => c.id === pickCat)) {
    active.value = pickCat;
  } else if (
    canKeep &&
    active.value !== "all" &&
    sections.value.some((s) => s.catId === active.value)
  ) {
    // keep current active category on silent tab return
  } else if (
    sections.value.length &&
    sections.value[0].catId !== "search"
  ) {
    active.value = sections.value[0].catId;
  }
}

/** 侧栏点击：直达分类段头（秒杀=流内首段，同款直达/扩配额；「all」哨兵仅兜底回顶） */
async function pick(id: string) {
  // 主动点真实分类才算分类意图（秒杀/推荐为伪分类，无搜索范围语义）
  if (!["seckill", "featured"].includes(id)) userPickedCat = true;
  // IKR861（道哥定稿）：搜索态点分类=**把搜索切到该分类继续搜**——搜索词
  // 保留生效，以新分类为上下文重搜（load 搜索分支按 userPickedCat+active
  // 取 categoryId），不清词不退出搜索
  if (keyword.value) {
    active.value = id;
    scrollTopTo(0);
    await load();
    return;
  }
  active.value = id;
  if (id === "all") {
    scrollTopTo(0);
    return;
  }
  // 空分类：viewSecs 已切空态视图，无需滚动
  if (sections.value.some((s) => s.catId === id)) {
    // 段制渐进：目标段可能未渲染——先扩渲染覆盖到该段再定位
    const idx = sections.value.findIndex((s) => s.catId === id);
    renderSegs.value = Math.max(renderSegs.value, idx + 1);
    await nextTick();
    await scrollToCat(id);
  }
}

/** 滚到目标位置（H5 滚动层实测会漂移：documentElement 或 body——写双兼容；MP 页面滚动） */
function scrollTopTo(target: number) {
  // #ifdef H5
  document.documentElement.scrollTop = target;
  if (Math.abs(h5ScrollTop() - target) > 2) document.body.scrollTop = target;
  // #endif
  // #ifndef H5
  uni.pageScrollTo({ scrollTop: Math.max(0, target), duration: 200 });
  // #endif
}

/** 联动锚线：吸顶标题高(42px)＋8px 呼吸；点击直达落点即停在此线 */
const ANCHOR = 50;

/** 点击直达锁：直达期间挂锁禁联动（滚动途中位置不代表意图），到位后按终点校准 */
let clickLock = false;
let clickLockTimer: ReturnType<typeof setTimeout> | null = null;

/** 平滑滚到分类段头：落点=段头顶停在锚线处。
 *  H5 直用原生 DOM 量取——uni SelectorQuery 的 boundingClientRect 在
 *  H5 页面滚动非 0 时返回值失真（实测混入滚动量，越滚越偏）。 */
async function scrollToCat(id: string) {
  await nextTick();
  clickLock = true;
  // #ifdef H5
  const el = document.querySelector(`#cat-${id}`);
  if (el) scrollTopTo(h5ScrollTop() + el.getBoundingClientRect().top - ANCHOR);
  // #endif
  // #ifndef H5
  const rect = await new Promise<UniApp.NodeInfo | null>((resolve) => {
    uni
      .createSelectorQuery()
      .select(`#cat-${id}`)
      .boundingClientRect((r) => resolve(r as UniApp.NodeInfo | null))
      .exec();
  });
  if (rect?.top != null)
    uni.pageScrollTo({
      scrollTop: Math.max(0, lastScrollTop + rect.top - ANCHOR),
      duration: 200,
    });
  // #endif
  // MP 滚动动画 200ms，动画结束再按终点位置校准高亮并解锁
  if (clickLockTimer) clearTimeout(clickLockTimer);
  clickLockTimer = setTimeout(() => {
    clickLockTimer = null;
    measureAndApply();
    clickLock = false;
  }, 260);
}

/** 滚动联动高亮（IKG8PC 终版）：段头越过锚线即切换；
 *  顶部区域（第一段头尚未越过）=首段（IKH0H9）。搜索态/空分类空态/骨架态停用。
 *  点击直达期间挂锁。合并 #render-tail 与各段头为单次 SelectorQuery。 */
let segSyncAt = 0;
let lastScrollTop = 0;
function canMeasureCats(): boolean {
  if (loading.value || keyword.value || !sections.value.length) return false;
  if (
    active.value !== "all" &&
    !sections.value.some((s) => s.catId === active.value)
  )
    return false;
  return true;
}
function onFlowScroll(scrollTop: number) {
  if (nightMode.value) return;
  lastScrollTop = scrollTop;
  const now = Date.now();
  if (now - segSyncAt < 150) return;
  segSyncAt = now;
  const needTail = !allRendered.value;
  const needCats = !clickLock && canMeasureCats();
  if (!needTail && !needCats) return;
  const viewport = getWindowHeight();
  // #ifdef H5
  if (needTail) {
    const tail = document.querySelector("#render-tail");
    if (tail && tail.getBoundingClientRect().top < viewport) extendRender();
  }
  if (needCats) {
    let cur = -1;
    viewSecs.value.forEach((s, i) => {
      const el = document.querySelector(`#cat-${s.catId}`);
      if (el && el.getBoundingClientRect().top <= ANCHOR + 24) cur = i;
    });
    applyActive(cur);
  }
  // #endif
  // #ifndef H5
  const q = uni.createSelectorQuery();
  if (needTail) q.select("#render-tail").boundingClientRect();
  const rendered = needCats ? viewSecs.value : [];
  rendered.forEach((s) => q.select(`#cat-${s.catId}`).boundingClientRect());
  q.exec((rects: Array<{ top?: number } | null>) => {
    if (!Array.isArray(rects)) return;
    let offset = 0;
    if (needTail) {
      const tailRect = rects[0];
      offset = 1;
      if (tailRect && tailRect.top != null && tailRect.top < viewport) {
        extendRender();
      }
    }
    if (needCats) {
      let cur = -1;
      for (let i = 0; i < rendered.length; i++) {
        const r = rects[offset + i];
        if (r && (r.top ?? 9e9) <= ANCHOR + 24) cur = i;
      }
      applyActive(cur);
    }
  });
  // #endif
}
/** 按当前各段头位置设定高亮（点击直达终点校准使用） */
function measureAndApply() {
  if (!canMeasureCats()) return;
  const rendered = viewSecs.value;
  // #ifdef H5
  let cur = -1;
  rendered.forEach((s, i) => {
    const el = document.querySelector(`#cat-${s.catId}`);
    if (el && el.getBoundingClientRect().top <= ANCHOR + 24) cur = i;
  });
  applyActive(cur);
  // #endif
  // #ifndef H5
  const q = uni.createSelectorQuery();
  rendered.forEach((s) =>
    q.select(`#cat-${s.catId}`).boundingClientRect(),
  );
  q.exec((rects: Array<{ top?: number } | null>) => {
    if (!Array.isArray(rects)) return;
    let cur = -1;
    rects.forEach((r, i) => {
      if (r && (r.top ?? 9e9) <= ANCHOR + 24) cur = i;
    });
    applyActive(cur);
  });
  // #endif
}
function applyActive(cur: number) {
  // IKH0H9：顶部回落（首段头尚未越过锚线）=首段——秒杀在时即秒杀，无「全部」
  const hit =
    cur >= 0 ? sections.value[cur].catId : (sections.value[0]?.catId ?? "all");
  if (hit !== active.value) active.value = hit;
}
onPageScroll((e) => onFlowScroll(e.scrollTop));
// #ifdef H5
// H5 滚动层随渲染状态漂移（documentElement 或 body），读侧双兼容
const h5ScrollTop = () =>
  document.documentElement.scrollTop || document.body.scrollTop || 0;
const onH5Scroll = () => onFlowScroll(h5ScrollTop());
document.addEventListener("scroll", onH5Scroll, { passive: true });
document.body.addEventListener("scroll", onH5Scroll, { passive: true });
// uni-h5 页面结构下 scroll 事件传递不可靠——短轮询兜底驱动（卸载时清理）
const h5ScrollTimer = setInterval(onH5Scroll, 300);
// #endif
onUnmounted(() => {
  if (searchDebounce) clearTimeout(searchDebounce);
  if (clickLockTimer) clearTimeout(clickLockTimer);
  // #ifdef H5
  document.removeEventListener("scroll", onH5Scroll);
  document.body.removeEventListener("scroll", onH5Scroll);
  clearInterval(h5ScrollTimer);
  // #endif
});

/** 商品详情跳转 */
const open = (id: string) => {
  // IKQX2A：跳详情前打返回标记（onShow 消费，跳过分类重置）
  backFromDetail = true;
  uni.navigateTo({ url: `/pages/product/detail?id=${id}` });
};
</script>
<template>
  <view v-if="contextError" class="page"><view class="cat-retry card" @tap="enterPage"><text class="cat-retry__title">店铺信息加载失败</text><text class="muted">点击重试</text></view><TabBar :current="1" /></view>
  <view v-else-if="contextPending" class="page"><view class="card cat-skeleton" style="padding: 20rpx"><view class="cat-skeleton__bar" /><view v-for="n in 4" :key="n" class="cat-skeleton__block" /></view><TabBar :current="1" /></view>
  <view v-else class="page"
    :class="{ 'page--night': nightMode, 'page--night-cart': nightMode && nightCartCount > 0 }"
    ><!-- 道哥 2026-11-09：夜场店头身份卡删除，与首页同口径 -->
    <template v-if="nightMode"><view v-if="nightNoAddress" class="cat-retry card" role="button" @tap="goNightAddress"><text class="cat-retry__title">先完善收货地址</text><text class="muted">添加本楼寝室地址后，自动进入本楼夜宵店</text></view><view v-else-if="!nightNoAddress && nightMissing" class="cat-retry card" role="button" @tap="goRecruitNight"><text class="cat-retry__title">{{ nightBuildingName }}·夜宵店筹备中</text><text class="muted">本楼夜宵店正在招募楼长，点击了解报名</text></view><view v-else-if="error" class="cat-retry card" role="button" @tap="loadNight"><text class="cat-retry__title">夜宵商品加载失败</text><text class="muted">点击重试，已保留购物车</text></view><view v-else-if="loading" class="cat-skeleton"><view v-for="n in 4" :key="n" class="cat-skeleton__block" /></view><NightProductShelf v-else-if="nightStoreId" :products="nightProducts" :store-id="nightStoreId" :building-id="nightBuildingId" :building-name="nightBuildingName" :open="nightOpen" :delivery-threshold="nightThreshold" /></template><template v-else><view class="search card"
      ><view class="search__field"
        ><input
          v-model="draft"
          placeholder="今天想吃什么？"
          confirm-type="search"
          @confirm="search"
          @input="onDraftInput"
        /><view
          v-if="draft"
          class="search__clear"
          role="button"
          aria-label="清空搜索"
          @tap.stop="clearSearch"
          ><text>✕</text></view
        ></view
      ><button @tap="search">搜索</button></view
    ><view class="body"
      ><view scroll-y class="side"
        ><view
          v-for="c in categories"
          :key="c.id"
          class="side__item"
          :class="{ 'side__item--active': active === c.id }"
          @tap="pick(c.id)"
          ><!-- 纯文字侧栏（2026-08-22）：图标挤压文字导致 5 字分类换行、行高不齐；
          图标识别职责交给首页横滑条，侧栏回归单行导航（美团式分类页形态） -->
          <text class="side__name">{{ c.name }}</text></view
        ></view
      ><view
        class="main"
        ><!-- 2026-09-19 道哥验收：吸顶标题移除——当前分类指示只留左侧高亮 -->
        <view v-if="error" class="cat-retry card" @tap="load"
          ><text class="cat-retry__title">商品加载失败</text
          ><text class="muted">网络异常，点击重试</text></view
        ><view v-else-if="loading" class="cat-skeleton"
          ><view v-for="n in 4" :key="n" class="cat-skeleton__block" /></view
        ><template v-else
          ><!-- 空态兜底：全校无货（viewSecs 恒至少一段，走不到这里属极端态）；
              单分类/搜索的空态由段内统一渲染，避免双重提示（2026-09-19 验收修复） --><view
            v-if="!viewSecs.length"
            class="main__empty muted"
            >这个分类暂时没货，去看看别的吧</view
          ><view
            v-for="seg in viewSecs"
            :key="seg.catId"
            :id="'cat-' + seg.catId"
            class="flow-seg"
            ><!-- 2026-09-19 道哥验收：去掉段间分类标签（当前区域由吸顶标题+左侧高亮指示） --><view
              v-if="!seg.items.length"
              class="main__empty muted"
              >{{
                keyword
                  ? "没有找到相关商品，换个词试试吧"
                  : "这个分类暂时没货，去看看别的吧"
              }}</view
            ><view
              v-for="p in seg.items"
              :key="p.id"
              class="item card"
              @tap="openCard(p)"
              ><image
                class="item__image"
                :src="p.image"
                mode="aspectFit"
                lazy-load
                :alt="p.name"
              /><view class="item__main"
                ><text class="item__name">{{ p.name }}</text
                ><text class="item__sub">{{ p.subtitle }}</text
                ><view class="item__bottom"
                  ><view class="item__pricegrp"
                    ><text class="price"
                      ><text class="price__symbol">¥</text
                      >{{ fenToYuan(p.price) }}</text
                    ><!-- IKBW0K：秒杀商品带划线原价（活动期 originalPrice=原价） -->
                    <text v-if="p.originalPrice" class="item__strike"
                      >¥{{ fenToYuan(p.originalPrice) }}</text
                    ></view
                  ><!-- 计数器（IK9AWL）：数量>0 时展开 − n ＋，数字不再是隐形加号；
                       IKG8FF 秒杀限购：达到 limit 上限后 ＋ 禁用 -->
                  <view v-if="qtyOf(p)" class="counter" @tap.stop
                    ><button
                      class="counter__btn counter__btn--minus"
                      aria-label="减少一件"
                      @tap.stop="setQty(p, qtyOf(p) - 1, seg.catId === 'seckill')"
                    >
                      −
                    </button
                    ><text class="counter__num">{{ qtyOf(p) }}</text
                    ><button
                      class="counter__btn"
                      :class="{
                        'counter__btn--cap':
                          p.seckillLimit &&
                          qtyOf(p) >= p.seckillLimit.limit,
                        'add--closed': addDisabled,
                      }"
                      :disabled="
                        addDisabled ||
                        (!!p.seckillLimit &&
                          qtyOf(p) >= p.seckillLimit.limit)
                      "
                      aria-label="增加一件"
                      @tap.stop="setQty(p, qtyOf(p) + 1, seg.catId === 'seckill')"
                    >
                      ＋
                    </button></view
                  ><!-- IKG1C：闭店时 ＋ 置灰禁买（夜宵模式=店未开业），优先于已抢购 -->
                  <button
                    v-else-if="addDisabled"
                    class="add add--closed"
                    disabled
                    :aria-label="nightMode ? '未营业' : '已打烊'"
                  >
                    ＋
                  </button
                  ><!-- IKG8FF：已抢购的秒杀商品置灰文案，不再给加购热区 -->
                  <button
                    v-else-if="p.seckillLimit?.purchased"
                    class="add add--bought"
                    disabled
                    aria-label="已抢购"
                  >
                    已抢
                  </button
                  ><!-- IKGNMV：一单一秒杀——置灰改为可点 toast（2026-09-19 道哥） -->
                  <button
                    v-else-if="seckillLocked(p)"
                    class="add add--bought"
                    aria-label="一单限一个"
                    @tap.stop="toastSeckillOnly"
                  >
                    限一
                  </button><button
                    v-else
                    class="add"
                    aria-label="加入购物车"
                    @tap.stop="setQty(p, qtyOf(p) + 1, seg.catId === 'seckill')"
                  >
                    ＋
                  </button></view
                ></view
              ></view
            ></view
          ><!-- IKG8PC 终版：完整流滚到底是真到底；#render-tail 是渐进渲染扩批锚点
              （距视口 2 屏即本地扩批，用户无感；全渲染完才显示「没有更多了」） -->
          <view v-if="products.length" id="render-tail" class="next-hint"
            ><text v-if="allRendered">没有更多了</text></view
          ></template
        ></view
      ></view
    ></template><TabBar :current="1" />
    <CartOverlay v-if="!nightMode" />
    <!-- IKSW1F 夜宵模式购物车条：夜场中替换白天悬浮窗，直达夜宵结算 -->
    <view
      v-else-if="nightCartCount"
      class="night-cartbar"
      role="button"
      @tap="goNightCheckout"
      ><text class="night-cartbar__badge">{{ nightCartCount }}</text
      ><text class="night-cartbar__amount"
        >¥{{ fenToYuan(nightCartAmount) }}</text
      ><text class="night-cartbar__go">{{ deliveryHint || "去结算" }}</text></view
    ></view
  >
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
$tabbar-offset: 120rpx;
$night-cartbar-height: 96rpx;
$shelf-bottom-gap: 20rpx;

.page {
  display: flex;
  flex-direction: column;
  /* IKG8PC 终版：页面级滚动——min-height 让内容撑开页面，滚动归页面 */
  min-height: 100vh;
  padding-bottom: 0;
}
.page--night {
  padding-bottom: calc(#{$tabbar-offset + $shelf-bottom-gap} + env(safe-area-inset-bottom));
}
.page--night-cart {
  padding-bottom: calc(#{$tabbar-offset + $night-cartbar-height + $shelf-bottom-gap} + env(safe-area-inset-bottom));
}
.search {
  height: 88rpx;
  display: flex;
  align-items: center;
  padding: 0 8rpx 0 26rpx;
  border: 3rpx solid $primary;
  flex-shrink: 0;
}
.search input {
  flex: 1;
  font-size: 28rpx;
}
/* IKR861：框内 ✕ 一键清空（淘宝式）——有字才显示；触达区撑满框高 64rpx */
.search__field {
  flex: 1;
  display: flex;
  align-items: center;
  min-width: 0;
}
.search__field input {
  flex: 1;
  min-width: 0;
}
.search__clear {
  width: 64rpx;
  height: 64rpx;
  margin-right: 8rpx;
  display: flex;
  align-items: center;
  justify-content: center;
}
.search__clear text {
  font-size: 26rpx;
  color: #b8c0ba;
  font-weight: 700;
}
.search__clear:active text {
  color: #667069;
}
.search button {
  min-height: 68rpx;
  margin: 0;
  background: $primary;
  color: #fff;
  border-radius: 34rpx;
  font-size: 24rpx;
  padding: 0 30rpx;
}
/* IKDBFT：快捷分类横滑条（首页同款视觉：圆图+名称，偶数项奶油底） */
.quick {
  margin-top: 16rpx;
  padding: 24rpx 0;
  flex-shrink: 0;
  overflow: hidden;
}
.quick__row {
  display: inline-flex;
  white-space: nowrap;
}
.quick__item {
  flex-shrink: 0;
  width: 136rpx;
  text-align: center;
  font-size: 24rpx;
  color: $ink;
  font-weight: 700;
}
.quick__icon {
  width: 112rpx;
  height: 112rpx;
  margin: 0 auto 12rpx;
  border-radius: 50%;
  background: $primary-soft;
  border: 4rpx solid transparent;
  overflow: hidden;
  transition: transform 0.12s ease;
  box-sizing: border-box;
}
.quick__item:nth-child(2n) .quick__icon {
  background: $cream;
}
.quick__item:active .quick__icon {
  transform: scale(0.92);
}
/* 选中态：描边圈住当前分类（与左栏高亮同步） */
.quick__item--active .quick__icon {
  border-color: $primary;
  background: #fff;
}
.quick__icon image {
  width: 100%;
  height: 100%;
}
.quick__name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.quick__item--active .quick__name {
  color: $primary-dark;
}
.body {
  flex: 1;
  display: flex;
  gap: 20rpx;
  margin-top: 24rpx;
  min-height: 0;
  /* 底部补偿（2026-08-23）：自绘 TabBar 高约 118rpx+安全区，滚动区不留
   * 余量时最后一张商品卡被条压住只露半截；140rpx 含 22rpx 呼吸 */
  padding-bottom: calc(140rpx + env(safe-area-inset-bottom));
}
.side {
  position: sticky;
  top: 20rpx;
  max-height: calc(100vh - 240rpx);
  overflow-y: auto;
  width: 196rpx;
  flex-shrink: 0;
  background: $surface;
  border-radius: 28rpx;
  border: 2rpx solid rgba(32, 74, 45, 0.07);
}
.side__item {
  /* 触控目标 88rpx=44px 达标；纯文字单行（2026-08-22） */
  min-height: 88rpx;
  display: flex;
  align-items: center;
  padding: 12rpx 16rpx;
  font-size: 26rpx;
  font-weight: 700;
  color: $ink;
  border-left: 8rpx solid transparent;
}
.side__name {
  /* 单行省略：根治 5 字以上分类换行导致的行高不齐 */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.side__item--active {
  background: $primary-soft;
  color: $primary-dark;
  border-left-color: $primary;
}
.main {
  flex: 1;
  min-width: 0;
  /* IKG8PC 终版：页面级滚动——内容随页面自然撑开 */
  height: auto;
}
.main__empty {
  text-align: center;
  padding: 80rpx 0;
  font-size: 26rpx;
}
/* IKG8PC 终版：流尾提示（真到底） */
.next-hint {
  text-align: center;
  padding: 26rpx 0 34rpx;
  font-size: 22rpx;
  color: $muted;
}
.item {
  display: flex;
  padding: 18rpx;
  margin-bottom: 18rpx;
  border-radius: 24rpx;
}
.item__image {
  width: 150rpx;
  height: 150rpx;
  border-radius: 20rpx;
  background: $primary-soft;
  flex-shrink: 0;
}
.item__main {
  flex: 1;
  margin-left: 18rpx;
  min-width: 0;
}
.item__name {
  display: block;
  font-size: 26rpx;
  font-weight: 800;
  line-height: 1.4;
}
.item__sub {
  display: block;
  color: $muted;
  font-size: 22rpx;
  margin-top: 4rpx;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.item__bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16rpx;
}
/* IKBW0K：促销价 + 划线原价左组（原价来自活动期 originalPrice） */
.item__pricegrp {
  display: flex;
  align-items: baseline;
  min-width: 0;
}
.item__strike {
  margin-left: 10rpx;
  font-size: 20rpx;
  color: $muted;
  text-decoration: line-through;
}
/* 触控热区（IK9AWL）：64rpx 视觉 + 透明外圈 ::after ≈ 88rpx 命中 */
.add,
.counter__btn {
  margin: 0;
  width: 64rpx;
  height: 64rpx;
  line-height: 60rpx;
  padding: 0;
  border-radius: 50%;
  background: $primary;
  color: #fff;
  font-weight: 900;
  font-size: 34rpx;
  box-shadow: none;
  position: relative;
}
.add::after,
.counter__btn::after {
  content: "";
  position: absolute;
  left: -12rpx;
  top: -12rpx;
  right: -12rpx;
  bottom: -12rpx;
}
.counter {
  display: flex;
  align-items: center;
  gap: 6rpx;
}
.counter__btn--minus {
  background: $primary-soft;
  color: $primary-dark;
}
/* IKG8FF：秒杀限购达到上限的 ＋ 与已抢购按钮——灰化禁用态；
   IKG1C：闭店态加购按钮同款灰化（.add--closed） */
.counter__btn--cap,
.add--bought,
.add--closed {
  background: #e5e7e5;
  color: $muted;
}
.add--bought {
  font-size: 20rpx;
  font-weight: 700;
}
.counter__num {
  min-width: 40rpx;
  text-align: center;
  font-size: 28rpx;
  font-weight: 900;
}
.cat-retry {
  padding: 110rpx 30rpx;
  text-align: center;
}
.cat-retry__title {
  display: block;
  font-weight: 900;
  color: $primary-dark;
  margin-bottom: 8rpx;
}
.cat-skeleton__bar {
  height: 48px;
  border-radius: 24rpx;
  margin-bottom: 18rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: cat-pulse 1.2s infinite;
}
.cat-skeleton__block {
  height: 190rpx;
  border-radius: 24rpx;
  margin-bottom: 18rpx;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: cat-pulse 1.2s infinite;
}
@keyframes cat-pulse {
  50% {
    opacity: 0.55;
  }
}
/* ==================== IKTZ7J 夜宵模式：货架 + 购物车条（店头卡已删） ==================== */
.night-cartbar {
  position: fixed;
  left: 24rpx;
  right: 24rpx;
  bottom: calc(#{$tabbar-offset} + env(safe-area-inset-bottom));
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 20rpx;
  height: $night-cartbar-height;
  box-sizing: border-box;
  padding: 0 36rpx;
  border-radius: 999rpx;
  background: #10381f;
  color: #fff;
  box-shadow: 0 10rpx 24rpx rgba(7, 60, 30, 0.35);
}
.night-cartbar__badge {
  min-width: 40rpx;
  height: 40rpx;
  border-radius: 50%;
  background: #ffd75e;
  color: #7a4d00;
  font-size: 24rpx;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
}
.night-cartbar__amount {
  flex: 1;
  font-size: 32rpx;
  font-weight: 800;
}
.night-cartbar__go {
  font-size: 28rpx;
  font-weight: 800;
  color: #ffd75e;
}
</style>
