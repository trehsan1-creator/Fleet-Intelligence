const test = require("node:test");
const assert = require("node:assert/strict");
const {eventHistory,performanceReport,healthReport,geofenceIntelligence,maintenanceOverview,fleetAlerts,resolveLocation} = require("../.test-build/intelligence-reports.js");
const dates={from:"2026-12-03T00:00:00+03:30",to:"2026-12-04T00:00:00+03:30"};
function fixture(path,response,status=200) {
  const calls=[];
  const request=async(accountId,url,init)=>{
    assert.equal(accountId,"account-a"); assert.equal(init.method,"GET");
    const u=new URL(url,"https://example.invalid");
    assert.equal(u.pathname,path); calls.push(u);
    return new Response(JSON.stringify(response),{status,headers:{"content-type":"application/json"}});
  };
  return {request,calls};
}
test("event history: account binding, UTC range, pagination, repeated filters, redaction",async()=>{
  const f=fixture("/v1/Reports/Event",{count:3,events:[{id:1,deviceId:4,type:"alarm",eventTime:"2026-12-03T12:00:00Z",attributes:{alarm:"powerCut",password:"secret"},password:"secret"}]});
  const r=await eventHistory(f.request,"account-a",{deviceId:"4",...dates,types:["alarm","ignitionOn"],pageSize:1});
  assert.equal(f.calls[0].searchParams.get("from"),"2026-12-02T20:30:00.000Z");
  assert.deepEqual(f.calls[0].searchParams.getAll("types"),["alarm","ignitionOn"]);
  assert.equal(r.nextPageNumber,2); assert.equal(r.events[0].alarm,"powerCut");
  assert.ok(!JSON.stringify(r).includes("secret"));
});
test("command history is GET only and rejects mismatched device ID",async()=>{
  const f=fixture("/v1/Reports/Command",{count:1,events:[{deviceId:9}]});
  await assert.rejects(eventHistory(f.request,"account-a",{deviceId:4,...dates,kind:"command"}),/identifier/);
});
test("daily performance: correct units, nulls and pagination",async()=>{
  const f=fixture("/v1/Reports/DailySummary",{count:2,dailySummaries:[{deviceId:4,distance:2500,averageSpeed:10,totalFuelConsumption:null},{deviceId:4,distance:0}]});
  const r=await performanceReport(f.request,"account-a",{deviceId:4,...dates,limit:1});
  assert.equal(r.records[0].distanceKm,2.5); assert.equal(r.records[0].averageSpeedKmh,18.52);
  assert.equal(r.records[0].totalFuelConsumption,null); assert.equal(r.nextOffset,1);
});
test("performance summary uses explicit device ID and refuses missing identity",async()=>{
  const f=fixture("/v1/Reports/Summary",{deviceId:4,distance:500});
  await performanceReport(f.request,"account-a",{deviceId:4,...dates,mode:"summary"});
  assert.deepEqual(f.calls[0].searchParams.getAll("deviceIds"),["4"]);
  const bad=fixture("/v1/Reports/Summary",{distance:500});
  await assert.rejects(performanceReport(bad.request,"account-a",{deviceId:4,...dates,mode:"summary"}),/no device ID/);
});
test("today dashboard works without dates",async()=>{
  const f=fixture("/v1/Dashboards/Device/4/DailyData",{deviceId:4,distance:1000,engineHours:2000});
  const r=await performanceReport(f.request,"account-a",{deviceId:4,mode:"today"});
  assert.equal(r.report.distance,1000);
});
test("hourly report validates dates and preserves source data",async()=>{
  const f=fixture("/v1/Reports/HourlyReport",{count:2,hourlyReports:[{averageVoltage:12.3,averageSpeed:4},{averageVoltage:11.2}]});
  const r=await healthReport(f.request,"account-a",{deviceId:4,...dates});
  assert.equal(r.voltageSummary.minHourlyAverage,11.2);
  assert.equal(r.voltageSummary.maxHourlyAverage,12.3);
  await assert.rejects(healthReport(f.request,"account-a",{deviceId:4,from:dates.from,to:"2026-12-06T00:00:00Z"}),/range/);
  assert.equal(f.calls.length,1);
});
test("attribute dictionary: unknown structure not interpreted as measurement",async()=>{
  const f=fixture("/v1/Reports/AttributeReport",{count:2,attribute:"temp",values:{a:23,b:{password:"secret"}}});
  const r=await healthReport(f.request,"account-a",{deviceId:4,...dates,mode:"attribute",attribute:"temp"});
  assert.equal(r.records[0].value,23); assert.equal(r.records[1].value,null); assert.equal(r.records[1].unsupportedValue,true);
  assert.ok(!JSON.stringify(r).includes("secret"));
});
test("geofence list excludes user fields; summary and heatmap are scoped",async()=>{
  const f=fixture("/v1/Geofences",{count:1,geofences:[{id:5,userId:2,userName:"private",area:{points:[{lat:36,long:59,secret:"private"}]}}]});
  const r=await geofenceIntelligence(f.request,"account-a",{});
  assert.ok(!JSON.stringify(r).includes("private"));
  const s=fixture("/v1/Reports/GeofenceSummary",{count:1,geofenceSummaries:[{deviceId:4,geofenceEnterStatus:true,duration:20}]});
  assert.equal((await geofenceIntelligence(s.request,"account-a",{mode:"summary",deviceId:4,...dates})).records[0].duration,20);
  const h=fixture("/v1/Reports/Heatmap",{count:2,heatMap:[{latitude:36,longitude:59,count:3},{latitude:35,longitude:58,count:9}]});
  const out=await geofenceIntelligence(h.request,"account-a",{mode:"heatmap",deviceId:4,...dates,limit:1});
  assert.equal(out.records[0].count,9);assert.equal(out.nextOffset,1);
});
test("maintenance: due flag from reported remaining values; logs pagination",async()=>{
  const f=fixture("/v1/Maintenances",[{deviceId:4,remainingDistance:-1},{deviceId:4,remainingDuration:null}]);
  const r=await maintenanceOverview(f.request,"account-a",{deviceId:4});
  assert.equal(r.dueCount,1);assert.equal(r.unknownDueCount,1);
  const l=fixture("/v1/Maintenances/Logs",[{deviceId:4,id:1,title:"service",doneAt:dates.from}]);
  assert.equal((await maintenanceOverview(l.request,"account-a",{mode:"logs",deviceId:4,...dates,pageSize:1})).nextPageNumber,2);
});
test("alerts: authenticated user ID, limited categories, no nested arbitrary params",async()=>{
  const f=fixture("/v1/Dashboards/User/42/Notifications",{hasUnseen:true,alarms:[{deviceId:4,attributes:{alarm:"shock",token:"secret"}}],maintenanceNotifications:null,systemNotifications:[]});
  const r=await fleetAlerts(f.request,"account-a",42,{category:"alarms"});
  assert.equal(f.calls[0].searchParams.get("getAlarms"),"true");
  assert.equal(f.calls[0].searchParams.get("getMaintenance"),"false");
  assert.ok(!JSON.stringify(r).includes("secret"));
});
test("reverse geocoding: bounded coordinates and allowlisted response",async()=>{
  const f=fixture("/v1/App/ReverseGeocode",{address:"Example",token:"secret"});
  const r=await resolveLocation(f.request,"account-a",{latitude:36,longitude:59});
  assert.equal(r.address.address,"Example"); assert.ok(!JSON.stringify(r).includes("secret"));
  await assert.rejects(resolveLocation(f.request,"account-a",{latitude:91,longitude:59}),/coordinates/);
  assert.equal(f.calls.length,1);
});
test("reject malformed responses and preserve upstream errors",async()=>{
  const f=fixture("/v1/Reports/Event",{count:2,events:null});
  await assert.rejects(eventHistory(f.request,"account-a",{deviceId:4,...dates}),/Unexpected/);
  const denied=fixture("/v1/Reports/Event",{},403);
  await assert.rejects(eventHistory(denied.request,"account-a",{deviceId:4,...dates}),/HTTP 403/);
});
test("bounded response, no silent truncation",async()=>{
  const f=fixture("/v1/Reports/AttributeReport",{count:1,attribute:"power",values:{x:"x".repeat(4*1024*1024)}});
  await assert.rejects(healthReport(f.request,"account-a",{deviceId:4,...dates,mode:"attribute",attribute:"power"}),/too large/);
});
