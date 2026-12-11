<script setup lang="ts">
import { resolveNightBuildingId, resolveBusinessType, createBusinessRequestScope } from "../../utils/businessContext";
import { useVisibleNow } from "../../utils/visibleNow";
import { nightCartIssue, nightDeliveryHint } from "../../utils/nightCartValidation";
import type { NightCartLine } from "../../stores/nightCart";
import { computed, onUnmounted, ref } from "vue";
import { onShow } from "@dcloudio/uni-app";
import { useSessionStore } from "../../stores/session";
import { useCartStore } from "../../stores/cart";
import { fenToYuan } from "../../utils/money";
import type { CartLine } from "../../types";
import { nightApi } from "../../api/night";
import { useNightCartStore } from "../../stores/nightCart";
import type { NightProduct } from "../../types/night";
import { setupDefaultShare } from "../../utils/share";
setupDefaultShare();
/**
 * 购物车 Tab 页（IKAHBQ）：订单让位降级普通页，购物车回归 Tab 形态。
 * 行编辑/库存标注/起送拦截与悬浮窗 CartOverlay 同口径（IK97FD 保留并存，
 * 悬浮球由 IKAHBR 下线）。
 */
const cart = useCartStore();
/** 首次加载标记（骨架屏）：store.loading 在 ensureLogin 之后才置真，
 *  首帧会闪空态——用本地 booted 盖住首帧，拉完才允许展示空车引导 */
const booted = ref(false);
/* ==================== IKSW1F 夜宵模式（道哥 2026-11-06）：场次中本页换
   夜宵购物车——当前楼栋店行编辑/合计/去结算，白天购物车 v-show 隐藏零改动。
   夜宵车为客户端本地暂存（store 初始化即读 storage），无骨架诉求 ==================== */
const nightCart = useNightCartStore();
const nightMode = ref(false);
const contextError = ref(false), contextPending = ref(true);
let pageGeneration = 0;
const nightLoadScope = createBusinessRequestScope();
const nightStoreId = ref("");
const nightBuildingId = ref("");
const nightBuildingName = ref("");
const nightOpen = ref(false);
const nightThreshold = ref(0);
/** 本店商品实时列表：行步进的库存上限依据（服务端下单仍全量重验兜底） */
const nightProducts = ref<NightProduct[]>([]);
const nightLines = computed(() => nightCart.linesOf(nightStoreId.value));
const nightCount = computed(() => nightCart.countOf(nightStoreId.value));
const nightAmount = computed(() => nightCart.amountOf(nightStoreId.value));
const deliveryHint = computed(() => nightDeliveryHint(nightAmount.value, nightThreshold.value));
const expiryNow = useVisibleNow();
const nightIssue = (line: NightCartLine) => nightCartIssue(line, nightProducts.value.find(p => p.id === line.productId), expiryNow.value);
const removeNightLine = (id: string) => nightCart.removeLines(nightStoreId.value, [id]);
const nightQty = (productId: string) =>
  nightCart.quantityOf(nightStoreId.value, productId);
const nightStockOf = (productId: string) => {
  const product = nightProducts.value.find(product => product.id === productId);
  const line = nightLines.value.find(line => line.productId === productId);
  return line?.asSeckill ? Math.min(product?.stock || 0, product?.seckill ? 1 : 0) : product?.stock || 0;
};
/** 步进写入：需 NightProduct 全量（setQuantity 以最新 stock/price 快照为准） */
function nightSet(productId: string, qty: number) {
  if (qty <= 0) { removeNightLine(productId); return; }
  if (!nightOpen.value) return;
  const product = nightProducts.value.find((p) => p.id === productId);
  if (!product) return; // 已下架/列表未就绪：不动行，结算页服务端重验兜底
  nightCart.setQuantity(
    {
      id: nightStoreId.value,
      buildingId: nightBuildingId.value,
      buildingName: nightBuildingName.value,
    },
    product,
    qty,
  );
}
function goNightCheckout() {
  if (!nightCount.value || deliveryHint.value) return;
  expiryNow.value = Date.now();
  if (nightLines.value.some(line => nightIssue(line))) { uni.showToast({ title: "请先处理失效或缺货商品", icon: "none" }); return; }
  uni.navigateTo({
    url: `/pages/night/checkout?storeId=${nightStoreId.value}&buildingId=${nightBuildingId.value}`,
  });
}
function goNightStore() {
  // IKTZ7J：无店可逛时回首页（地址定楼自动进店/引导），不再有选楼页
  if (!nightStoreId.value) { uni.switchTab({ url: "/pages/index/index" }); return; }
  uni.navigateTo({
    url: `/pages/night/store?storeId=${nightStoreId.value}&buildingId=${nightBuildingId.value}`,
  });
}
/** 夜宵分支装载：地址定楼 → 店态 + 本店商品（库存上限用）；
 *  失败容忍本地快照行继续展示（结算页服务端全量重验兜底） */
