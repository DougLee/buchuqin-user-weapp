import { BASE_URL } from "../../api/base";
import type { ApiResult } from "../../types";
const photoPath = (order: string) =>
  BASE_URL + "/parcel/orders/" + encodeURIComponent(order) + "/photos";
const token = () => String(uni.getStorageSync("token") || "");
export function choosePhoto(source: boolean | "album"): Promise<string> {
  const sourceType =
    source === "album"
      ? ["album"]
      : source
        ? ["camera"]
        : ["album", "camera"];
  return new Promise((resolve, reject) => {
    const wxApi = (globalThis as { wx?: { chooseMedia?: (o: Record<string, unknown>) => void } }).wx;
    if (wxApi && typeof wxApi.chooseMedia === "function") {
      wxApi.chooseMedia({
        count: 1,
        mediaType: ["image"],
        sourceType,
        sizeType: ["compressed"],
        camera: "back",
        success: (r: { tempFiles?: Array<{ tempFilePath?: string }> }) => {
          const p = r?.tempFiles?.[0]?.tempFilePath || "";
          if (p) resolve(p);
          else reject(new Error("未获取到照片"));
        },
        fail: reject,
      });
      return;
    }
    uni.chooseImage({
      count: 1,
      sourceType,
      sizeType: ["compressed"],
      success: (r) =>
        resolve(
          Array.isArray(r.tempFilePaths)
            ? r.tempFilePaths[0]!
            : r.tempFilePaths,
        ),
      fail: reject,
    });
  });
}
export function choosePhotos(maxCount = 9): Promise<string[]> {
  return new Promise((resolve, reject) =>
    uni.chooseImage({
      count: Math.max(1, Math.min(9, maxCount)),
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: (r) =>
        resolve(
          Array.isArray(r.tempFilePaths)
            ? r.tempFilePaths.filter(Boolean)
            : r.tempFilePaths
              ? [r.tempFilePaths]
              : [],
        ),
      fail: reject,
    }),
  );
}
/** 安全删除小程序私有临时文件，避免临时缓存堆积（不会影响用户相册）。 */
export function removeTempFile(path?: string) {
  if (!path) return;
  try {
    const fs = typeof uni.getFileSystemManager === "function" ? uni.getFileSystemManager() : null;
    fs?.unlink({ filePath: path, fail: () => undefined });
  } catch {
    /* best effort */
  }
}

const FAST_UPLOAD_SKIP_COMPRESS_BYTES = 400 * 1024;

