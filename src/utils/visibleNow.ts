import { ref, onUnmounted, watch } from "vue";
import { onShow, onHide } from "@dcloudio/uni-app";
/** Expiry feedback keeps up while visible, without background tab timers. */
export function useVisibleNow(enabled?: () => boolean) {
  const now = ref(Date.now());
  let visible = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  function stop() {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  }
  function sync() {
    const active = visible && (!enabled || enabled());
    if (!active) {
      stop();
      return;
    }
    if (timer === undefined) {
      now.value = Date.now();
      timer = setInterval(() => {
        now.value = Date.now();
        if (enabled && !enabled()) stop();
      }, 1000);
    }
  }
  onShow(() => {
    visible = true;
    now.value = Date.now();
    sync();
  });
  onHide(() => {
    visible = false;
    stop();
  });
  onUnmounted(() => {
    visible = false;
    stop();
  });
  if (enabled && typeof watch === "function") {
    watch(enabled, () => sync());
  }
  return now;
}
