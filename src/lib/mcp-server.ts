import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { getAuthenticatedOnTime2UserId, requestOnTime2 } from "@/lib/account-service";
import { eventHistory, performanceReport, healthReport, geofenceIntelligence, maintenanceOverview, fleetAlerts, resolveLocation } from "@/lib/intelligence-reports";
import { oauthAuthorizationChallenge } from "@/lib/oauth-service";

type JsonObject = Record<string, unknown>;
type DeviceRecord = JsonObject & {
  id?: string | number;
  name?: string | null;
  nickname?: string | null;
  imei?: string | null;
  lastFixTime?: string | null;
  lastUpdate?: string | null;
  status?: number | string | null;
  onlineStatus?: number | string | null;
};

type DevicePage = {
  count: number;
  pageNumber: number;
  pageSize: number;
  devices: DeviceRecord[];
};

const STATUS_LABELS: Record<number, { name: string; labelFa: string }> = {
  1: { name: "EngineOff", labelFa: "موتور خاموش" },
  2: { name: "EngineOnStopped", labelFa: "موتور روشن، خودرو متوقف" },
  3: { name: "EngineOnMoving", labelFa: "در حال حرکت" },
  4: { name: "Disconnected", labelFa: "قطع ارتباط" }
};

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function statusCode(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}

function statusInfo(value: unknown) {
  const code = statusCode(value);
  const known = code === null ? undefined : STATUS_LABELS[code];
  return {
    code: value ?? null,
    name: known?.name ?? "Unknown",
    labelFa: known?.labelFa ?? "وضعیت نامشخص"
  };
}

function normalizeDevice(device: DeviceRecord) {
  const state = statusInfo(device.status);
  return {
    id: device.id ?? null,
    name: device.name ?? null,
    nickname: device.nickname ?? null,
    imei: device.imei ?? null,
    lastFixTime: device.lastFixTime ?? null,
    lastUpdate: device.lastUpdate ?? null,
    status: state,
    onlineStatus: device.onlineStatus ?? null
  };
}

function jsonResult(value: JsonObject) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value
  };
}

function authenticationRequiredResult() {
  return {
    content: [{
      type: "text" as const,
      text: "برای مشاهده اطلاعات ناوگان، ابتدا اتصال حساب OnTime2 خود را در Farzam Intelligence تأیید کنید."
    }],
    isError: true,
    _meta: {
      "mcp/www_authenticate": [oauthAuthorizationChallenge()]
    }
  };
}

const protectedToolMeta = {
  securitySchemes: [{ type: "oauth2", scopes: ["fleet.read"] }]
} as const;

function errorResult(error: unknown) {
  const message = error instanceof Error
    ? error.message
    : "در اجرای درخواست ناوگان خطای غیرمنتظره رخ داد.";
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true
  };
}

async function fetchDevicePage(
  accountId: string,
  pageNumber = 1,
  pageSize = 100
): Promise<DevicePage> {
  const safePage = Math.max(1, Math.min(1000, Math.floor(pageNumber)));
  const safeSize = Math.max(1, Math.min(100, Math.floor(pageSize)));
  const response = await requestOnTime2(
    accountId,
    `/v1/Devices?pageNumber=${safePage}&pageSize=${safeSize}`
  );

  const payload = await response.json().catch(() => null) as JsonObject | null;
  if (!response.ok) {
    throw new Error(`OnTime2 فهرست دستگاه‌ها را برنگرداند (HTTP ${response.status}).`);
  }

  const rows = Array.isArray(payload?.devices)
    ? payload.devices.filter(isObject) as DeviceRecord[]
    : [];
  const count = typeof payload?.count === "number"
    ? payload.count
    : rows.length;

  return {
    count,
    pageNumber: safePage,
    pageSize: safeSize,
    devices: rows
  };
}

async function fetchAllDevices(accountId: string) {
  const first = await fetchDevicePage(accountId, 1, 100);
  const devices = [...first.devices];
  const pages = Math.min(10, Math.ceil(first.count / 100));

  for (let page = 2; page <= pages; page += 1) {
    const next = await fetchDevicePage(accountId, page, 100);
    devices.push(...next.devices);
    if (next.devices.length === 0) break;
  }

  return {
    count: first.count,
    fetchedCount: devices.length,
    truncated: devices.length < first.count,
    devices
  };
}

