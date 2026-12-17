import { nextTick, onUnmounted, type ComputedRef, type Ref } from "vue";
import { onPageScroll } from "@dcloudio/uni-app";
import type { Product } from "../../types";

/** 完整流：每分类一段（空分类段不渲染，点空分类走空态视图） */
export interface CatSeg {
  catId: string;
  catName: string;
  items: Product[];
}

export interface CategoryScrollSyncOptions {
  active: Ref<string>;
  keyword: Ref<string>;
  loading: Ref<boolean>;
  nightMode: Ref<boolean>;
  sections: Ref<CatSeg[]>;
  viewSecs: ComputedRef<CatSeg[]>;
  allRendered: ComputedRef<boolean>;
  extendRender: () => void;
}

/** 联动锚线：吸顶标题高(42px)＋8px 呼吸；点击直达落点即停在此线 */
const ANCHOR = 50;

export function useCategoryScrollSync(options: CategoryScrollSyncOptions) {
  const {
    active,
    keyword,
    loading,
    nightMode,
    sections,
    viewSecs,
    allRendered,
    extendRender,
  } = options;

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

  // #ifdef H5
  // H5 滚动层随渲染状态漂移（documentElement 或 body），读侧双兼容
  const h5ScrollTop = () =>
    document.documentElement.scrollTop || document.body.scrollTop || 0;
  // #endif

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

  /** 点击直达锁：直达期间挂锁禁联动（滚动途中位置不代表意图），到位后按终点校准 */
  let clickLock = false;
  let clickLockTimer: ReturnType<typeof setTimeout> | null = null;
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

  function applyActive(cur: number) {
    // IKH0H9：顶部回落（首段头尚未越过锚线）=首段——秒杀在时即秒杀，无「全部」
    const hit =
      cur >= 0 ? sections.value[cur].catId : (sections.value[0]?.catId ?? "all");
    if (hit !== active.value) active.value = hit;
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

  onPageScroll((e) => onFlowScroll(e.scrollTop));
  // #ifdef H5
  const onH5Scroll = () => onFlowScroll(h5ScrollTop());
  document.addEventListener("scroll", onH5Scroll, { passive: true });
  document.body.addEventListener("scroll", onH5Scroll, { passive: true });
  // uni-h5 页面结构下 scroll 事件传递不可靠——短轮询兜底驱动（卸载时清理）
  const h5ScrollTimer = setInterval(onH5Scroll, 300);
  // #endif
  onUnmounted(() => {
    if (clickLockTimer) clearTimeout(clickLockTimer);
    // #ifdef H5
    document.removeEventListener("scroll", onH5Scroll);
    document.body.removeEventListener("scroll", onH5Scroll);
    clearInterval(h5ScrollTimer);
    // #endif
  });

  return {
    ensureScrollable,
    scrollTopTo,
    scrollToCat,
  };
}
