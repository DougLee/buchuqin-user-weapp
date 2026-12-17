<script setup lang="ts">
import { computed, ref } from "vue";
import { onShareAppMessage, onShareTimeline, onLoad } from "@dcloudio/uni-app";
import { api } from "../../api";
import { setSharedCampusId } from "../../utils/bootCampus";
import { useVisibleNow } from "../../utils/visibleNow";
import { track } from "../../utils/track";
import { isRetryable } from "../../api/request";
import PhoneGate from "../../components/PhoneGate.vue";
import ProductDetailView from "../../components/ProductDetailView.vue";
import { useCartStore } from "../../stores/cart";
import { useCampusStore } from "../../stores/campus";
import ServiceSheet from "../../components/ServiceSheet.vue";
import { useSessionStore } from "../../stores/session";
import { fenToYuan } from "../../utils/money";
import { PROMO_TAG } from "../../utils/promotion";
import type { Product } from "../../types";
const product = ref<Product>(),
  cart = useCartStore(),
  session = useSessionStore(),
  /** IKG1C 打烊停单：闭店态共享自 campus store（分享直达本页也会自刷新） */
  campusStore = useCampusStore(),
  productId = ref(""),
  loading = ref(true),
  error = ref(false);
/* 促销倒计时（IKAHFG/ADR-0006）：仅存在未结束促销且页面可见时秒级跳动，切后台/结束即停 */
const now = useVisibleNow(
  () => !!product.value?.promotion?.endsAt && Date.parse(product.value.promotion.endsAt) > Date.now(),
);
onLoad(async (q) => {
  productId.value = String(q?.id || "");
  shareCampus.value = String(q?.campus || "");
  // IKGZSU 跨校区分享：新用户首登落分享校区（后端校验采用，老用户忽略）。
  // IKSN19：分享校区必须在本页首个 track 请求（会触发登录→校区门）之前
  // 双写就位——store 供本 action 兜底，storage 键供 App onLaunch 抢跑的登录链读
  if (shareCampus.value) {
    session.pendingCampus = shareCampus.value;
    setSharedCampusId(shareCampus.value);
  }
  track("product_view", productId.value); // IKRGLV 商品热度
  track("page_view", "product");
  await cart.load();
  // IKGZSU：老用户校区与分享校区不一致 → 二选一确认（2026-09-19 道哥定版：
  // 「当前商品尚未在您所选校区售卖，属于xx校区，是否切换？」）
  if (
    shareCampus.value &&
    session.user?.campusId &&
    shareCampus.value !== session.user.campusId
  ) {
    await offerSwitchCampus();
    return;
  }
  void campusStore.refresh(); // IKG1C：打烊态轻量刷新，不阻塞商品加载
  await load();
});
/** 商品分享（IKC7V6）：头图直传 + 价格标题钩子（「¥12.9 商品名 点击抢购>>」），
 *  落地本页带商品 id；price 为生效价（促销期即促销价，productView 单一事实）。
 *  商品未加载/缺头图时 imageUrl 缺省——微信自动截当前页兜底 */