async function loadNight() {
  const current = nightLoadScope.begin();
  booted.value = true;
  const memo = await resolveNightBuildingId();
  try {
    if (!memo) {
      // IKTZ7J：无地址——引导回首页添加地址，无店无货架
      nightStoreId.value = "";
      nightBuildingName.value = "";
      nightProducts.value = [];
      nightOpen.value = false;
      return;
    }
    const bundle = await nightApi.stores(memo);
    if (!current()) { if (current.isLatest()) throw new Error("身份或校区已变化，请重试"); return; }
    const row = bundle.stores.find((r) => r.buildingId === memo);
    if (!row || !row.storeId) {
      // 该楼无店（招募中）：筹备态，不再有选楼页
      nightStoreId.value = "";
      nightBuildingName.value = row?.buildingName || "";
      nightProducts.value = [];
      nightOpen.value = false;
      return;
    }
    nightStoreId.value = row.storeId;
    nightBuildingId.value = row.buildingId;
    nightBuildingName.value = row.buildingName;
    const [detail, goods] = await Promise.all([
      nightApi.storeDetail(row.storeId),
      nightApi.storeProducts(row.storeId),
    ]);
    if (!current()) { if (current.isLatest()) throw new Error("身份或校区已变化，请重试"); return; }
    nightOpen.value = detail.state === "open";
    nightThreshold.value = detail.nightDeliveryThreshold ?? 0;
    nightProducts.value = goods;
    nightCart.refreshProducts(row.storeId, goods);
  } catch {
    if (current.isLatest()) throw new Error("夜宵商品加载失败，请重试");
  }
}
onShow(loadPage);
async function loadPage() {
  const generation = ++pageGeneration;
  contextPending.value = true;
  nightLoadScope.invalidate();
  contextError.value = false;
  try {
    await useSessionStore().ensureLogin();
    const type = await resolveBusinessType();
    if (generation !== pageGeneration) return;
    nightMode.value = type === 'night';
    if (nightMode.value) await loadNight();
    else { await cart.load(); booted.value = true; }
  } catch { if (generation === pageGeneration) contextError.value = true; }
  finally { if (generation === pageGeneration) contextPending.value = false; }
}
/** 库存行内标注（ADR-0005/IKA00Q）：与悬浮窗同口径，就地提示不等结算报错 */
function stockTag(line: CartLine): string {
  const { stock } = line.product;
  if (stock <= 0) return "已抢完";
  if (line.quantity > stock) return `库存不足，仅剩 ${stock} 件`;
  return "";
}
/**
 * 起送门槛判断（IKDEUK）：与结算页 belowThreshold 同源同口径——
 * GET /cart 返回 deliveryThreshold（分），金额 > 0 且 < 门槛才算未达标；
 * 门槛为 0（无门槛）或已达标均为 false，提醒条与置灰都不渲染。
 */
const belowThreshold = computed(
  () =>
    cart.cart.productAmount > 0 &&
    cart.cart.productAmount < (cart.cart.deliveryThreshold ?? 1000),
);
/** 差额展示（IKDEUK）：分转元固定两位小数，对齐结算页 thresholdGap 写法 */
const thresholdGap = computed(() =>
  fenToYuan((cart.cart.deliveryThreshold ?? 1000) - cart.cart.productAmount),
);
/** 凑单进度（IKDEUK 二轮视觉升级）：已购/门槛比例驱动进度条，封顶 100 */
const thresholdProgress = computed(() =>
  Math.min(
    100,
    (cart.cart.productAmount / (cart.cart.deliveryThreshold ?? 1000)) * 100,
  ),
);
/** 售罄/超量拦截（2026-09-05 道哥）：完全售罄(stock<=0)或数量超库存
 *  (quantity>stock)任一存在即不可结算——按钮置灰 + 就地提示不跳结算页
 *  （与行内 stockTag 标注、ADR-0005 库存口径同源） */
