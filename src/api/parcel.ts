import { request } from "./request";
import type { WechatPayParams } from "../types";

export type ParcelSize = "small" | "medium" | "large";
export type ParcelMode = "downstairs" | "room";
export type ParcelRole = "buyer" | "runner";
export type ParcelStatus =
  | "pending_payment"
  | "waiting"
  | "accepted"
  | "delivering"
  | "delivered"
  | "completed"
  | "closed";
export type OrderAction =
  | "accept"
  | "pay"
  | "cancel"
  | "release"
  | "requeue"
  | "correct"
  | "pickup"
  | "deliver"
  | "confirm"
  | "verify"
  | "report"
  | "downgrade-downstairs"
  | "keep-room"
  | "request-surcharge"
  | "pay-surcharge"
  | "reject-surcharge"
  | "cancel-surcharge";

export interface ParcelSurcharge {
  id: string;
  status: "pending" | "paid" | "rejected" | "cancelled";
  requestedBy: string;
  requestedAt: string;
  oldSize: ParcelSize;
  newSize: ParcelSize;
  oldPackages: ParcelPackageItem[];
  newPackages: ParcelPackageItem[];
  oldFee: number;
  newFee: number;
  amount: number;
  reason?: string;
  photos?: string[];
  tradeId?: string;
  paidAt?: string;
  resolvedAt?: string;
}

export interface ParcelPickupField {
  key: string;
  label: string;
  required: boolean;
}
export interface ParcelStation {
  id: string;
  name: string;
  needName?: boolean;
  needPhone?: boolean;
  fields?: ParcelPickupField[];
  open?: boolean;
}
export interface ParcelBuilding {
  id: string;
  name: string;
  downstairs: boolean;
  room: boolean;
  point: string;
  requirement?: string;
}
export interface Entry {
  enabled: boolean;
  open: boolean;
  waitingCount?: number;
  maxReward?: number;
  verified: boolean;
  agreed: boolean;
  service: {
    stations: ParcelStation[];
    buildings: ParcelBuilding[];
    prices: Record<ParcelSize, Record<ParcelMode, number>>;
    urgentFee?: number;
  };
}
export interface ParcelPackageItem {
  code: string;
  size: ParcelSize;
  fee?: number;
  screenshotId?: string;
}
export interface PickupPhotoItem {
  kind: "waybill" | "overview";
  photoId: string;
  packageIndex?: number;
  label?: string;
}
export interface QuoteInput {
  stationId: string;
  buildingId: string;
  size: ParcelSize;
  mode: ParcelMode;
  urgent?: boolean;
  items?: Array<{ size: ParcelSize; code?: string; screenshotId?: string }>;
  couponId?: string;
}
export interface ParcelQuote {
  fee: number;
  urgent?: boolean;
  urgentFee?: number;
  discount: number;
  payable: number;
  packageCount?: number;
  packages?: Array<{ size: ParcelSize; fee: number }>;
}
export interface ParcelOrder {
  id: string;
  status: ParcelStatus;
  size: ParcelSize;
  mode: ParcelMode;
  buyerId?: string;
  runnerId?: string;
  stationId: string;
  stationName: string;
  buildingId: string;
  buildingName: string;
  fee: number;
  discount: number;
  tip: number;
  urgent?: boolean;
  urgentFee?: number;
  taken?: boolean;
  reward: number;
  pickupCode?: string;
  pickupFields?: Array<{ key: string; label: string; value: string }>;
  packages?: ParcelPackageItem[];
  packageCount?: number;
  packageSizes?: ParcelSize[];
  pickupName?: string;
  pickupPhone?: string;
  contactName?: string;
  contactPhone?: string;
  floor?: string;
  room?: string;
  point?: string;
  receiptCode?: string;
  pickupScreenshot?: string;
  pickupScreenshots?: string[];
  contactMask?: string;
  packageSpecs?: Array<{ size: ParcelSize; fee: number }>;
  settlement?: { status: "pending" | "billed" | "paid"; billPeriod: string | null };
  acceptedAt?: string;
  effectiveAt?: string;
  acceptBy?: string;
  pickupBy?: string;
  createdAt: string;
  completedAt?: string;
  pickupPhoto?: string;
  pickupPhotos?: PickupPhotoItem[];
  deliveryPhoto?: string;
  actions: OrderAction[];
  canAccept?: boolean;
  requirement?: string;
  remark?: string;
  roomDowngradeSuggested?: boolean;
  downgradedFromRoom?: boolean;
  downgradeRefundPreview?: number | null;
  surcharge?: ParcelSurcharge | null;
  modePrices?: Record<ParcelSize, number>;
  payBy?: string;
  cancelBy?: string | null;
  interventionAt?: string | null;
  buyerInterventionMinutes?: number;
  pickedAt?: string;
  deliveredAt?: string;
  servicePhone?: string;
  serviceQrcode?: string;
  serviceKfUrl?: string;
  serviceKfCorpId?: string;
  runnerInfo?: { name: string; phone?: string };
  gzhBound?: boolean;
  gzhQrcodeUrl?: string;
  issueStatus?: string;
  issueReason?: string;
  adminReply?: { kind: string; note: string; createdAt?: string };
  refunds?: { amount: number; status: string }[];
  events?: { id?: string; kind?: string; note?: string; label?: string; text?: string; message?: string; createdAt?: string }[];
}
export interface ParcelCoupon {
  id: string;
  name: string;
  amount: number;
  minSpend: number;
  status?: string;
  startsAt?: string;
  endsAt?: string;
  reason?: string;
}
export interface ParcelEarningSummary {
  settled: number;
  pending: number;
  estimated: number;
  totalOrders?: number;
  completedOrders?: number;
  activeOrders?: number;
}
export interface ParcelEarning {
  id?: string;
  orderId: string;
  shortNo?: string;
  amount: number;
  status: string;
  billPeriod?: string | null;
  createdAt?: string;
  stationName?: string;
  buildingName?: string;
  mode?: ParcelMode;
  size?: ParcelSize;
  packageCount?: number;
  contactMask?: string;
}
export interface ParcelEarningBill {
  id: string;
  campusName: string | null;
  period: string;
  status: string;
  payable: number;
  transferAmount: number | null;
  paidAt: string | null;
  transferRecordedAt: string | null;
  carryIn: number;
  carryOut: number;
  differencePeriod: string | null;
  differenceSources: { period: string; amount: number }[];
}
export interface Page<T> {
  list: T[];
  total: number;
  waitingCount?: number;
  acceptedCount?: number;
  runnerActiveCount?: number;
  runnerMaxLimit?: number;
  latestActiveOrder?: {
    id: string;
    stationName: string;
    buildingName: string;
    status: ParcelStatus;
    pickupBy?: string | null;
    acceptedAt?: string | null;
  } | null;
  userBuildingId?: string | null;
  userBuildingName?: string;
}

