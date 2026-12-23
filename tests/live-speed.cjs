// Three balanced rounds against the public site. Store timings only.
const { chromium } = require('playwright-core');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const site = 'https://sugamseva.com/';

// Preserve zero (connection reuse) and distinguish unavailable phases.
function phases(r) {
  const t=r.timing();
  const delta=(a,b)=>a>=0 && b>=a ? Math.round(b-a) : null;
  return {dns:delta(t.domainLookupStart,t.domainLookupEnd),
    tcp:delta(t.connectStart,t.secureConnectionStart>=0?t.secureConnectionStart:t.connectEnd),
    tls:delta(t.secureConnectionStart,t.connectEnd),sendAt:t.requestStart,
    wait:delta(t.requestStart,t.responseStart),transfer:delta(t.responseStart,t.responseEnd)};
}

async function visit(page, type, lang, mode="home", constrained=false) {
  const requests = [];
  const capture = req => {
    let root=req;
    while (root.redirectedFrom()) root=root.redirectedFrom();
    if (root.method()!=='POST' || !root.postData()?.includes('"getPublic"')) return;
    if (['script.google.com', 'script.googleusercontent.com'].includes(new URL(req.url()).hostname))
      requests.push(req);
  };
  page.on('request', capture);
  try {
    const openForm = async () => {
      await page.waitForFunction(()=>window.gridReady);
      const start=await page.evaluate(()=>{
        const button=document.querySelector('#sgrid [data-arg=aadhaar]')||document.querySelector('#sgrid [data-act=svc]');
        const t=performance.now();button.click();return t;
      });
      await page.waitForSelector('#cn');
      return page.evaluate(t=>window.formReady-t,start);
    };
    const response = await page.goto(site,{waitUntil:'domcontentloaded'});
    const early = mode==="early" && type==='fresh' ? await openForm() : null;
    await page.waitForLoadState('load');
    assert.ok(response.ok());
    if (type === 'fresh') await page.waitForFunction(() => localStorage.getItem('ss-pub-at'), null, {timeout:35000});
    await page.waitForTimeout(650);
    await page.waitForFunction(()=>performance.getEntriesByName('first-contentful-paint').length &&
      performance.getEntriesByType('navigation')[0]?.loadEventEnd, null, {timeout:20000});
    const row = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return {
        lang:document.documentElement.lang, ttfb:nav.responseStart, load:nav.loadEventEnd,
        fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        timingBytes:performance.getEntriesByType('resource').find(e=>new URL(e.name).pathname.endsWith('/timing.js'))?.encodedBodySize || 0,
        bytes:nav.encodedBodySize, start:performance.timeOrigin,
        fonts:performance.getEntriesByType('resource').filter(e=>e.name.includes('.woff')).length
      };
    });
    row.navigation=phases(response.request());
    row.renderMs=Math.round(row.fcp-row.ttfb);
    assert.equal(row.lang,lang);
    assert.ok(row.fcp && row.load);
    if (type === 'fresh') {
      const post = requests.find(r=>r.method()==='POST');
      const last = requests.at(-1);
      assert.ok(post && last);
      const reply = await (await last.response()).json();
      assert.ok(reply.v?.shop || reply.v?.unchanged);
      row.initialConnection=phases(post);
      row.redirectConnection=last===post?null:phases(last);
      row.api = last.timing().startTime + last.timing().responseEnd - post.timing().startTime;
      row.ready = last.timing().startTime + last.timing().responseEnd - row.start;
      row.server = reply.serverMs;
      row.post = post.timing().responseEnd;
      row.redirect = last===post ? 0 : last.timing().responseEnd;
      row.started = Math.round(post.timing().startTime);
      row.outside = row.api-row.server;
      row.grid = await page.evaluate(()=>window.gridReady);
      if(mode!=="home") row.form=early ?? await openForm();
      row.mode=mode;
      row.constrained=constrained;
      row.unchanged=!!reply.v?.unchanged;
      row.phases=reply.phases && {...reply.phases,serialize:reply.serializeMs};
      row.extraBytes=await page.evaluate(()=>performance.getEntriesByType('resource')
        .filter(e=>e.name.includes('/catalogue-')).reduce((n,e)=>n+e.encodedBodySize,0));
    } else assert.equal(requests.length,0,'Unexpected repeat catalogue request');
    delete row.start;
    return {type,mode,constrained,...row};
  } finally { page.off('request',capture); }
}