const hasSoldOut = computed(() =>
  cart.cart.items.some(
    (line) => line.product.stock <= 0 || line.quantity > line.product.stock,
  ),
);
/** IKDFZK 二轮（道哥）：库存实时性——页面停留期间库存可能被他人下单
 *  或后台调整压低（加到 5 份时库存充足 → 别人买走 4 份），手里的旧
 *  stock 会放行跳转（到结算页才报错）；点击时静默重拉一次购物车再判，
 *  起送门槛同享最新口径。连点防抖：inFlight 期间忽略。 */
let checkoutInFlight = false;
async function checkout() {
  if (!cart.cart.items.length || checkoutInFlight) return;
  checkoutInFlight = true;
  try {
    await cart.load();
    if (hasSoldOut.value) {
      uni.showToast({
        title: "有商品库存不足，请先调整后再结算",
        icon: "none",
      });
      return;
    }
    // 低于起送门槛就地拦截（IK9YPJ）：与悬浮窗/结算页 belowThreshold 同口径
    if (belowThreshold.value) {
      uni.showToast({ title: `还差 ¥${thresholdGap.value} 起送`, icon: "none" });
      return;
    }
    uni.navigateTo({ url: "/pages/checkout/index" });
  } finally {
    checkoutInFlight = false;
  }
}
const goBrowse = () => uni.switchTab({ url: "/pages/category/index" });
/**
 * 清空购物车（IKDFZK，道哥拍板 A）：行内两击确认——首击变红「确认
 * 清空？」3 秒内再击执行、超时自动还原（轻量防误触，不弹窗）。
 */