const enc = encodeURIComponent;
const qs = (p: Record<string, string | number | boolean | undefined>) => {
  const parts = Object.entries(p)
    .filter(([, v]) => v !== "" && v !== undefined && v !== null)
    .map(([k, v]) => `${k}=${enc(String(v))}`);
  return parts.length ? "?" + parts.join("&") : "";
};

export const parcelApi = {
  entry: (silent = false) => request<Entry>("/parcel/entry", { silent }),
  syncGzh: (code?: string, force = false, silent = false) =>
    request<{ gzhBound: boolean; gzhQrcodeUrl: string; hasUnionId: boolean }>("/parcel/gzh/sync", {
      method: "POST",
      data: { ...(code ? { code } : {}), force },
      silent,
    }),
  quote: (data: QuoteInput) => request<ParcelQuote>("/parcel/quote", { method: "POST", data }),
  create: (data: object) => request<ParcelOrder>("/parcel/orders", { method: "POST", data }),
  order: (id: string, silent = false) => request<ParcelOrder>(`/parcel/orders/${enc(id)}`, { silent }),
  orders: (
    role: ParcelRole,
    page = 1,
    active = false,
    silent = false,
    statusOrFilter?: string | { status?: string; urgent?: string; mode?: string },
  ) => {
    const extra =
      typeof statusOrFilter === "string"
        ? { status: statusOrFilter }
        : statusOrFilter || {};
    return request<Page<ParcelOrder>>(
      "/parcel/orders" + qs({ role, page, active: active ? "true" : undefined, ...extra }),
      { silent },
    );
  },
  hall: (page = 1, filter: Record<string, string | undefined> = {}, opts: { pageSize?: number; silent?: boolean } = {}) =>
    request<Page<ParcelOrder>>("/parcel/hall" + qs({ page, pageSize: opts.pageSize, ...filter }), { silent: opts.silent }),
  agree: () => request("/parcel/runner/agree", { method: "POST" }),
  pay: (id: string) => request<{ payment?: WechatPayParams; paid?: boolean }>(`/parcel/orders/${enc(id)}/pay`, { method: "POST" }),
  paySurcharge: (id: string) => request<{ payment?: WechatPayParams; paid?: boolean }>(`/parcel/orders/${enc(id)}/pay-surcharge`, { method: "POST" }),
  act: (id: string, action: OrderAction, data?: object) =>
    request<ParcelOrder>(`/parcel/orders/${enc(id)}/${action}`, { method: "POST", data }),
  coupons: (silent = false) => request<{ available: ParcelCoupon[]; owned: ParcelCoupon[] }>("/parcel/coupons", { silent }),
  claim: (id: string) => request(`/parcel/coupons/${enc(id)}/claim`, { method: "POST" }),
  earnings: (page = 1) =>
    request<{ summary?: ParcelEarningSummary; list: ParcelEarning[]; total: number }>(
      "/parcel/earnings" + qs({ page }),
    ),
  earningBills: (page = 1) =>
    request<{ summary?: ParcelEarningSummary; list: ParcelEarningBill[]; total: number }>(
      "/parcel/earnings" + qs({ page, view: "bills" }),
    ),
};