function normalizeDashboardDetail(value: unknown): JsonObject | null {
  if (!isObject(value)) return null;

  // Return operational fields only. Never expose account contact details,
  // SIM numbers, driver avatars, or other unnecessary personal identifiers.
  const allowedFields = [
    "id",
    "name",
    "nickname",
    "carModel",
    "carPlate",
    "timezoneAttribute",
    "modelName",
    "isActive",
    "lastFixTime",
    "lastUpdate",
    "firstFixTime",
    "expiresAt",
    "lastSuccessfulConfigurationAt",
    "hasValidPlan",
    "lastPlanType",
    "isEnabled",
    "status",
    "onlineStatus",
    "speedLimit",
    "fuelConsumption",
    "fuelConsumptionType"
  ] as const;

  const normalized: JsonObject = {};
  for (const field of allowedFields) {
    if (value[field] !== undefined) normalized[field] = value[field];
  }
  return normalized;
}

async function fetchDeviceDashboard(accountId: string, deviceId: string) {
  const response = await requestOnTime2(
    accountId,
    `/v1/Dashboards/Device/${encodeURIComponent(deviceId)}`
  );
  const payload = await response.json().catch(() => null) as JsonObject | null;

  if (!response.ok) {
    throw new Error(`دریافت داشبورد دستگاه از OnTime2 ناموفق بود (HTTP ${response.status}).`);
  }

  return {
    deviceId,
    deviceDetail: normalizeDashboardDetail(payload?.deviceDetail),
    lastPosition: payload?.lastPosition ?? null
  };
}

function displayName(device: DeviceRecord) {
  return device.nickname || device.name || String(device.id ?? "بدون شناسه");
}


const historyInput = {
  deviceId: z.union([z.number().int().positive().max(2147483647), z.string().regex(/^[1-9][0-9]{0,9}$/)]),
  from: z.string().datetime({ offset: true }).describe("Start, ISO 8601 with timezone"),
  to: z.string().datetime({ offset: true }).describe("End, ISO 8601 with timezone"),
  offset: z.number().int().min(0).max(1000000).optional().describe("Zero-based offset into returned report, not upstream API page"),
  limit: z.number().int().min(1).max(500).optional().describe("Default 100; use nextOffset to continue.")
};
type HistoryInput = { deviceId: string | number; from: string; to: string; offset?: number; limit?: number };
type ReportKind = "Route" | "Trip" | "Stop";
const reportConfig = {
  Route: { key: "positions", maxDays: 1, time: "fixTime",
    fields: ["id", "fixTime", "latitude", "longitude", "speed", "course", "address", "attributes"] },
  Trip: { key: "trips", maxDays: 31, time: "startTime",
    fields: ["deviceId", "deviceName", "duration", "startTime", "endTime", "startLat", "startLon", "endLat", "endLon", "startAddress", "endAddress", "distance", "averageSpeed", "maxSpeed"] },
  Stop: { key: "stops", maxDays: 31, time: "startTime",
    fields: ["deviceId", "deviceName", "duration", "startTime", "endTime", "latitude", "longitude", "address"] }
} as const;

