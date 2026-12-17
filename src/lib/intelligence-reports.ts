// Read-only OnTime2 report adapters. Keep transport injectable for fixture tests.
type Obj = Record<string, unknown>;
export type ReportRequest = (accountId: string, path: string, init?: RequestInit) => Promise<Response>;
type DateRange = { from?: string; to?: string };
type Device = { deviceId?: string | number };
type Page = { pageNumber?: number; pageSize?: number };
type LocalPage = { offset?: number; limit?: number };
type Query = Record<string, string | number | boolean | undefined>;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const DAY = 86400000;

const obj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
function integer(v: unknown, min: number, max: number, label: string): number {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  if (!finite(n) || !Number.isInteger(n) || n < min || n > max) throw new Error("Invalid " + label);
  return n;
}
function id(v: unknown) { return integer(v, 1, 2147483647, "device or resource ID"); }
function range(input: DateRange, maxDays: number) {
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
  if (!input.from || !input.to || !iso.test(input.from) || !iso.test(input.to)) throw new Error("Provide from and to as ISO 8601 timestamps with timezone.");
  const a = Date.parse(input.from), b = Date.parse(input.to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || b-a > maxDays*DAY) throw new Error("Invalid date range or range exceeds " + maxDays + " day(s).");
  return { from: new Date(a).toISOString(), to: new Date(b).toISOString() };
}
function page(input: Page) {
  return {pageNumber: integer(input.pageNumber ?? 1,1,10000,"pageNumber"), pageSize: integer(input.pageSize ?? 50,1,100,"pageSize")};
}
function localPage(input: LocalPage) {
  return {offset: integer(input.offset ?? 0,0,1000000,"offset"), limit: integer(input.limit ?? 50,1,100,"limit")};
}
function query(path: string, params: Query = {}, arrays: Record<string, readonly (string|number)[]> = {}) {
  const q = new URLSearchParams();
  for (const [k,v] of Object.entries(params)) if (v !== undefined) q.set(k,String(v));
  for (const [k,values] of Object.entries(arrays)) for (const v of values) q.append(k,String(v));
  return path+(q.size ? "?"+q.toString() : "");
}
async function boundedBody(res: Response): Promise<string> {
  const n = Number(res.headers.get("content-length") || "0");
  if (n > MAX_BODY_BYTES) { await res.body?.cancel().catch(()=>{}); throw new Error("Report is too large; request a shorter range."); }
  if (!res.body) return "";
  const reader = res.body.getReader(), decoder = new TextDecoder();
  let total=0, text="";
  try {
    for (;;) {
      const {value,done}=await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) { await reader.cancel(); throw new Error("Report is too large; request a shorter range."); }
      text += decoder.decode(value,{stream:true});
    }
    return text+decoder.decode();
  } finally { reader.releaseLock(); }
}
async function read(request: ReportRequest, accountId: string, path: string, params: Query = {}, arrays: Record<string, readonly (string|number)[]> = {}, allowText=false): Promise<unknown> {
  const res = await request(accountId,query(path,params,arrays),{method:"GET",headers:{Accept:allowText?"application/json, text/plain":"application/json"}});
  if (!res.ok) throw new Error(path+" failed (HTTP "+res.status+"). Check OnTime2 permissions and range.");
  if (res.status===204) return null;
  const raw=await boundedBody(res);
  try { return JSON.parse(raw) as unknown; }
  catch {
    if (allowText && raw.trim() && !/^\s*</.test(raw) && (res.headers.get("content-type")||"").includes("text/plain")) return raw.trim();
    throw new Error(path+" returned an unexpected response; no data inferred.");
  }
}
// Return scalar allowlisted fields only. Unknown nested attributes, credentials and free-form payloads are not forwarded.
function pick(row: Obj, fields: readonly string[]): Obj {
  const out: Obj={};
  for (const k of fields) {
    const v=row[k];
    if (v===null || typeof v==="boolean" || finite(v)) out[k]=v;
    else if (typeof v==="string") out[k]=v.slice(0,1000);
  }
  return out;
}
function object(v: unknown, label: string): Obj {
  if (!obj(v)) throw new Error("Unexpected "+label+" response; no data inferred.");
  return v;
}
function rows(v: unknown, label: string): Obj[] {
  if (!Array.isArray(v) || !v.every(obj)) throw new Error("Unexpected "+label+" records; no data inferred.");
  return v;
}
function counted(v: unknown, key: string) {
  const o=object(v,key), count=integer(o.count,0,Number.MAX_SAFE_INTEGER,"upstream count");
  return {count, items:o[key]===null&&count===0?[]:rows(o[key],key)};
}
function ensureDevice(items: Obj[], deviceId: number) {
  if(items.some(r=>r.deviceId!=null && String(r.deviceId)!==String(deviceId))) throw new Error("Unexpected device identifier; report withheld.");
}
function sliced(items: Obj[], input: LocalPage, fields: readonly string[], transform?: (row:Obj)=>Obj) {
  const {offset,limit}=localPage(input), data=items.slice(offset,offset+limit).map(r=>transform?transform(r):pick(r,fields));
  return {availableRecords:items.length,offset,limit,returnedRecords:data.length,nextOffset:offset+data.length<items.length?offset+data.length:null,records:data};
}
function envelope(source:string, details:Obj) { return {source, ...details, generatedAt:new Date().toISOString()}; }
const EVENT_FIELDS=["id","type","eventTime","deviceId","deviceName","geofenceId","geofenceName","positionId","latitude","longitude"] as const;
function event(row:Obj) {
  const safe=pick(row,EVENT_FIELDS);
  if(obj(row.attributes) && typeof row.attributes.alarm==="string") safe.alarm=row.attributes.alarm.slice(0,200);
  return safe;
}
const SUMMARY_FIELDS=["deviceId","deviceName","startTime","endTime","engineHours","totalStopsDuration","totalStops","totalMovementDuration","idleTime","totalFuelConsumption","fuelConsumptionType","positionCount","firstIgnitionOnTime","lastIgnitionOffTime","distance","averageSpeed","maxSpeed"] as const;
const SUMMARY_UNITS={distance:"m",engineHours:"ms",totalStopsDuration:"ms",totalMovementDuration:"ms",idleTime:"ms",averageSpeed:"knots",totalFuelConsumption:"L (source report; not verified measured fuel)",maxSpeed:"raw; unit not specified in schema",fuelConsumptionType:{"0":"L/100km","1":"L/hour"}};
function summary(row:Obj) {
  const out=pick(row,SUMMARY_FIELDS);
  if(finite(row.distance)) out.distanceKm=row.distance/1000;
  if(finite(row.averageSpeed)) out.averageSpeedKmh=row.averageSpeed*1.852;
  return out;
}
export async function eventHistory(request:ReportRequest, accountId:string, input:Device&DateRange&Page&{kind?:"event"|"command";types?:string[]}) {
  const deviceId=id(input.deviceId), dates=range(input,31), p=page(input), kind=input.kind??"event";
  if(kind!=="event"&&kind!=="command") throw new Error("Invalid event kind");
  if(kind==="command"&&input.types?.length) throw new Error("types is only supported for event history.");
  if(input.types && (input.types.length>20 || input.types.some(t=>typeof t!=="string"||!t.trim()||t.length>64))) throw new Error("Invalid event types");
  const source=kind==="command"?"/v1/Reports/Command":"/v1/Reports/Event";
  const result=counted(await read(request,accountId,source,{deviceId,...dates,...p,getExcel:false},kind==="event"&&input.types?.length?{types:input.types}:{}),"events");
  ensureDevice(result.items,deviceId);
  const items=result.items.slice(0,p.pageSize);
  return envelope(source,{deviceId,...dates,kind,...p,upstreamCount:result.count,returnedRecords:items.length,nextPageNumber:items.length>0&&p.pageNumber*p.pageSize<result.count?p.pageNumber+1:null,unexpectedPageSize:result.items.length>p.pageSize,events:items.map(event)});
}
export async function performanceReport(request:ReportRequest,accountId:string,input:Device&DateRange&LocalPage&{mode?:"summary"|"daily"|"today"}) {
  const deviceId=id(input.deviceId), mode=input.mode??"daily";
  if(mode==="today") {
    const source="/v1/Dashboards/Device/"+deviceId+"/DailyData";
    const row=object(await read(request,accountId,source),"daily dashboard");
    ensureDevice([row],deviceId);
    return envelope(source,{deviceId,mode,units:{distance:"m",fuelConsumption:"L (source report)",engineHours:"ms",averageSpeed:"knots",totalMovementDuration:"ms"},report:pick(row,["deviceId","distance","fuelConsumption","engineHours","fuelConsumptionType","averageSpeed","totalMovementDuration","lastUpdate","lastPositionFixTime"])});
  }
  const dates=range(input,31);
  if(mode==="summary") {
    const source="/v1/Reports/Summary";
    const raw=await read(request,accountId,source,{...dates,getExcel:false,getFast:false},{deviceIds:[deviceId]});
    // Swagger declares an object; accept an array of the same records if the service returns one.
    const all=Array.isArray(raw)?rows(raw,"summary"):[object(raw,"summary")];
    if(all.some(r=>r.deviceId==null)) throw new Error("Summary has no device ID; report withheld.");
    ensureDevice(all,deviceId);
    const data=sliced(all,input,SUMMARY_FIELDS,summary);
    return envelope(source,{deviceId,mode,...dates,units:SUMMARY_UNITS,...data});
  }
  if(mode!=="daily") throw new Error("Invalid performance mode");
  const source="/v1/Reports/DailySummary";
  const r=counted(await read(request,accountId,source,{deviceId,...dates,getExcel:false}),"dailySummaries");
  ensureDevice(r.items,deviceId);
  return envelope(source,{deviceId,mode,...dates,units:SUMMARY_UNITS,upstreamCount:r.count,countMismatch:r.count!==r.items.length,emptyDayNote:"OnTime2 may add empty daily records. No telemetry is not proof of no activity.",...sliced(r.items,input,SUMMARY_FIELDS,summary)});
}
export async function healthReport(request:ReportRequest,accountId:string,input:Device&DateRange&LocalPage&{mode?:"hourly"|"attribute";attribute?:"power"|"speed"|"temp"}) {
  const deviceId=id(input.deviceId),mode=input.mode??"hourly";
  if(mode==="hourly") {
    const source="/v1/Reports/HourlyReport",dates=range(input,1);
    const r=counted(await read(request,accountId,source,{deviceId,...dates,getExcel:false}),"hourlyReports");
    const values=r.items.map(x=>x.averageVoltage).filter(finite);
    return envelope(source,{deviceId,...dates,mode,units:{averageSpeed:"knots",averageVoltage:"raw average voltage"},upstreamCount:r.count,countMismatch:r.count!==r.items.length,voltageSummary:{samples:values.length,minHourlyAverage:values.length?Math.min(...values):null,maxHourlyAverage:values.length?Math.max(...values):null},...sliced(r.items,input,["from","to","averageSpeed","averageVoltage"])});
  }
  if(mode!=="attribute" || !input.attribute || !["power","speed","temp"].includes(input.attribute)) throw new Error("Attribute mode requires power, speed or temp.");
  const source="/v1/Reports/AttributeReport",dates=range(input,7);
  const raw=object(await read(request,accountId,source,{deviceId,...dates,attribute:input.attribute,getExcel:false}),"attribute");
  const count=integer(raw.count,0,Number.MAX_SAFE_INTEGER,"upstream count");
  if(raw.attribute!=null&&raw.attribute!==input.attribute) throw new Error("Unexpected attribute name; report withheld.");
  const dict=raw.values===null&&count===0?{}:object(raw.values,"attribute values");
  const entries=Object.entries(dict);
  // Preserve dictionary keys and scalar values; no guessed time or measurement units.
  const values=entries.map(([key,value])=>({key:key.slice(0,200),value:finite(value)||typeof value==="boolean"||value===null?value:typeof value==="string"?value.slice(0,200):null,unsupportedValue:!(finite(value)||typeof value==="boolean"||typeof value==="string"||value===null)}));
  return envelope(source,{deviceId,...dates,mode,attribute:input.attribute,upstreamCount:count,countMismatch:count!==entries.length,units:"Raw values; dictionary key format and units not defined by Swagger.",...sliced(values,input,["key","value","unsupportedValue"])});
}
export async function geofenceIntelligence(request:ReportRequest,accountId:string,input:Device&DateRange&Page&LocalPage&{mode?:"list"|"summary"|"heatmap";geofenceId?:number}) {
  const mode=input.mode??"list", deviceId=input.deviceId===undefined?undefined:id(input.deviceId);
  if(mode==="list") {
    const source="/v1/Geofences",p=page(input);
    const r=counted(await read(request,accountId,source,{deviceId,...p}),"geofences");
    const items=r.items.slice(0,p.pageSize).map(x=>{
      const safe=pick(x,["id","name","description","speedLimit","createdAt"]);
      if(obj(x.area)) {
        const area=pick(x.area,["areaType","radius"]);
        if(Array.isArray(x.area.points)) {
          area.points=x.area.points.filter(obj).slice(0,100).map(y=>pick(y,["lat","long"]));
          area.pointsTruncated=x.area.points.length>100;
        }
        safe.area=area;
      }
      return safe;
    });
    return envelope(source,{mode,deviceId:deviceId??null,...p,upstreamCount:r.count,returnedRecords:items.length,nextPageNumber:items.length>0&&p.pageNumber*p.pageSize<r.count?p.pageNumber+1:null,geofences:items});
  }
  const dates=range(input,mode==="heatmap"?7:31);
  if(mode==="summary") {
    const d=id(deviceId),source="/v1/Reports/GeofenceSummary";
    const r=counted(await read(request,accountId,source,{deviceId:d,geofenceId:input.geofenceId===undefined?undefined:id(input.geofenceId),...dates,getExcel:false}),"geofenceSummaries");
    ensureDevice(r.items,d);
    return envelope(source,{deviceId:d,mode,...dates,units:{...SUMMARY_UNITS,duration:"raw; unit not specified"},upstreamCount:r.count,countMismatch:r.count!==r.items.length,...sliced(r.items,input,[...SUMMARY_FIELDS,"geofenceName","geofenceEnterStatus","duration"])});
  }
  if(mode!=="heatmap") throw new Error("Invalid geofence mode");
  // Require a specific device for bounded and account-scoped location history.
  const d=id(deviceId),source="/v1/Reports/Heatmap";
  const r=counted(await read(request,accountId,source,dates,{deviceIds:[d]}),"heatMap");
  const ordered=[...r.items].sort((a,b)=>(finite(b.count)?b.count:0)-(finite(a.count)?a.count:0));
  return envelope(source,{deviceId:d,mode,...dates,upstreamCount:r.count,countMismatch:r.count!==r.items.length,order:"highest reported point count first; not visit count",...sliced(ordered,input,["latitude","longitude","count"])});
}
export async function maintenanceOverview(request:ReportRequest,accountId:string,input:Device&DateRange&Page&LocalPage&{mode?:"due"|"logs";maintenanceId?:number}) {
  const deviceId=input.deviceId===undefined?undefined:id(input.deviceId),mode=input.mode??"due";
  if(mode==="due") {
    const source="/v1/Maintenances",raw=rows(await read(request,accountId,source,{deviceId}),"maintenances");
    if(deviceId!==undefined) ensureDevice(raw,deviceId);
    const normalize=(r:Obj)=>{
      const s=pick(r,["id","deviceId","title","startTime","remainingDuration","remainingDistance","distance","duration"]);
      const v=[r.remainingDuration,r.remainingDistance].filter(finite);
      return {...s,reportedDue:v.some(n=>n<=0)?true:v.length?false:null};
    };
    const normalized=raw.map(normalize);
    return envelope(source,{mode,deviceId:deviceId??null,dueCount:normalized.filter(r=>r.reportedDue===true).length,unknownDueCount:normalized.filter(r=>r.reportedDue===null).length,units:{distance:"km (configured interval)",duration:"days (configured interval)",remainingDistance:"raw upstream",remainingDuration:"raw upstream"},...sliced(raw,input,[],normalize)});
  }
  if(mode!=="logs") throw new Error("Invalid maintenance mode");
  const source="/v1/Maintenances/Logs",p=page(input),dates=range(input,31);
  const items=rows(await read(request,accountId,source,{deviceId,maintenanceId:input.maintenanceId===undefined?undefined:id(input.maintenanceId),...dates,...p}),"maintenance logs");
  if(deviceId!==undefined) ensureDevice(items,deviceId);
  return envelope(source,{mode,deviceId:deviceId??null,...dates,...p,returnedRecords:Math.min(items.length,p.pageSize),nextPageNumber:items.length>=p.pageSize?p.pageNumber+1:null,countKnown:false,records:items.slice(0,p.pageSize).map(r=>pick(r,["id","deviceId","title","description","doneAt"]))});
}
export async function fleetAlerts(request:ReportRequest,accountId:string,userId:number,input:Page&{category?:"all"|"alarms"|"maintenance"|"system"}) {
  const source="/v1/Dashboards/User/"+id(userId)+"/Notifications",p=page(input),category=input.category??"all";
  if(!["all","alarms","maintenance","system"].includes(category)) throw new Error("Invalid alert category");
  const raw=await read(request,accountId,source,{...p,getAlarms:category==="all"||category==="alarms",getMaintenance:category==="all"||category==="maintenance",getSystem:category==="all"||category==="system"});
  if(raw===null) return envelope("/v1/Dashboards/User/{authenticatedUserId}/Notifications",{category,...p,noContent:true});
  const data=object(raw,"notifications");
  const out:Obj={category,...p,...pick(data,["lastSeenAt","hasUnseen"]),countKnown:false};
  for(const key of ["alarms","maintenanceNotifications","systemNotifications"]) {
    if(data[key]===null||data[key]===undefined) {out[key]=null;continue;}
    const items=rows(data[key],key);
    out[key]=items.slice(0,p.pageSize).map(r=>key==="alarms"?event(r):pick(r,["id","type","title","body","displayAt","createdAt"]));
    out[key+"Returned"]=Math.min(items.length,p.pageSize);
    out[key+"MayHaveMore"]=items.length>=p.pageSize;
  }
  return envelope("/v1/Dashboards/User/{authenticatedUserId}/Notifications",out);
}
export async function resolveLocation(request:ReportRequest,accountId:string,input:{latitude:number;longitude:number}) {
  if(!finite(input.latitude)||Math.abs(input.latitude)>90||!finite(input.longitude)||Math.abs(input.longitude)>180) throw new Error("Invalid coordinates");
  const source="/v1/App/ReverseGeocode";
  const result=await read(request,accountId,source,{latitude:input.latitude,longitude:input.longitude},{},true);
  // Swagger does not define the response schema. Accept common scalar address fields only.
  const address=typeof result==="string"?result.slice(0,1000):obj(result)?pick(result,["address","displayName","display_name","formattedAddress","formatted_address","city","state","country","road","postcode"]):null;
  if(address===null||(typeof address==="object"&&!Object.keys(address).length)) throw new Error("Reverse geocode response shape not recognized; no address inferred.");
  return envelope(source,{latitude:input.latitude,longitude:input.longitude,address,precision:"upstream result; not independently verified"});
}