function getFileSize(path: string): Promise<number> {
  return new Promise((resolve) => {
    try {
      const fs = typeof uni.getFileSystemManager === "function" ? uni.getFileSystemManager() : null;
      if (fs && typeof fs.getFileInfo === "function") {
        fs.getFileInfo({
          filePath: path,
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
}

async function compressPhoto(path: string): Promise<string> {
  // 小程序内嵌 <camera resolution="medium"> 直拍图通常仅 100~250KB，直接跳过二次压缩省去 300~800ms
  const size = await getFileSize(path);
  if (size > 0 && size <= FAST_UPLOAD_SKIP_COMPRESS_BYTES) return path;
  return new Promise((resolve) => {
    if (typeof uni.compressImage !== "function") {
      resolve(path);
      return;
    }
    uni.compressImage({
      src: path,
      quality: 75,
      compressedWidth: 1600,
      success: (r) => resolve(r?.tempFilePath || path),
      fail: () => resolve(path),
    });
  });
}

function formatUploadFail(err: unknown): string {
  const raw = String((err as { errMsg?: string })?.errMsg || "");
  if (/domain|url not in/i.test(raw)) return "上传域名未配置，请联系管理员";
  if (/timeout/i.test(raw)) return "上传超时，请切换稳定网络后重试";
  if (/file.*not.*exist|no such file/i.test(raw)) return "照片缓存已失效，请重新拍照";
  const cleaned = raw.replace(/^uploadFile:fail\s*/i, "").trim();
  return cleaned ? `上传失败：${cleaned.slice(0, 48)}` : "网络波动导致上传失败，请重试";
}

function uploadOnce(
  url: string,
  filePath: string,
  stage: string,
  owner: string,
): Promise<{ id?: string; retryable?: boolean; message?: string }> {
  return new Promise((resolve) =>
    uni.uploadFile({
      url,
      filePath,
      name: "file",
      timeout: 45000,
      formData: { stage },
      header: { Authorization: "Bearer " + owner },
      success: (r) => {
        if (owner !== token()) {
          resolve({ message: "账号已切换", retryable: false });
          return;
        }
        try {
          const b = JSON.parse(r.data) as ApiResult<{ id: string }>;
          if (r.statusCode >= 200 && r.statusCode < 300 && b.code === 0 && b.data?.id) {
            resolve({ id: b.data.id });
            return;
          }
          resolve({
            message: b?.message || (r.statusCode === 413 ? "照片体积过大，请重拍" : `上传失败(${r.statusCode})`),
            retryable: r.statusCode >= 500 || r.statusCode === 429 || r.statusCode === 408,
          });
        } catch {
          resolve({
            message: r.statusCode === 413 ? "照片体积过大，请重拍" : `照片上传异常(${r.statusCode})`,
            retryable: r.statusCode >= 500,
          });
        }
      },
      fail: (err) => resolve({ message: formatUploadFail(err), retryable: true }),
    }),
  );
}

export async function uploadParcelPhoto(
  order: string | null,
  path: string,
  stage: string,
): Promise<string> {
  const owner = token();
  if (!owner) throw new Error("请重新登录");
  const url = order ? photoPath(order) : BASE_URL + "/parcel/photos";
  const compressed = await compressPhoto(path);
  let lastError = "照片上传失败，请重试";
  try {
    // 若压缩后的临时文件上传失败，重试时自动回退传原始路径（兼容部分鸿蒙/安卓机型 compressImage 异常）
    const candidates = compressed !== path ? [compressed, path, compressed] : [path, path, path];
    for (let attempt = 0; attempt < candidates.length; attempt++) {
      if (attempt > 0) {
        await new Promise((r) => setTimeout(r, 600 * attempt));
      }
      const res = await uploadOnce(url, candidates[attempt]!, stage, owner);
      if (res.id) return res.id;
      lastError = res.message || lastError;
      if (!res.retryable && candidates[attempt] === path) break;
    }
    throw new Error(lastError);
  } finally {
    if (compressed !== path) removeTempFile(compressed);
  }
}
export interface PickupOcrResult {
  available: boolean;
  pickupCode: string;
  pickupCodes?: string[];
  phoneTail: string;
  phone: string;
  message?: string;
}
export async function ocrPickupPhoto(path: string): Promise<PickupOcrResult> {
  const owner = token();
  if (!owner) {
    return {
      available: false,
      pickupCode: "",
      phoneTail: "",
      phone: "",
      message: "请重新登录",
    };
  }
  const compressed = await compressPhoto(path);
  return new Promise((resolve) =>
    uni.uploadFile({
      url: BASE_URL + "/parcel/ocr-pickup",
      filePath: compressed,
      name: "file",
      header: { Authorization: "Bearer " + owner },
      complete: () => {
        if (compressed !== path) removeTempFile(compressed);
      },
      success: (r) => {
        if (owner !== token()) {
          resolve({
            available: false,
            pickupCode: "",
            phoneTail: "",
            phone: "",
          });
          return;
        }
        try {
          const b = JSON.parse(r.data) as ApiResult<PickupOcrResult>;
          if (
            r.statusCode >= 200 &&
            r.statusCode < 300 &&
            b.code === 0 &&
            b.data
          ) {
            const codes = Array.isArray(b.data.pickupCodes)
              ? b.data.pickupCodes.map((c) => String(c || "").trim()).filter(Boolean)
              : [];
            const first = String(b.data.pickupCode || codes[0] || "");
            resolve({
              available: Boolean(b.data.available),
              pickupCode: first,
              pickupCodes: codes.length ? codes : first ? [first] : [],
              phoneTail: String(b.data.phoneTail || ""),
              phone: String(b.data.phone || ""),
              message: b.data.message,
            });
            return;
          }
          resolve({
            available: false,
            pickupCode: "",
            phoneTail: "",
            phone: "",
            message: b?.message || "暂未识别出信息，请手动核对",
          });
        } catch {
          resolve({
            available: false,
            pickupCode: "",
            phoneTail: "",
            phone: "",
            message: "暂未识别出信息，请手动核对",
          });
        }
      },
      fail: () =>
        resolve({
          available: false,
          pickupCode: "",
          phoneTail: "",
          phone: "",
          message: "截图识别暂不可用，请手动填写",
        }),
    }),
  );
}
export function downloadPhoto(order: string, id: string): Promise<string> {
  const owner = token();
  if (!owner) return Promise.reject(new Error("请重新登录"));
  return new Promise((resolve, reject) =>
    uni.downloadFile({
      url: photoPath(order) + "/" + encodeURIComponent(id),
      header: { Authorization: "Bearer " + owner },
      success: (r) => {
        if (owner === token() && r.statusCode === 200) resolve(r.tempFilePath);
        else reject(new Error("当前无法查看这张照片"));
      },
      fail: () => reject(new Error("照片加载失败，请重试")),
    }),
  );
}
