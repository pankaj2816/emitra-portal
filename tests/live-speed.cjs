// Two balanced rounds against the public site. Store timings only.
const { chromium } = require('playwright-core');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');
const site = 'https://sugamseva.com/';

async function visit(page, type, lang) {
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
    const response = await page.goto(site);
    assert.ok(response.ok());
    if (type === 'fresh') await page.waitForFunction(() => localStorage.getItem('ss-pub-at'), null, {timeout:15000});
    await page.waitForTimeout(650);
    const row = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return {
        lang:document.documentElement.lang, ttfb:nav.responseStart, load:nav.loadEventEnd,
        fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
        bytes:nav.encodedBodySize, start:performance.timeOrigin,
        fonts:performance.getEntriesByType('resource').filter(e=>e.name.includes('.woff')).length
      };
    });
    assert.equal(row.lang,lang);
    assert.ok(row.fcp && row.load);
    if (type === 'fresh') {
      const post = requests.find(r=>r.method()==='POST');
      const last = requests.at(-1);
      assert.ok(post && last);
      const reply = await (await last.response()).json();
      assert.ok(reply.v?.shop || reply.v?.unchanged);
      row.api = last.timing().startTime + last.timing().responseEnd - post.timing().startTime;
      row.ready = last.timing().startTime + last.timing().responseEnd - row.start;
      row.server = reply.serverMs;
      row.post = post.timing().responseEnd;
      row.redirect = last===post ? 0 : last.timing().responseEnd;
      row.started = Math.round(post.timing().startTime);
      row.outside = row.api-row.server;
      row.grid = await page.evaluate(()=>window.gridReady);
      const start=await page.evaluate(()=>{
        const button=document.querySelector('#sgrid [data-arg=aadhaar]')||document.querySelector('#sgrid [data-act=svc]');
        const t=performance.now();button.click();return t;
      });
      await page.waitForSelector('#cn');
      row.form=await page.evaluate(t=>window.formReady-t,start);
      row.extraBytes=await page.evaluate(()=>performance.getEntriesByType('resource')
        .filter(e=>e.name.includes('/catalogue-')).reduce((n,e)=>n+e.encodedBodySize,0));
    } else assert.equal(requests.length,0,'Unexpected repeat catalogue request');
    delete row.start;
    return {type,...row};
  } finally { page.off('request',capture); }
}

function summarize(rows) {
  function median(group, field) {
    const numbers = group.map(row=>row[field]).sort((a,b)=>a-b);
    assert.ok(numbers.length && numbers.every(Number.isFinite));
    const mid = Math.floor(numbers.length/2);
    return Math.round((numbers[mid]+numbers[numbers.length-1-mid])/2);
  }
  const fresh = rows.filter(row=>row.type==='fresh');
  const result = {};
  for (const lang of ['en','hi']) {
    const group = fresh.filter(row=>row.lang===lang);
    result[lang+'Paint'] = median(group,'fcp');
    result[lang+'Load'] = median(group,'load');
  }
  for (const field of ['ttfb','fcp','load','bytes','api','ready','server']) result[field]=median(fresh,field);
  for (const field of ['grid','form','post','redirect','outside','extraBytes']) {
    if(fresh.every(row=>Number.isFinite(row[field]))) result[field]=median(fresh,field);
  }
  const waits=fresh.map(row=>row.api).sort((a,b)=>a-b);
  result.p95=Math.round(waits[Math.ceil(waits.length*.95)-1]);
  result.max=Math.round(waits.at(-1));
  for (const field of ['fcp','load']) result['repeat_'+field]=median(rows.filter(row=>row.type==='return'),field);
  return result;
}

async function main() {
  const before = process.argv[2] && summarize(JSON.parse(readFileSync(process.argv[2],'utf8')));
  const rows = [];
  for (let round=0; round<2; round++) {
    const browser=await chromium.launch({channel:'chrome',headless:true});
    try {
      for (let i=0; i<10; i++) {
        const lang = i%2 ? 'hi' : 'en';
        const page=await browser.newPage({locale:i%2?'hi-IN':'en-US',viewport:{width:390,height:844}});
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
        rows.push(await visit(page,'fresh',lang));
        await page.goto('about:blank');
        rows.push(await visit(page,'return',lang));
        await page.close();
      }
    } finally { await browser.close(); }
  }
  const after=summarize(rows);
  for (const [key,value] of Object.entries(after))
    console.error(key, before ? [before[key],value,'delta',value-before[key]] : value);
  console.log(JSON.stringify(rows));
}
main().catch(error=>{ console.error(error); process.exitCode=1; });