function summarize(rows) {
  function median(group, field) {
    const numbers = group.map(row=>row[field]).sort((a,b)=>a-b);
    assert.ok(numbers.length && numbers.every(Number.isFinite));
    const mid = Math.floor(numbers.length/2);
    return Math.round((numbers[mid]+numbers[numbers.length-1-mid])/2);
  }
  const all = rows.filter(row=>row.type==='fresh');
  const fresh = all.filter(r=>r.mode==='home'&&!r.constrained);
  const result = {};
  for (const lang of ['en','hi']) {
    const group = fresh.filter(row=>row.lang===lang);
    result[lang+'Paint'] = median(group,'fcp');
    result[lang+'Load'] = median(group,'load');
  }
  for (const field of ['ttfb','fcp','load','bytes','api','ready','server']) result[field]=median(fresh,field);
  for (const field of ['renderMs','grid','post','redirect','outside','extraBytes']) {
    if(fresh.every(row=>Number.isFinite(row[field]))) result[field]=median(fresh,field);
  }
  if (fresh.every(r=>Number.isFinite(r.timingBytes))) {
    result.timingBytes=median(fresh,'timingBytes');
    result.htmlCatalogueTiming=median(fresh.map(r=>({total:r.bytes+r.extraBytes+r.timingBytes})),'total');
  }
  for (const [key,group] of Object.entries({early:all.filter(r=>r.mode==='early'),late:all.filter(r=>r.mode==='late'),limited:all.filter(r=>r.constrained),slowReturn:rows.filter(r=>r.type==='return'&&r.constrained)}))
    if(group.length) for (const field of ['form','grid','fcp','load','api']) if(group.every(r=>Number.isFinite(r[field]))) result[key+'_'+field]=median(group,field);
  result.apiAll=median(all,"api");
  result.full=all.filter(r=>!r.unchanged).length;
  const waits=all.map(row=>row.api).sort((a,b)=>a-b);
  result.p95=Math.round(waits[Math.ceil(waits.length*.95)-1]);
  result.over6000=waits.filter(n=>n>=6000).length;
  result.max=Math.round(waits.at(-1));
  for (const field of ['fcp','load']) result['repeat_'+field]=median(rows.filter(row=>row.type==='return'&&!row.constrained),field);
  return result;
}

async function main() {
  const before = process.argv[2] && summarize(JSON.parse(readFileSync(process.argv[2],'utf8')));
  const rows = [];
  for (let round=0; round<3; round++) {
    const browser=await chromium.launch({channel:'chrome',headless:true});
    try {
      for (let i=0; i<16; i++) {
        const lang = (i+round)%2 ? 'hi' : 'en';
        const page=await browser.newPage({locale:'en-IN',viewport:{width:390,height:844}});
        const constrained=i>=12;
        if(constrained){
          const cdp=await page.context().newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:120,downloadThroughput:200000,uploadThroughput:100000,connectionType:'cellular3g'});
          await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
        }
        await page.addInitScript(()=>{
          const observer=new MutationObserver(()=>{
            if (!window.gridReady && document.querySelector('#sgrid [data-act=svc]')) window.gridReady=performance.now();
            if (document.querySelector('#cn')) { window.formReady=performance.now();observer.disconnect(); }
          });
          observer.observe(document,{subtree:true,childList:true});
        });
        if (lang==='hi') await page.addInitScript(()=>{
          if (location.hostname==='sugamseva.com') localStorage.setItem('mcc-emitra-ui2', JSON.stringify({lang:'hi',lc:1}));
        });
        rows.push(await visit(page,'fresh',lang,constrained?'home':['home','early','late'][(Math.floor(i/2)+round)%3],constrained));
        await page.goto('about:blank');
        rows.push(await visit(page,'return',lang,'home',constrained));
        await page.close();
      }
    } finally { await browser.close(); }
  }
  const after=summarize(rows);
  for (const [key,value] of Object.entries(after))
    console.error(key, before && key in before ? [before[key],value,'delta',value-before[key]] : value);
  console.log(JSON.stringify(rows));
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