onShareAppMessage(() => {
  track("share", productId.value); // IKRGLV
  const p = product.value;
  const c = session.user?.campusId;
  if (!p)
    return {
      title: "不出寝，零食送到寝室",
      path: c ? `/pages/index/index?campus=${c}` : "/pages/index/index",
    };
  return {
    title: `¥${fenToYuan(p.price)} ${p.name} 点击抢购>>`,
    // IKGZSU：带分享者校区——B 校区打开走同款/切换引导，新用户静默落本校区
    path: `/pages/product/detail?id=${p.id}${c ? `&campus=${c}` : ""}`,
    imageUrl: p.image || undefined,
  };
});
onShareTimeline(() => {
  const p = product.value;
  const c = session.user?.campusId;
  if (!p) return { title: "不出寝，零食送到寝室" };
  return {
    title: `¥${fenToYuan(p.price)} ${p.name} 点击抢购>>`,
    query: `id=${p.id}${c ? `&campus=${c}` : ""}`,
  };
});
/** IKGZSU 跨校区分享：外校区商品在本校区的落地处理 */
const shareCampus = ref("");
const crossBlock = ref(false);
const crossInfo = ref<Awaited<ReturnType<typeof api.localMatch>> | null>(null);
const crossFrom = computed(
  () => crossInfo.value?.sourceCampusName || "其他校区",
);
/** 弹窗商品信息行：源商品名（local-match 回传）；按钮文案用去引号校区名 */
const crossGoods = computed(
  () => crossInfo.value?.sourceName?.trim() || "该商品",
);
const crossShort = computed(() =>
  crossFrom.value.replace(/[「」]/g, "").slice(0, 8),
);
/** 二选一确认（道哥 2026-09-19 口径 + 品牌弹窗样式）：是否切换到分享校区 */
const showCrossDlg = ref(false);
const switching = ref(false);
async function offerSwitchCampus() {
  loading.value = false;
  // 取来源校区名（local-match 顺带回传；2026-09-19 道哥验收：找同款功能下线）
  try {
    crossInfo.value = await api.localMatch(productId.value);
  } catch {
    crossInfo.value = null;
  }
  showCrossDlg.value = true;
}
async function doSwitchCampus() {
  if (switching.value) return;
  switching.value = true;
  try {
    await session.switchCampus(shareCampus.value);
    showCrossDlg.value = false;
    uni.showToast({ title: "已切换校区", icon: "success" });
    await load();
    return;
  } catch {
    uni.showToast({ title: "切换失败，请稍后再试", icon: "none" });
  } finally {
    switching.value = false;
  }
}
function stayCross() {
  showCrossDlg.value = false;
  crossBlock.value = true; // 暂不 → 占位页
}
const goHome = () => uni.switchTab({ url: "/pages/index/index" });
const goCampusPick = () =>
  uni.navigateTo({ url: "/pages/campus/index" });