const clearArmed = ref(false);
let clearTimer: ReturnType<typeof setTimeout> | undefined;
onUnmounted(() => clearTimeout(clearTimer));
function onClearCart() {
  if (!clearArmed.value) {
    clearArmed.value = true;
    clearTimeout(clearTimer);
    clearTimer = setTimeout(() => (clearArmed.value = false), 3000);
    return;
  }
  clearTimeout(clearTimer);
  clearArmed.value = false;
  void cart.clearAll();
}
</script>
<template>
  <view v-if="contextError" class="page"><view class="card" style="padding: 32px; text-align: center"><text>店铺信息加载失败，请重试</text><button @tap="loadPage">重新加载</button></view></view>
  <!-- IKU0KH 对齐配送端骨架屏标准：冷启动占位复用行卡骨架（同白天加载态） -->
  <view v-else-if="contextPending" class="page"
    ><view class="cart-list card"
      ><view v-for="n in 3" :key="n" class="cart-skeleton__line" /></view
  ></view>
  <view v-else class="page cart-page"
    ><!-- IKSW1F 夜宵模式：夜场整页换夜宵购物车（本地暂存车行编辑+去结算），
         白天购物车 v-show 隐藏零改动 -->
    <view v-if="nightMode" class="night-cart"
      ><view class="cart-head"
        ><text class="cart-head__title"
          >🌙 {{ nightBuildingName }}·夜宵店</text
        ><text class="muted">{{ nightCount }} 件</text></view
      ><view v-if="!nightLines.length" class="cart-empty"
        ><text class="cart-empty__mark">空</text
        ><text class="cart-empty__title">夜宵购物车还空着</text
        ><text class="muted">去夜宵店挑点今晚想吃的吧</text
        ><button class="cart-empty__go" @tap="goNightStore">回夜宵店加购</button
      ></view
      ><template v-else
        ><view class="cart-list card"
          ><view
            v-for="line in nightLines"
            :key="line.productId"
            class="line"
            ><image
              class="line__image"
              :src="line.image"
              mode="aspectFit"
              :alt="line.name"
            /><view class="line__main"
              ><text class="line__name">{{ line.name }}</text
              ><text v-if="nightIssue(line)" class="stock-tag stock-tag--soldout">{{ nightIssue(line) }}</text
              ><button v-if="nightIssue(line)" class="night-remove" @tap="removeNightLine(line.productId)">移除失效商品</button
              ><view class="line__bottom"
                ><text class="price"
                  ><text class="price__symbol">¥</text
                  >{{ fenToYuan(line.price) }}</text
                ><view class="counter"
                  ><button
                    aria-label="减少一件"
                    @tap="nightSet(line.productId, nightQty(line.productId) - 1)"
                  >
                    −</button
                  ><text>{{ nightQty(line.productId) }}</text
                  ><button
                    aria-label="增加一件"
                    :disabled="nightQty(line.productId) >= nightStockOf(line.productId)"
                    @tap="nightSet(line.productId, nightQty(line.productId) + 1)"
                  >
                    ＋</button
                  ></view
                ></view
              ></view
            ></view
          ></view
        ><view class="cart-foot safe-bottom"
          ><view class="cart-foot__row"
            ><view
              ><text class="muted">合计</text
              ><text class="cart-foot__total"
                >¥{{ fenToYuan(nightAmount) }}</text
              ></view
            ><button
              class="primary-btn cart-foot__checkout"
              :disabled="!!deliveryHint"
              @tap="goNightCheckout"
            >
              {{ deliveryHint || "去结算" }}
            </button></view
          ></view
        ></template
      ></view
    ><view v-show="!nightMode"
    ><view class="cart-head"
      ><text class="cart-head__title">购物车</text
      ><text class="muted">{{ cart.cart.totalQuantity }} 件</text
      ><!-- IKDFZK 清空按钮（道哥）：标题行右缘，行内两击确认，空车隐藏 --><view
        v-if="cart.cart.items.length"
        class="cart-head__clear"
        :class="{ 'cart-head__clear--armed': clearArmed }"
        @tap="onClearCart"
        >{{ clearArmed ? "确认清空？" : "清空" }}</view
      ></view
    ><!-- 加载骨架（2026-08-24）：行卡同构占位，空车引导不再抢跑闪断 --><view
      v-if="!booted && !cart.cart.items.length"
      class="cart-list card"
      ><view v-for="n in 3" :key="n" class="cart-skeleton__line" /></view
    ><view v-else-if="!cart.cart.items.length" class="cart-empty"
      ><text class="cart-empty__mark">空</text
      ><text class="cart-empty__title">购物车还空着</text
      ><text class="muted">去挑点今晚想吃的吧</text
      ><button class="cart-empty__go" @tap="goBrowse">去逛逛</button></view
    ><view v-else class="cart-list card"
      ><view
        v-for="line in cart.cart.items"
        :key="line.product.id"
        class="line"
        ><image
          class="line__image"
          :src="line.product.image"
          mode="aspectFit"
          :alt="line.product.name"
        /><view class="line__main"
          ><text class="line__name">{{ line.product.name }}</text
          ><text class="line__sub">{{ line.product.subtitle }}</text
          ><!-- 库存行内标注（ADR-0005/IKA00Q） --><text
            v-if="stockTag(line)"
            class="line__stock-flag"
            >{{ stockTag(line) }}</text
          ><view class="line__bottom"
            ><text class="price"
              ><text class="price__symbol">¥</text
              >{{ fenToYuan(line.product.price) }}</text
            ><!-- 数量读写走 cart.quantity()（IK9AWM）：连点时读到 pending 新值 --><view
              class="counter"
              ><button
                aria-label="减少一件"
                @tap="
                  cart.set(line.product, cart.quantity(line.product.id) - 1)
                "
              >
                −</button
              ><text>{{ cart.quantity(line.product.id) }}</text
              ><!-- 到量即禁加（ADR-0005/IKA00Q）：stock=0 也禁 --><button
                aria-label="增加一件"
                :disabled="
                  cart.quantity(line.product.id) >=
                  Math.max(line.product.stock, 0)
                "
                @tap="
                  cart.set(line.product, cart.quantity(line.product.id) + 1)
                "
              >
                ＋</button
              ></view
            ></view
          ></view
        ></view
      ></view
    ><view class="cart-foot safe-bottom"
      ><!-- 起送凑单条（IKDEUK 二轮）：未达标时悬于结算行上方——差额金额 +
           去凑单入口 + 进度条（已购/门槛），达标/无门槛不渲染 --><view
        v-if="belowThreshold"
        class="cart-foot__threshold"
        aria-role="alert"
        ><view class="threshold__info"
          ><text class="threshold__text">还差</text
          ><text class="threshold__amount">¥{{ thresholdGap }}</text
          ><text class="threshold__text">即可起送</text
          ><!-- 去凑单（次级转化入口）：复用 goBrowse 跳分类页 --><view
            class="threshold__go"
            @tap="goBrowse"
            >去凑单 ›</view
          ></view
        ><view class="threshold__bar"
          ><view
            class="threshold__fill"
            :style="{ width: thresholdProgress + '%' }"
          ></view></view></view
      ><view class="cart-foot__row"
        ><view
          ><text class="muted">合计</text
          ><text class="cart-foot__total"
            >¥{{ fenToYuan(cart.cart.productAmount) }}</text
          ></view
        ><!-- 未达标置灰（IKDEUK）：不落 native disabled——微信 disabled 按钮会吞
          tap 导致拦截 toast 出不来，改 class 置灰 + aria-disabled 语义，
          拦截与提示统一走 checkout()；售罄置灰同口径（2026-09-05 道哥） --><button
          class="primary-btn cart-foot__checkout"
          :class="{ 'cart-foot__checkout--locked': belowThreshold || hasSoldOut }"
          :aria-disabled="belowThreshold || hasSoldOut ? 'true' : 'false'"
          :disabled="!cart.cart.items.length"
          @tap="checkout"
        >
          去结算
        </button></view
      ></view
    >
    </view>
  </view>
  <TabBar :current="2" />
