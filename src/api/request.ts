import { applyAuthenticatedUser } from "../utils/authSession";
import { wxLoginCode } from "../utils/wxAuth";
import type { ApiResult, LoginResult } from "../types";
import { WECHAT_APP_ID } from "../config/app";
import { BASE_URL } from "./base";
import { readSharedCampusId, resolveLoginCampus } from "../utils/bootCampus";
// BASE_URL/toAbsoluteUrl 常量挪到 ./base（IKSN19：校区门也要用，避免与本模块成环），
// 这里原位再导出，track.ts 等既有导入方不受影响
export { BASE_URL, toAbsoluteUrl } from "./base";
/** @dcloudio/types 未收录 PATCH（微信基础库 wx.request 已支持），这里放宽 method */
type RequestOptions = Omit<UniApp.RequestOptions, "url" | "method"> & {
  method?: UniApp.RequestOptions["method"] | "PATCH";
  /** 静默请求（IKD6FH）：失败不弹全局 toast，由调用方自行降级（如寝室列表 404 回退手填） */
  silent?: boolean;
};
function isApiResult<T>(value: unknown): value is ApiResult<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    "data" in value
  );
}
/** ADR-0005 错误分类：business=业务拒绝（重试无意义）；network=断网/超时；server=5xx。两者后者才值得「点击重试」 */
export type ApiErrorKind = "business" | "network" | "server";
export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  constructor(message: string, kind: ApiErrorKind, status?: number) {
    super(message);
    this.name = "ApiError";
    this.kind = kind;
    this.status = status;
  }
}
/** 网络失败/服务故障才可重试（ADR-0005）：页面错误态/重试卡只认这个 */
export function isRetryable(e: unknown): boolean {
  return e instanceof ApiError && e.kind !== "business";
}
/** Nest 校验管道的 message 是数组（如 ["addressId must be a string"]），拼成一句 */
function readableMessage(raw: unknown): string {
  if (Array.isArray(raw)) return raw.filter(Boolean).join("；");
  return typeof raw === "string" && raw ? raw : "";
}
/** 低层 POST：不走统一 request（避免触发 ensureToken 递归），保留状态码供登录回退判断 */
function post(
  path: string,
  data: Record<string, unknown>,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) =>
    uni.request({
      url: `${BASE_URL}${path}`,
      method: "POST",
      data,
      timeout: 15000,
      header: { "content-type": "application/json" },
      success(res) {
        resolve({ status: res.statusCode, body: res.data });
      },
      fail: reject,
    }),
  );
}
type ResolvedLogin = Pick<LoginResult, "token"> & Partial<Pick<LoginResult, "user">>;
function loginResultFrom(body: unknown): ResolvedLogin {
  if (isApiResult<LoginResult>(body) && typeof body.data?.token === "string" && body.data.token) return body.data;
  throw new Error("登录失败");
}
// #ifdef MP-WEIXIN
/** 后端 WX_APPID/WX_SECRET 未配置时返回 501"微信登录未配置"，需回退 test-login */
class WechatLoginNotConfigured extends Error {}
async function wechatLogin(campusId?: string): Promise<ResolvedLogin> {
  const code = await wxLoginCode();
  // 双小程序凭证路由（IK8W5Q）：带上本端 appid，后端挑对应 secret；
  // campusId（IKSN19）：新用户首建档落确认过的校区，老用户后端忽略
  const { status, body } = await post("/auth/wechat-login", {
    code,
    appid: WECHAT_APP_ID,
    ...(campusId ? { campusId } : {}),
  });
  if (status === 501) throw new WechatLoginNotConfigured();
  if (status >= 300) throw new Error("微信登录失败");
  return loginResultFrom(body);
}
// #endif
/** 登录通道：小程序只走微信登录（正式通道，失败不回退；test-login 已随 ADR-0004 下线）。
 *  H5 等非小程序环境无登录通道，直接拒绝。
 *  allowConfirmPage（IKSN19 校区门）：仅全新首登允许弹确认页；
 *  401 过期静默重登是老用户，只读缓存校区、绝不弹页（老用户现状不变）。 */