async function load() {
  if (!productId.value) {
    error.value = true;
    loading.value = false;
    return;
  }
  loading.value = true;
  error.value = false;
  try {
    product.value = await api.product(productId.value);
  } catch (e) {
    // ADR-0005(IKA00Q)：仅网络/服务故障进整页错误态，业务拒绝由 request 层 toast
    if (isRetryable(e)) error.value = true;
  } finally {
    loading.value = false;
  }
}
/** 库存行内引导（ADR-0005/IKA00Q）：售罄置灰禁买、低库存提示余量 */
const soldOut = computed(() => (product.value?.stock ?? 0) <= 0);
const stockHint = computed(() => {
  const rest = product.value?.stock ?? 0;
  return rest > 0 && rest <= 5 ? `仅剩 ${rest} 件` : "";
});
/** IKG8FF 秒杀限购：每人每活动 1 件——已抢购置灰禁买，未购提示限购规则 */
const seckilled = computed(
  () => product.value?.seckillLimit?.purchased ?? false,
);
/** IKGNMV 一单一秒杀：购物车里已有**其他**秒杀品时，本秒杀品禁买 */
const seckillLocked = computed(
  () =>
    !!product.value?.promotion?.type &&
    product.value.promotion.type === "seckill" &&
    !!cart.cart.seckillIdInCart &&
    cart.cart.seckillIdInCart !== product.value.id,
);
/** IKG1C 打烊停单：整店闭店时单品状态（售罄/限购）失去意义，闭店态优先展示 */
const closedNow = computed(() => campusStore.closedNow);
const add = async () => {
  if (!product.value) return;
  if (closedNow.value) {
    uni.showToast({ title: campusStore.closedToast, icon: "none" });
    return;
  }
  if (soldOut.value) {
    uni.showToast({ title: "已抢完，看看别的吧", icon: "none" });
    return;
  }
  if (seckilled.value) {
    uni.showToast({ title: "您已抢购过该商品，每人限购 1 件", icon: "none" });
    return;
  }
  if (seckillLocked.value) {
    // 2026-09-19 道哥：文案统一「秒杀商品只可选购一件」（按钮不再置灰，点击提示）
    uni.showToast({ title: "秒杀商品只可选购一件", icon: "none" });
    return;
  }
  // IKE3HT 加购收网（拍板A 不可跳过）：未绑手机号先授权，绑定成功补执行
  if (session.needsPhone) {
    pendingAdd = true;
    phoneGateOpen.value = true;
    return;
  }
  const ok = await cart.set(
    product.value,
    cart.quantity(product.value.id) + 1,
  );
  if (ok) uni.showToast({ title: "已放进购物车", icon: "success" });
};
/** 授权弹层开合 + 被拦加购的补执行标记（@bound 消费） */
const phoneGateOpen = ref(false);
let pendingAdd = false;
const onPhoneBound = () => {
  phoneGateOpen.value = false;
  if (!pendingAdd) return;
  pendingAdd = false;
  void add();
};
// H5 端无 contact 能力，直接拨客服电话（IK9AWJ；IKHMF1 校区自定义）
/** IKKTWM：客服入口统一弹层（二维码主、电话辅） */
const serviceOpen = ref(false);
const onService = () => (serviceOpen.value = true);
/** 详情多图（IK9SNR）：后台 images[] 优先，无则退单图；至少一张保证轮播结构 */
const gallery = computed(() => {
  const images = (product.value?.images ?? []).filter(Boolean);
  return images.length ? images : product.value?.image ? [product.value.image] : [];
});
const DAY_GUARANTEES = [
  { title: "校园仓现货", sub: "仓里常备，随点随有" },
  { title: "最快 30 分钟", sub: "楼长送到寝室" },
];
const ctaLabel = computed(() =>
  closedNow.value
    ? campusStore.closedLabel
    : soldOut.value
      ? "已抢完"
      : seckilled.value
        ? "已抢购"
        : "加入购物车",
);
const openCart = () => uni.$emit("open-cart");
</script>
<template>
  <!-- IKGZSU 跨校区占位页：暂不切换后的落地（三态链头） -->
  <view v-if="crossBlock" class="cross card"
    ><view class="cross__badge">校区</view
    ><text class="cross__title">当前商品尚未在您所选校区售卖</text
    ><text class="cross__sub">该商品属于「{{ crossFrom }}」</text
    ><button class="cross__btn" @tap="goHome">去逛本校区商品</button
    ><view class="cross__links"
      ><text @tap="goCampusPick">换个校区看看</text
      ></view
    ></view
  >
  <ProductDetailView
    v-else
    :loading="loading"
    :error="error"
    :has-product="!!product"
    :gallery="gallery"
    :name="product?.name || ''"
    :subtitle="product?.subtitle || ''"
    :visual-tag="product?.promotion ? PROMO_TAG[product.promotion.type] : (product?.tag || '')"
    :visual-tag-promo="!!product?.promotion"
    :price="product?.price ?? 0"
    :original-price="product?.originalPrice ?? 0"
    :show-original-price="true"
    :promo="product?.promotion ?? null"
    :now="now"
    :sold-out="soldOut"
    :stock-hint="stockHint"
    :limit-text="product?.seckillLimit && !seckilled ? '每人限购 1 件' : ''"
    :guarantees="DAY_GUARANTEES"
    :description="product?.description || ''"
    :story-eyebrow="campusStore.deliveryStoryTitle || '今晚的快乐很简单'"
    :story-title="campusStore.deliveryStoryMain || '不用换鞋，不用下楼。'"
    :story-desc="campusStore.deliveryStoryDesc || '下单后从你所在校区的校园仓出发，经配送员送到楼下，再由楼长送到你的寝室门口。'"
    :cart-count="cart.cart.totalQuantity"
    :cta-label="ctaLabel"
    :cta-disabled="soldOut || seckilled || closedNow"
    @retry="load"
    @service="onService"
    @cart="openCart"
    @add="add"
  />
  <!-- IKGZSU 跨校区二选一品牌弹窗（行动弹窗规范：商品信息头 + 通栏主 CTA + 文字次按钮） -->
  <view v-if="showCrossDlg" class="tip-mask" @tap="stayCross"
    ><view class="tip-card" @tap.stop
      ><text class="tip-card__title">商品不在当前校区</text
      ><view class="tip-card__goods"
        ><text class="tip-card__goods-name">{{ crossGoods }}</text
        ><text class="tip-card__goods-from">来自「{{ crossFrom }}」</text
        ></view
      ><text class="tip-card__hint"
        >切换后购物车将清空，收货地址需重新选择</text
      ><button
        class="tip-card__cta"
        :disabled="switching"
        @tap="doSwitchCampus"
        >{{ switching ? "切换中…" : `切换到${crossShort}查看` }}</button
      ><view class="tip-card__alt" @tap="stayCross"
        >暂不，逛逛本校区</view
      ></view
    ></view
  >
  <!-- IKE3HT 加购收网：未绑手机号点「＋」弹授权（拍板A 不可跳过），绑定成功补执行 -->
  <PhoneGate
    v-if="phoneGateOpen && session.needsPhone"
    @bound="onPhoneBound"
    @close="phoneGateOpen = false"
  />
  <CartOverlay />
  <ServiceSheet :visible="serviceOpen" @close="serviceOpen = false" />