</template>
<style scoped lang="scss">
.night-remove { min-height: 44px; margin: 8px 0; padding: 8px 12px; font-size: 13px; color: #24573c; background: #edf3e8; border-radius: 12px; }
@import "../../styles/theme.scss";
.cart-page {
  /* 底部补偿（IKAHBQ）：让出固定结算条 + 自绘 TabBar(≈118rpx)；
   * IKDEUK 二轮凑单条（文案行+进度条 ≈110rpx）后结算区整体 ≈250rpx */
  padding-bottom: calc(380rpx + env(safe-area-inset-bottom));
}
.cart-head {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
  padding: 30rpx 28rpx 20rpx;
}
.cart-head__title {
  font-size: 38rpx;
  font-weight: 900;
}
/* IKDFZK 清空按钮：标题行右缘幽灵胶囊；armed 态红底白字（危险确认） */
.cart-head__clear {
  margin-left: auto;
  min-height: 56rpx;
  padding: 0 22rpx;
  display: flex;
  align-items: center;
  border-radius: 999rpx;
  border: 2rpx solid rgba(226, 92, 5, 0.3);
  color: #b96f33;
  font-size: 22rpx;
  font-weight: 700;
}
.cart-head__clear--armed {
  background: #e25c05;
  border-color: #e25c05;
  color: #fff;
}
.cart-head__clear:active {
  transform: scale(0.95);
  opacity: 0.9;
}
.cart-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12rpx;
  padding-top: 120rpx;
}
.cart-empty__mark {
  display: flex;
  width: 160rpx;
  height: 160rpx;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: $primary-soft;
  border: 5rpx solid $primary;
  color: $primary-dark;
  font-size: 52rpx;
  font-weight: 900;
}
.cart-empty__title {
  font-size: 34rpx;
  font-weight: 900;
  margin-top: 28rpx;
}
.cart-empty__go {
  margin-top: 32rpx;
  min-height: 88rpx;
  line-height: 88rpx;
  padding: 0 64rpx;
  border-radius: 44rpx;
  background: $primary;
  color: #fff;
  font-size: 26rpx;
  font-weight: 800;
}
.cart-list {
  margin: 0 28rpx;
  padding: 6rpx 28rpx;
}
/* 加载骨架（2026-08-24）：与 .line 同高的行卡占位，shimmer 与全端同款 */
.cart-skeleton__line {
  height: 184rpx;
  border-radius: 20rpx;
  margin: 22rpx 0;
  background: linear-gradient(90deg, #edf2ed, #fff, #edf2ed);
  animation: cart-pulse 1.2s infinite;
}
@keyframes cart-pulse {
  50% {
    opacity: 0.55;
  }
}
.line {
  display: flex;
  padding: 22rpx 0;
  border-bottom: 2rpx solid $line;
}
.line:last-child {
  border: none;
}
.line__image {
  width: 140rpx;
  height: 140rpx;
  border-radius: 20rpx;
  background: $primary-soft;
  flex-shrink: 0;
}
.line__main {
  flex: 1;
  margin-left: 18rpx;
  min-width: 0;
}
.line__name {
  display: block;
  font-weight: 800;
  font-size: 27rpx;
}
.line__sub {
  display: block;
  color: #667069;
  font-size: 22rpx;
  margin-top: 6rpx;
}
/* 库存行内标注 chip（ADR-0005/IKA00Q） */
.line__stock-flag {
  display: inline-block;
  margin-top: 8rpx;
  padding: 2rpx 12rpx;
  border-radius: 14rpx;
  font-size: 20rpx;
  font-weight: 800;
  color: $orange;
  background: $cream;
}
.counter button[disabled] {
  opacity: 0.4;
}
.line__bottom {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 18rpx;
}
.counter {
  display: flex;
  align-items: center;
  gap: 10rpx;
}
/* 触控热区（IK9AWL）：64rpx 视觉 + 透明外圈 ::after ≈ 88rpx 命中 */
.counter button {
  position: relative;
  width: 64rpx;
  height: 64rpx;
  line-height: 60rpx;
  padding: 0;
  margin: 0;
  border-radius: 50%;
  background: $primary-soft;
  color: $primary-dark;
  font-weight: 900;
}
.counter button::after {
  content: "";
  position: absolute;
  left: -12rpx;
  top: -12rpx;
  right: -12rpx;
  bottom: -12rpx;
}
.counter text {
  min-width: 44rpx;
  text-align: center;
  font-weight: 900;
}
/* 固定结算条（IKAHBQ）：悬于自绘 TabBar 上方，低于其 z-index(990) 不抢层。
 * IKDEUK 改纵向两层：门槛提醒胶丸在上、合计+按钮行在下 */
.cart-foot {
  position: fixed;
  left: 0;
  right: 0;
  bottom: calc(118rpx + env(safe-area-inset-bottom));
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  padding: 18rpx 28rpx;
  background: $surface;
  box-shadow: 0 -8rpx 24rpx rgba(21, 75, 38, 0.08);
}
.cart-foot__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18rpx;
}
/* 起送凑单条（IKDEUK 二轮视觉升级）：浅暖奶油底 + 橙系进度条，配色取自
 * 福利群卡同款色板（#fff1e2 底 / #ff7a21 渐变 / #b96f33 辅文），与首页
 * 双版块一个视觉语言；圆角 20rpx 对齐项目模块圆角 */