async function fetchHistoryReport(accountId: string, kind: ReportKind, input: HistoryInput) {
  const config = reportConfig[kind];
  const deviceId = Number(input.deviceId);
  const fromMs = Date.parse(input.from), toMs = Date.parse(input.to);
  if (!Number.isInteger(deviceId) || deviceId < 1 || deviceId > 2147483647) throw new Error("Invalid deviceId.");
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) throw new Error("Invalid date range; from must precede to.");
  if (toMs - fromMs > config.maxDays * 86400000) throw new Error("Interval exceeds " + config.maxDays + " day(s); split into smaller time windows.");
  const from = new Date(fromMs).toISOString(), to = new Date(toMs).toISOString();
  const query = new URLSearchParams({ deviceId: String(deviceId), from, to, getExcel: "false" });
  if (kind === "Route") {
    query.set("filterLongDistances", "false");
    query.set("reduceZeroSpeeds", "false");
    query.set("includePower", "true");
  }
  // Existing authenticated account transport; OnTime2 enforces report permissions.
  const response = await requestOnTime2(accountId, "/v1/Reports/" + kind + "?" + query.toString(), { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("OnTime2 " + kind + " report failed (HTTP " + response.status + "). Check device access, report permission and date range.");
  const payload: unknown = await response.json().catch(() => null);
  if (!isObject(payload) || typeof payload.count !== "number" || !Number.isInteger(payload.count) || payload.count < 0) throw new Error("Unexpected report response; no history inferred.");
  const source = payload[config.key], count = payload.count;
  if ((!Array.isArray(source) && !(source === null && count === 0)) || (Array.isArray(source) && !source.every(isObject))) throw new Error("Unexpected report records; no history inferred.");
  const records = (Array.isArray(source) ? source : []) as JsonObject[];
  if (records.some(row => row.deviceId != null && String(row.deviceId) !== String(deviceId))) throw new Error("Unexpected device identifier in report; data not returned.");
  const sorted = [...records].sort((a,b) => {
    const ta=Date.parse(String(a[config.time] ?? "")), tb=Date.parse(String(b[config.time] ?? ""));
    return (Number.isFinite(ta) ? ta : Infinity) - (Number.isFinite(tb) ? tb : Infinity) || 0;
  });
  const offset=input.offset ?? 0, limit=input.limit ?? 100;
  const page=sorted.slice(offset,offset+limit).map(row=>{
    const safe: JsonObject={};
    for (const key of config.fields) if (row[key] !== undefined) safe[key]=row[key];
    if (kind === "Route" && isObject(safe.attributes)) {
      const attributes=safe.attributes;
      safe.attributes=Object.fromEntries(["ignition","motion","power","adc1"].filter(key=>key in attributes).map(key=>[key,attributes[key]]));
    }
    return safe;
  });
  const nextOffset=offset+page.length<sorted.length ? offset+page.length : null;
  return { deviceId,from,to,source:"/v1/Reports/"+kind,
    upstreamCount:count,availableRecords:sorted.length,countMismatch:count!==sorted.length,
    returnedRecords:page.length,offset,limit,nextOffset,
    truncated:offset>0||nextOffset!==null||count!==sorted.length,
    units:kind==="Route"?{speed:"raw OnTime2 value; unit not specified in route schema",course:"raw OnTime2 value"}:kind==="Trip"?{duration:"milliseconds",distance:"meters",averageSpeed:"knots",maxSpeed:"raw OnTime2 value"}:{duration:"milliseconds",totalDuration:"milliseconds"},
    ...(kind==="Stop"&&typeof payload.totalDuration==="number"?{totalDuration:payload.totalDuration}:{}),
    [config.key]:page,generatedAt:new Date().toISOString()
  };
}

export function createFleetMcpServer(accountId: string | null) {
  const server = new McpServer({
    name: "fleet-intelligence",
    version: "1.1.0"
  });

  server.registerTool(
    "get_fleet_overview",
    {
      title: "Fleet overview",
      description: "گزارش زنده و خلاصه ناوگان متصل به حساب OnTime2 را می‌دهد؛ تعداد کل، تعداد دریافت‌شده و تفکیک وضعیت‌های تأییدشده را برمی‌گرداند.",
      _meta: protectedToolMeta,
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    async () => {
      if (!accountId) return authenticationRequiredResult();
      try {
        const fleet = await fetchAllDevices(accountId);
        const counts = {
          moving: 0,
          engineOnStopped: 0,
          engineOff: 0,
          disconnected: 0,
          other: 0
        };

        for (const device of fleet.devices) {
          const code = statusCode(device.status);
          if (code === 1) counts.engineOff += 1;
          else if (code === 2) counts.engineOnStopped += 1;
          else if (code === 3) counts.moving += 1;
          else if (code === 4) counts.disconnected += 1;
          else counts.other += 1;
        }

        return jsonResult({
          totalDevices: fleet.count,
          fetchedDevices: fleet.fetchedCount,
          truncated: fleet.truncated,
          statusCounts: counts,
          statusDefinitions: {
            1: "EngineOff / موتور خاموش",
            2: "EngineOnStopped / موتور روشن، خودرو متوقف",
            3: "EngineOnMoving / در حال حرکت",
            4: "Disconnected / قطع ارتباط"
          },
          devices: fleet.devices.map(normalizeDevice),
          generatedAt: new Date().toISOString()
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "list_devices",
    {
      title: "List fleet devices",
      description: "فهرست دستگاه‌های حساب متصل را با صفحه‌بندی برمی‌گرداند. هر ردیف شامل شناسه، نام، نام مستعار، IMEI، آخرین Fix و وضعیت است.",
      inputSchema: z.object({
        pageNumber: z.number().int().min(1).max(1000).optional(),
        pageSize: z.number().int().min(1).max(100).optional()
      }),
      _meta: protectedToolMeta,
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    async ({ pageNumber, pageSize }) => {
      if (!accountId) return authenticationRequiredResult();
      try {
        const page = await fetchDevicePage(accountId, pageNumber ?? 1, pageSize ?? 100);
        return jsonResult({
          count: page.count,
          pageNumber: page.pageNumber,
          pageSize: page.pageSize,
          devices: page.devices.map(normalizeDevice)
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "search_devices",
    {
      title: "Search devices",
      description: "جست‌وجوی دستگاه در ناوگان بر اساس شناسه، نام، نام مستعار یا IMEI؛ جست‌وجو روی فهرست واقعی OnTime2 انجام می‌شود.",
      inputSchema: z.object({
        query: z.string().trim().min(1).max(128),
        limit: z.number().int().min(1).max(100).optional()
      }),
      _meta: protectedToolMeta,
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    async ({ query, limit }) => {
      if (!accountId) return authenticationRequiredResult();
      try {
        const fleet = await fetchAllDevices(accountId);
        const needle = query.toLocaleLowerCase();
        const matches = fleet.devices.filter((device) =>
          [device.id, device.name, device.nickname, device.imei]
            .some((value) => String(value ?? "").toLocaleLowerCase().includes(needle))
        );
        return jsonResult({
          query,
          totalMatches: matches.length,
          truncated: fleet.truncated,
          devices: matches.slice(0, limit ?? 50).map(normalizeDevice)
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_device_status",
    {
      title: "Get device status",
      description: "وضعیت فعلی یک دستگاه را از فهرست زنده OnTime2 پیدا می‌کند. شناسه دستگاه را وارد کنید.",
      inputSchema: z.object({
        deviceId: z.union([z.string().trim().min(1).max(128), z.number().int()])
      }),
      _meta: protectedToolMeta,
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    async ({ deviceId }) => {
      if (!accountId) return authenticationRequiredResult();
      try {
        const fleet = await fetchAllDevices(accountId);
        const device = fleet.devices.find((item) => String(item.id) === String(deviceId));
        if (!device) return errorResult(new Error("دستگاهی با این شناسه در فهرست حساب پیدا نشد."));
        return jsonResult({
          device: normalizeDevice(device),
          fleetCount: fleet.count,
          fetchedCount: fleet.fetchedCount
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  server.registerTool(
    "get_device_location",
    {
      title: "Get device last position",
      description: "آخرین موقعیت و جزئیات عملیاتی دستگاه را از endpoint تأییدشده OnTime2 دریافت می‌کند. اطلاعات تماس مالک، شماره سیم‌کارت و شناسه‌های غیرضروری حذف می‌شوند؛ خروجی lastPosition شامل فیلدهای واقعی API مانند زمان Fix، اعتبار موقعیت، مختصات و سرعت است.",
      inputSchema: z.object({
        deviceId: z.union([z.string().trim().min(1).max(128), z.number().int()])
      }),
      _meta: protectedToolMeta,
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    async ({ deviceId }) => {
      if (!accountId) return authenticationRequiredResult();
      try {
        return jsonResult(await fetchDeviceDashboard(accountId, String(deviceId)));
      } catch (error) {
        return errorResult(error);
      }
    }
  );

  const statusTools = [
    {
      name: "get_engine_on_stopped_devices",
      title: "Get engine-on stopped devices",
      description: "دستگاه‌هایی را که وضعیت EngineOnStopped با کد 2 دارند برمی‌گرداند؛ موتور روشن است اما حرکت ثبت نشده است.",
      code: 2
    },
    {
      name: "get_moving_devices",
      title: "Get moving devices",
      description: "دستگاه‌هایی را که وضعیت تأییدشده EngineOnMoving با کد 3 دارند برمی‌گرداند.",
      code: 3
    },
    {
      name: "get_engine_off_devices",
      title: "Get engine-off devices",
      description: "دستگاه‌هایی را که وضعیت تأییدشده EngineOff با کد 1 دارند برمی‌گرداند.",
      code: 1
    },
    {
      name: "get_disconnected_devices",
      title: "Get disconnected devices",
      description: "دستگاه‌هایی را که وضعیت تأییدشده Disconnected با کد 4 دارند برمی‌گرداند.",
      code: 4
    }
  ] as const;

  for (const item of statusTools) {
    server.registerTool(
      item.name,
      {
        title: item.title,
        description: item.description,
        _meta: protectedToolMeta,
      annotations: { readOnlyHint: true, openWorldHint: true }
      },
      async () => {
        if (!accountId) return authenticationRequiredResult();
        try {
          const fleet = await fetchAllDevices(accountId);
          const matches = fleet.devices.filter((device) => statusCode(device.status) === item.code);
          return jsonResult({
            status: STATUS_LABELS[item.code],
            count: matches.length,
            totalDevices: fleet.count,
            devices: matches.map(normalizeDevice)
          });
        } catch (error) {
          return errorResult(error);
        }
      }
    );
  }

  server.registerTool(
    "get_devices_needing_attention",
    {
      title: "Find devices needing attention",
      description: "دستگاه‌های قطع‌ارتباط یا دارای آخرین Fix قدیمی را پیدا می‌کند. آستانه قدیمی بودن را بر حسب ساعت مشخص کنید؛ مقدار پیش‌فرض 24 ساعت است.",
      inputSchema: z.object({
        staleAfterHours: z.number().int().min(1).max(720).optional()
      }),
      _meta: protectedToolMeta,
      annotations: { readOnlyHint: true, openWorldHint: true }
    },
    async ({ staleAfterHours }) => {
      if (!accountId) return authenticationRequiredResult();
      try {
        const thresholdHours = staleAfterHours ?? 24;
        const fleet = await fetchAllDevices(accountId);
        const now = Date.now();
        const attention = fleet.devices.flatMap((device) => {
          const reasons: string[] = [];
          if (statusCode(device.status) === 4) reasons.push("disconnected");

          if (!device.lastFixTime) {
            reasons.push("missing_last_fix_time");
          } else {
            const fixTime = new Date(device.lastFixTime).getTime();
            if (Number.isFinite(fixTime) && now - fixTime > thresholdHours * 60 * 60 * 1000) {
              reasons.push("stale_last_fix");
            }
          }

          return reasons.length
            ? [{ device: normalizeDevice(device), displayName: displayName(device), reasons }]
            : [];
        });

        return jsonResult({
          thresholdHours,
          count: attention.length,
          totalDevices: fleet.count,
          devices: attention,
          generatedAt: new Date().toISOString()
        });
      } catch (error) {
        return errorResult(error);
      }
    }
  );


  const historyTools = [
    { name:"get_device_route_history",kind:"Route",title:"Device GPS route history",description:"نقاط واقعی GPS در بازه حداکثر ۲۴ ساعت: مختصات، زمان Fix، سرعت خام، جهت، آدرس و وضعیت حرکت/سوئیچ/برق در صورت وجود. برای تکمیل نقاط از nextOffset استفاده کن و بازه طولانی را تقسیم کن." },
    { name:"get_device_trip_history",kind:"Trip",title:"Device trip history",description:"سفرهای گزارش‌شده در بازه حداکثر ۳۱ روز: زمان شروع/پایان، مختصات و آدرس ابتدا/انتها، مسافت، مدت و سرعت. برای تکمیل گزارش از nextOffset استفاده کن." },
    { name:"get_device_stop_history",kind:"Stop",title:"Device stop history",description:"توقف‌های گزارش‌شده در بازه حداکثر ۳۱ روز: زمان شروع/پایان، مدت، مختصات و آدرس. برای تکمیل گزارش از nextOffset استفاده کن." }
  ] as const;
  for (const tool of historyTools) {
    server.registerTool(tool.name,{
      title:tool.title,description:tool.description,inputSchema:z.object(historyInput),
      _meta:protectedToolMeta,annotations:{readOnlyHint:true,openWorldHint:true}
    },async (input)=>{
      if (!accountId) return authenticationRequiredResult();
      try { return jsonResult(await fetchHistoryReport(accountId,tool.kind,input)); }
      catch(error) { return errorResult(error); }
    });
  }


  // Version 1.1: small, mode-based tools, shared per-account transport, no write operations.
  const reportId = z.union([z.number().int().positive().max(2147483647), z.string().regex(/^[1-9][0-9]{0,9}$/)]);
  const dates = {
    from: z.string().datetime({offset:true}).describe("Start ISO 8601 with timezone"),
    to: z.string().datetime({offset:true}).describe("End ISO 8601 with timezone")
  };
  const optionalDates = {from:dates.from.optional(),to:dates.to.optional()};
  const upstreamPage = {
    pageNumber:z.number().int().min(1).max(10000).optional(),
    pageSize:z.number().int().min(1).max(100).optional()
  };
  const outputPage = {
    offset:z.number().int().min(0).max(1000000).optional(),
    limit:z.number().int().min(1).max(100).optional()
  };
  const protectedConfig = {_meta:protectedToolMeta,annotations:{readOnlyHint:true,openWorldHint:true}};
  server.registerTool("get_device_event_history",{
    title:"Device events and command history",
    description:"تاریخچه رویدادهای واقعی و فرمان‌های ثبت‌شده یک دستگاه، حداکثر ۳۱ روز. kind=event یا command؛ فرمان ارسال نمی‌کند. types فقط برای event، صفحه بعد با nextPageNumber. داده‌های حساس فرمان حذف می‌شوند.",
    inputSchema:z.object({deviceId:reportId,...dates,...upstreamPage,kind:z.enum(["event","command"]).optional(),types:z.array(z.string().trim().min(1).max(64)).max(20).optional()}),
    ...protectedConfig
  },async(input)=>{
    if(!accountId)return authenticationRequiredResult();
    try{return jsonResult(await eventHistory(requestOnTime2,accountId,input));}catch(error){return errorResult(error);}
  });
  server.registerTool("get_device_performance_report",{
    title:"Device performance report",
    description:"عملکرد دستگاه: daily (پیش‌فرض، خلاصه روزانه) یا summary (کل بازه تا ۳۱ روز)، یا today (داشبورد روزانه بدون تاریخ). مسافت، زمان موتور و حرکت، توقف، درجا کار کردن و سوخت گزارش‌شده در صورت وجود؛ واحدها در خروجی. رکورد روز خالی لزوماً به معنی عدم فعالیت نیست.",
    inputSchema:z.object({deviceId:reportId,mode:z.enum(["daily","summary","today"]).optional(),...optionalDates,...outputPage}),
    ...protectedConfig
  },async(input)=>{
    if(!accountId)return authenticationRequiredResult();
    try{return jsonResult(await performanceReport(requestOnTime2,accountId,input));}catch(error){return errorResult(error);}
  });
  server.registerTool("get_device_health_report",{
    title:"Device power and telemetry health",
    description:"گزارش سلامت مبتنی بر داده واقعی: hourly (پیش‌فرض، میانگین ساعتی ولتاژ و سرعت تا ۲۴ ساعت)، یا attribute (power/speed/temp تا ۷ روز). تشخیص علت خرابی قطعی نیست؛ واحد خام در صورت نامشخص بودن مشخص می‌شود.",
    inputSchema:z.object({deviceId:reportId,...dates,mode:z.enum(["hourly","attribute"]).optional(),attribute:z.enum(["power","speed","temp"]).optional(),...outputPage}),
    ...protectedConfig
  },async(input)=>{
    if(!accountId)return authenticationRequiredResult();
    try{return jsonResult(await healthReport(requestOnTime2,accountId,input));}catch(error){return errorResult(error);}
  });
  server.registerTool("get_geofence_intelligence",{
    title:"Geofence and movement density reports",
    description:"mode=list فهرست محدوده‌های مجاز حساب، summary خلاصه داخل/خارج محدوده برای یک دستگاه تا ۳۱ روز، heatmap تراکم نقاط ثبت‌شده یک دستگاه تا ۷ روز (نه تعداد مراجعه). در summary و heatmap شناسه دستگاه و تاریخ الزامی‌اند. بدون تغییر محدوده.",
    inputSchema:z.object({mode:z.enum(["list","summary","heatmap"]).optional(),deviceId:reportId.optional(),geofenceId:z.number().int().positive().max(2147483647).optional(),...optionalDates,...upstreamPage,...outputPage}),
    ...protectedConfig
  },async(input)=>{
    if(!accountId)return authenticationRequiredResult();
    try{return jsonResult(await geofenceIntelligence(requestOnTime2,accountId,input));}catch(error){return errorResult(error);}
  });
  server.registerTool("get_maintenance_overview",{
    title:"Maintenance due and service logs",
    description:"mode=due سرویس‌های تعریف‌شده و باقی‌مانده زمان/مسافت، یا logs سوابق سرویس در بازه تا ۳۱ روز. deviceId اختیاری؛ وضعیت موعد فقط طبق داده باقی‌مانده API. ثبت یا حذف سرویس انجام نمی‌شود.",
    inputSchema:z.object({deviceId:reportId.optional(),mode:z.enum(["due","logs"]).optional(),maintenanceId:z.number().int().positive().max(2147483647).optional(),...optionalDates,...upstreamPage,...outputPage}),
    ...protectedConfig
  },async(input)=>{
    if(!accountId)return authenticationRequiredResult();
    try{return jsonResult(await maintenanceOverview(requestOnTime2,accountId,input));}catch(error){return errorResult(error);}
  });
  server.registerTool("get_fleet_alerts",{
    title:"Fleet account alerts",
    description:"اعلان‌های حساب متصل: all، alarms، maintenance یا system. صفحه‌بندی؛ شناسه کاربر از لاگین معتبر حساب تعیین می‌شود و قابل ارسال از مدل نیست. تعداد کل در Swagger مشخص نشده است.",
    inputSchema:z.object({category:z.enum(["all","alarms","maintenance","system"]).optional(),...upstreamPage}),
    ...protectedConfig
  },async(input)=>{
    if(!accountId)return authenticationRequiredResult();
    try{return jsonResult(await fleetAlerts(requestOnTime2,accountId,await getAuthenticatedOnTime2UserId(accountId),input));}catch(error){return errorResult(error);}
  });
  server.registerTool("resolve_location",{
    title:"Resolve coordinates to address",
    description:"تبدیل عرض و طول جغرافیایی به آدرس از OnTime2؛ مختصات واقعی GPS وارد کنید. اگر API آدرس ندهد حدس زده نمی‌شود.",
    inputSchema:z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}),
    ...protectedConfig
  },async(input)=>{
    if(!accountId)return authenticationRequiredResult();
    try{return jsonResult(await resolveLocation(requestOnTime2,accountId,input));}catch(error){return errorResult(error);}
  });

  server.registerPrompt(
    "fleet-operations-briefing",
    {
      title: "Fleet operations briefing",
      description: "یک گزارش مدیریتی کوتاه از وضعیت ناوگان تهیه می‌کند و موارد نیازمند پیگیری را برجسته می‌کند."
    },
    () => ({
      messages: [{
        role: "user",
        content: {
          type: "text",
          text: "با استفاده از ابزارهای زنده Fleet Intelligence، ابتدا get_fleet_overview و get_devices_needing_attention را اجرا کن. سپس یک گزارش فارسی کوتاه و دقیق شامل وضعیت کلی، خودروهای در حال حرکت، قطع‌ارتباط‌ها، دستگاه‌های دارای Fix قدیمی و اقدامات پیشنهادی تهیه کن. هیچ داده‌ای را حدس نزن؛ اگر فیلدی در API موجود نیست صریحاً بگو."
        }
      }]
    })
  );

  return server;
}