</template>
<style scoped lang="scss">
@import "../../styles/theme.scss";
/* ---------- IKGZSU 跨校区二选一品牌弹窗（行动弹窗规范：信息头+通栏CTA+文字次按钮） ---------- */
.tip-mask {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: rgba(18, 30, 24, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 72rpx;
}
.tip-card {
  width: 100%;
  max-width: 560rpx;
  background: $surface;
  border-radius: 32rpx;
  padding: 56rpx 44rpx 36rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.tip-card__title {
  font-size: 33rpx;
  font-weight: 800;
  color: $ink;
  text-align: center;
}
/* 商品信息头：浅绿底胶囊块——让弹窗有具体内容而非空壳图标 */
.tip-card__goods {
  margin-top: 26rpx;
  width: 100%;
  box-sizing: border-box;
  background: $primary-soft;
  border-radius: 20rpx;
  padding: 22rpx 28rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6rpx;
}
.tip-card__goods-name {
  font-size: 28rpx;
  font-weight: 800;
  color: $primary-dark;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tip-card__goods-from {
  font-size: 24rpx;
  color: $muted;
}
.tip-card__hint {
  margin-top: 22rpx;
  font-size: 24rpx;
  line-height: 1.6;
  color: $muted;
  text-align: center;
}
.tip-card__cta {
  margin: 40rpx 0 0;
  width: 100%;
  min-height: 88rpx;
  line-height: 88rpx;
  border-radius: 44rpx;
  background: $primary;
  color: #fff;
  font-size: 30rpx;
  font-weight: 700;
  padding: 0;
}
.tip-card__cta[disabled] {
  opacity: 0.6;
  color: #fff;
}
.tip-card__alt {
  margin-top: 20rpx;
  padding: 8rpx 24rpx;
  font-size: 26rpx;
  font-weight: 600;
  color: $muted;
}
/* ---------- IKGZSU 跨校区占位页 ---------- */
.cross {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 130rpx 48rpx 90rpx;
  text-align: center;
}
.cross__badge {
  width: 128rpx;
  height: 128rpx;
  border-radius: 50%;
  background: $primary-soft;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 64rpx;
  margin-bottom: 34rpx;
}
.cross__title {
  font-size: 32rpx;
  font-weight: 900;
  color: $ink;
}
.cross__sub {
  margin-top: 14rpx;
  font-size: 26rpx;
  color: $muted;
}
.cross__btn {
  margin: 44rpx 0 6rpx;
  background: $primary;
  color: #fff;
  border-radius: 44rpx;
  font-size: 29rpx;
  font-weight: 700;
  padding: 0 76rpx;
  line-height: 88rpx;
  min-height: 88rpx;
}
.cross__links {
  margin-top: 26rpx;
  display: flex;
  align-items: center;
  gap: 18rpx;
  font-size: 26rpx;
  font-weight: 700;
  color: $primary-dark;
}
</style>