function loginFlow(allowConfirmPage: boolean): Promise<ResolvedLogin> {
  // #ifndef MP-WEIXIN
  return Promise.reject(new Error("请在微信小程序中打开"));
  // #endif
  // #ifdef MP-WEIXIN
  return (async () => {
    // IKSN19 校区门：登录前先定校区（storage 缓存 → 单校区直落 → 多校区确认页 → 失败兜底）。
    // 确认页内登录成功时 storage 已落 token，这里复查直接复用，不再二次打登录接口
    const campusId = await resolveLoginCampus({ allowConfirmPage });
    const existing = getAuthToken();
    if (existing) return { token: existing };
    // 兜底登录（列表拉取失败/未经确认离开）：分享校区仍按 IKGZSU 语义带上
    return wechatLogin(campusId || readSharedCampusId() || undefined);
  })().catch((error) => {
    // 失败给用户明确提示，由用户重试（凭证未配/网络异常都会走到这里）
    const message =
      error instanceof WechatLoginNotConfigured
        ? "登录服务未配置，请联系管理员"
        : "微信登录失败，请重试";
    uni.showToast({ title: message, icon: "none" });
    throw error instanceof Error ? error : new Error(message);
  });
  // #endif
}
/** 真正的登录通道：401 不能靠"重登"自愈（会死循环）；profile 等带鉴权接口允许自动重登 */
const LOGIN_CHANNELS = ["/auth/wechat-login"];
/** 内存 token 缓存：首次回退读 storage 一次，后续由 setAuthToken/clearAuthToken 同步，避免每次请求 3 次同步 IPC */
let cachedToken: string | undefined;
export function getAuthToken(): string {
  if (cachedToken === undefined) {
    cachedToken = String(uni.getStorageSync("token") || "");
  }
  return cachedToken;
}
export function setAuthToken(token: string) {
  const next = String(token || "");
  cachedToken = next;
  if (next) uni.setStorageSync("token", next);
  else uni.removeStorageSync("token");
}
export function clearAuthToken() {
  cachedToken = "";
  uni.removeStorageSync("token");
}
/** GET 在途并发去重：相同 token + URL 的并发 GET 折叠为 1 次 HTTP 请求 */
const inFlightGet = new Map<string, Promise<unknown>>();
const REQUEST_TIMEOUT_MS = 15000;
let loginPromise: Promise<string> | undefined;
/** IKLE1K：登录失败冷却——防 token 失效后多请求连环触发重登撞限流 */
let loginFailedAt = 0;
const LOGIN_COOLDOWN_MS = 5000;
async function ensureToken(path: string, force = false) {
  const cached = getAuthToken();
  if (!force && (cached || path.startsWith("/auth/"))) return cached;
  if (force && Date.now() - loginFailedAt < LOGIN_COOLDOWN_MS) {
    uni.showToast({ title: "登录失败，请稍后重试", icon: "none" });
    throw new ApiError("登录失败，请稍后重试", "network");
  }
  if (force) clearAuthToken();
  const expectedToken = getAuthToken();
  loginPromise ??= loginFlow(!force).then((login) => {
    const token = login.token;
    const currentToken = getAuthToken();
    // The campus confirmation gate may already have saved this exact login result.
    if (currentToken !== expectedToken && currentToken !== token) throw new ApiError("身份或校区已变化，请重试", "network");
    if (currentToken !== token) setAuthToken(token);
    if (login.user) applyAuthenticatedUser(login.user);
    return token;
  }).catch((error) => {
    loginFailedAt = Date.now();
    throw error;
  }).finally(() => (loginPromise = undefined));
  return loginPromise;
}
export async function request<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  // silent 是本层约定，不透传给 uni.request（IKD6FH）
  const { silent, ...rest } = options;
  const token = await ensureToken(path);
  if (getAuthToken() !== String(token || "")) throw new ApiError("身份或校区已变化，请重试", "network");
  const url = `${BASE_URL}${path}`;
  const method = String(rest.method || "GET").toUpperCase();
  const dedupeKey = method === "GET" && rest.data === undefined ? `${token}:${url}` : "";
  if (dedupeKey) {
    const existing = inFlightGet.get(dedupeKey);
    if (existing) return existing as Promise<T>;
  }
  const send = (authToken: string, retried: boolean) =>
    new Promise<T>((resolve, reject) => {
      uni.request({
        ...(rest as UniApp.RequestOptions),
        timeout: rest.timeout ?? REQUEST_TIMEOUT_MS,
        url,
        header: {
          "content-type": "application/json",
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          ...(rest.header || {}),
        },
        success: async (res) => {
          if (getAuthToken() !== String(authToken || "")) {
            reject(new ApiError("身份或校区已变化，请重试", "network"));
            return;
          }
          // token 过期/失效：清缓存强制重登一次后重试
          if (
            res.statusCode === 401 &&
            !retried &&
            !LOGIN_CHANNELS.includes(path)
          ) {
            try {
              const fresh = await ensureToken(path, true);
              resolve(await send(fresh, true));
            } catch (error) {
              reject(error instanceof Error ? error : new Error("登录失败"));
            }
            return;
          }
          if (
            isApiResult<T>(res.data) &&
            res.statusCode >= 200 &&
            res.statusCode < 300 &&
            res.data.code === 0
          ) {
            resolve(res.data.data);
            return;
          }
          // ADR-0005：错误分类收敛在 request 层，toast 是业务提醒唯一出口，
          // 页面不得重复提醒；401 不 toast（登录通道已提示）
          const raw =
            typeof res.data === "object" && res.data !== null
              ? (res.data as { message?: unknown }).message
              : undefined;
          const detail = readableMessage(
            isApiResult<T>(res.data) ? res.data.message : raw,
          );
          let apiError: ApiError;
          if (res.statusCode === 401) {
            // IKLE1K：自动重登失败后的二次 401——归为可重试（错误态/重试卡有出路），
            // 不再静默 business（假死：页面停在陈旧数据，点任何按钮无反应无提示）
            apiError = new ApiError("登录已过期，请重试", "network", 401);
          } else if (res.statusCode === 429) {
            apiError = new ApiError(
              "操作太频繁，请 1 分钟后再试",
              "business",
              429,
            );
          } else if (res.statusCode >= 500) {
            apiError = new ApiError(
              "服务暂时不可用，请稍后再试",
              "server",
              res.statusCode,
            );
          } else {
            apiError = new ApiError(
              detail || `请求失败（${res.statusCode}）`,
              "business",
              res.statusCode,
            );
          }
          // IKLE1K：401 也 toast（保留 silent 约定）——自动重登失败不再静默
          if (!silent)
            uni.showToast({ title: apiError.message, icon: "none" });
          reject(apiError);
        },
        fail() {
          if (!silent)
            uni.showToast({ title: "网络异常，请检查网络后重试", icon: "none" });
          reject(new ApiError("网络异常，请检查网络后重试", "network"));
        },
      });
    });
  const run = send(token, false);
  if (!dedupeKey) return run;
  const tracked = run.finally(() => {
    if (inFlightGet.get(dedupeKey) === tracked) inFlightGet.delete(dedupeKey);
  });
  inFlightGet.set(dedupeKey, tracked);
  return tracked;
}
interface UploadResult {
  url: string;
}
/** 上传图片到 /files/images（≤5MB、image/*），返回后端持久化的相对 URL */
export async function uploadImage(filePath: string): Promise<string> {
  const token = await ensureToken("/files/images");
  const url = `${BASE_URL}/files/images`;
  // #ifdef H5
  const blob = await (await fetch(filePath)).blob();
  if (getAuthToken() !== String(token || "")) throw new ApiError("身份或校区已变化，请重试", "network");
  const form = new FormData();
  form.append("file", blob, "proof.jpg");
  const response = await fetch(url, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: form,
  });
  const body = (await response.json()) as ApiResult<UploadResult>;
  if (getAuthToken() !== String(token || "")) throw new ApiError("身份或校区已变化，请重试", "network");
  if (!response.ok || body.code !== 0) {
    uni.showToast({ title: body.message || "图片上传失败", icon: "none" });
    throw new Error(body.message || "图片上传失败");
  }
  return body.data.url;
  // #endif
  // #ifndef H5
  const FAST_SKIP_BYTES = 400 * 1024;
  const getSize = (p: string): Promise<number> =>
    new Promise((resolve) => {
      try {
        const fs = typeof uni.getFileSystemManager === "function" ? uni.getFileSystemManager() : null;
        if (fs && typeof fs.getFileInfo === "function") {
          fs.getFileInfo({
            filePath: p,
            success: (r) => resolve(typeof r?.size === "number" ? r.size : 0),
            fail: () => resolve(0),
          });
          return;
        }
      } catch {
        /* ignore */
      }
      resolve(0);
    });
  const compressIfLarge = async (p: string): Promise<string> => {
    const size = await getSize(p);
    if (size > 0 && size <= FAST_SKIP_BYTES) return p;
    return new Promise((resolve) => {
      if (typeof uni.compressImage !== "function") {
        resolve(p);
        return;
      }
      uni.compressImage({
        src: p,
        quality: 75,
        compressedWidth: 1600,
        success: (r) => resolve(r?.tempFilePath || p),
        fail: () => resolve(p),
      });
    });
  };
  const uploadOnce = (path: string) =>
    new Promise<{ url?: string; error?: Error; retryable?: boolean }>((resolve) => {
      uni.uploadFile({
        url,
        filePath: path,
        name: "file",
        timeout: 45000,
        header: token ? { Authorization: `Bearer ${token}` } : {},
        success(res) {
          if (getAuthToken() !== String(token || "")) {
            resolve({ error: new ApiError("身份或校区已变化，请重试", "network"), retryable: false });
            return;
          }
          try {
            const body = JSON.parse(res.data) as ApiResult<UploadResult>;
            if (res.statusCode >= 200 && res.statusCode < 300 && body.code === 0 && body.data?.url) {
              resolve({ url: body.data.url });
              return;
            }
            resolve({
              error: new Error(body.message || "图片上传失败"),
              retryable: res.statusCode >= 500 || res.statusCode === 429 || res.statusCode === 408,
            });
          } catch (error) {
            resolve({
              error: error instanceof Error ? error : new Error("图片上传失败"),
              retryable: res.statusCode >= 500,
            });
          }
        },
        fail(error) {
          resolve({
            error: error instanceof Error ? error : new Error("服务暂时不可用"),
            retryable: true,
          });
        },
      });
    });
  const compressed = await compressIfLarge(filePath);
  try {
    const candidates = compressed !== filePath ? [compressed, filePath] : [filePath, filePath];
    let lastErr: Error = new Error("图片上传失败");
    for (let i = 0; i < candidates.length; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 500));
      const res = await uploadOnce(candidates[i]!);
      if (res.url) return String(res.url);
      lastErr = res.error || lastErr;
      if (!res.retryable && candidates[i] === filePath) break;
    }
    uni.showToast({ title: lastErr.message || "图片上传失败", icon: "none" });
    throw lastErr;
  } finally {
    if (compressed !== filePath) {
      try {
        const fs = typeof uni.getFileSystemManager === "function" ? uni.getFileSystemManager() : null;
        fs?.unlink({ filePath: compressed, fail: () => undefined });
      } catch {
        /* ignore */
      }
    }
  }
  // #endif
}