.cart-foot__threshold {
  padding: 14rpx 24rpx 18rpx;
  border-radius: 20rpx;
  background: linear-gradient(150deg, #fff8f0, #fff1e2);
  border: 2rpx solid rgba(255, 122, 33, 0.2);
}
.threshold__info {
  display: flex;
  align-items: center;
  gap: 6rpx;
}
.threshold__text {
  font-size: 24rpx;
  font-weight: 700;
  color: #b96f33;
}
/* 差额金额：视觉主角，放大加粗 */
.threshold__amount {
  font-size: 32rpx;
  font-weight: 900;
  color: #e25c05;
}
/* 去凑单：白底橙字小胶囊（在浅橙底上浮起一层），次级转化入口 */
.threshold__go {
  position: relative;
  margin-left: auto;
  min-height: 56rpx;
  padding: 0 24rpx;
  display: flex;
  align-items: center;
  border-radius: 999rpx;
  background: #fff;
  border: 2rpx solid rgba(226, 92, 5, 0.35);
  font-size: 24rpx;
  font-weight: 800;
  color: #e25c05;
  box-shadow: 0 4rpx 10rpx rgba(217, 95, 16, 0.1);
}
/* 命中区外扩（counter 同款）：触控目标不小于规范 */
.threshold__go::after {
  content: "";
  position: absolute;
  left: -12rpx;
  top: -12rpx;
  right: -12rpx;
  bottom: -12rpx;
}
.threshold__go:active {
  transform: scale(0.95);
  opacity: 0.9;
}
/* 进度条：已购/门槛比例，加减商品时宽度平滑推进（高级感来源） */
.threshold__bar {
  margin-top: 14rpx;
  height: 8rpx;
  border-radius: 999rpx;
  background: rgba(226, 92, 5, 0.12);
  overflow: hidden;
}
.threshold__fill {
  height: 100%;
  border-radius: 999rpx;
  background: linear-gradient(90deg, #ffb37a, #ff7a21);
  transition: width 0.35s cubic-bezier(0.22, 1, 0.36, 1);
}
@media (prefers-reduced-motion: reduce) {
  .threshold__fill {
    transition: none;
  }
  .threshold__go:active {
    transform: none;
  }
}
.cart-foot__total {
  font-size: 40rpx;
  font-weight: 900;
  color: $primary-dark;
  margin-left: 12rpx;
}
.cart-foot__checkout {
  width: 260rpx;
  margin: 0;
}
.cart-foot__checkout[disabled] {
  opacity: 0.55;
}
/* 未达标置灰（IKDEUK）：native disabled 会吞 tap，用 class 表达置灰语义 */
.cart-foot__checkout--locked {
  opacity: 0.55;
}
.primary-btn[disabled] {
  opacity: 0.55;
}
@media (min-width: 560px) {
  /* 宽屏与自绘 TabBar 的 480px 定宽居中方案对齐 */
  .cart-foot {
    left: 50%;
    right: auto;
    width: 480px;
    margin-left: -240px;
  }
}
</style>
