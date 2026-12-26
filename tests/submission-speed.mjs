// Measure the published customer UI without sending applications, files or messages.
// Only public catalogue reads and empty receipt lookups reach Apps Script.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import { randomBytes } from 'node:crypto';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const local=process.argv.includes('--local');
const early=process.argv.includes('--early');
const site=local?'https://portal.test/':'https://sugamseva.com/';
const html=local && (process.argv.includes('--baseline') ?
  execFileSync('git',['show','edb9d54:index.html']) : process.argv.includes('--previous') ?
  execFileSync('git',['show','e9f10d4:index.html']) : readFileSync('index.html'));
const api=readFileSync('build.py','utf8').match(/API='([^']+)'/)[1];
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  if(local) await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{effectiveType:'4g'}}));
  const calls=[],errors=[];
  const parts=new Map();
  let final,drive,mode='';
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request();
    if (req.method()==='GET') {
      if (!local) return route.continue();
      const url=new URL(req.url());
      if(url.href===site) return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
      if(url.origin===new URL(site).origin && /^\/src\/features\/[a-f0-9]{12}\/\w+\.js$/.test(url.pathname))
        return route.fulfill({path:'.'+url.pathname,contentType:'application/javascript'});
      return route.abort();
    }
    const msg=req.postDataJSON();
    if(req.url()!==api || req.method()!=='POST')return route.abort();
    if(msg.fn==='getPublic'){
      calls.push(msg.fn);
      if(mode==='rejectRecheck'){
        mode='retry';
        return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{e:'NET'}});
      }
      if(!local)return route.continue();
      await new Promise(r=>setTimeout(r,500));
      return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{v:JSON.parse(readFileSync('src/pub-snapshot.json','utf8'))}});
    }
    if(!['createRequest','uploadPart','stageDrive'].includes(msg.fn))return route.abort();
    calls.push(msg.fn);
    if(msg.fn==='uploadPart'){
      const [token,mobile,index,data]=msg.a;
      parts.set([token,mobile,index].join(':'),data);
    } else if(msg.fn==='stageDrive') drive=msg.a[0];
    else final=msg.a[0];
    if(msg.fn==='createRequest' && !msg.a[0].receiptOnly){
      const snapshot=await page.evaluate(()=>({
        visible:!!document.querySelector('#transfer:not([hidden]) progress[value]'),
        title:document.querySelector('#transferLabel')?.textContent,
        percent:document.querySelector('#transferMeter')?.value
      }));
      assert.ok(snapshot.visible && snapshot.percent<100);
      if(msg.a[0].driveTicket) {
        assert.match(snapshot.title,/Saving request/);
        assert.ok(snapshot.percent>=65);
      }
    }
    // Fixed-delay responses make differences in serial network waits observable.
    await new Promise(r=>setTimeout(r,500));
    if(mode==='failed' && msg.fn==='stageDrive')return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{e:'PARTS'}});
    if(mode==='evicted' && final?.driveTicket){mode='';return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{e:'PARTS'}});}
    const v=msg.fn==='stageDrive'?{ticket:'prepared',validFor:1795000}:msg.fn==='uploadPart'?msg.a[3].length:msg.a[0].receiptOnly?null:{id:'TEST',key:'local'};
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{v}});
  });
  for(const scenario of early?['ready','sending','instant','remove','replace','mobile','evicted','expired','late','failed','recheck']:['standard']){
  for(const bytes of (scenario==='standard'||scenario==='ready'?[25000,850000,1600000]:[850000])){
    mode=scenario; drive=final=null;parts.clear();calls.length=0;
    if(local && scenario==='ready' && bytes===850000) await page.evaluate(()=>localStorage.removeItem('ss-pub-at'));
    await page.goto('about:blank');
    await page.goto(site+'#svc=aadhaar');
    await page.waitForSelector('#cn');
    await page.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
    for(const i of [0,1]){
      await page.setInputFiles(`input[data-doc="${i}"]:not([capture])`,{name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.concat([Buffer.from('%PDF-1.4'),Buffer.alloc(bytes)])});
      await page.locator('.dpdf').nth(i).waitFor();
    }
    await page.fill('#cn','Local demonstration');
    await page.fill('#cm','9000000001');
    const pre=early && bytes>25000;
    assert.equal(calls.filter(x=>x!=='getPublic').length,0);
    if(local && bytes>25000) assert.match(await page.innerText('#earlyInfo'),/Skip this and tap Send/);
    if(pre){
      if(scenario==='expired') await page.evaluate(()=>{
        const timer=window.setTimeout;
        window.setTimeout=(fn,ms,...a)=>ms===1780000?(window.expireUpload=fn,0):timer(fn,ms,...a);
      });
      if(scenario==='instant') await page.evaluate(()=>{const now=Date.now();Date.now=()=>now+16000});
      await page.click('[data-act=earlyUpload]');
      assert.equal(await page.isVisible('[data-act=earlyUpload]'),false);
      if(scenario==='sending') {
        for(let i=0;!drive && i<2000;i++) await page.waitForTimeout(10);
        assert.ok(drive);
      } else if(scenario==='failed') await page.waitForFunction(()=>document.querySelector('#earlyStatus').textContent.includes('paused'));
      else if(scenario!=='instant') await page.waitForFunction(()=>document.querySelector('#earlyStatus').textContent.includes('Tap Send'));
      assert.equal(final,null);
      if(local && scenario==='ready' && bytes===850000) assert.equal(calls.filter(x=>x==='getPublic').length,1);
      if(scenario==='expired') {
        await page.evaluate(()=>{const now=Date.now();Date.now=()=>now+1781000;window.expireUpload()});
        assert.ok(await page.isVisible('[data-act=earlyUpload]'));
        assert.match(await page.innerText('#earlyStatus'),/upload on Send/);
      }
      if(scenario==='late'){
        await page.evaluate(()=>{const now=Date.now();Date.now=()=>now+1500000});
        await page.fill('#cm','9000000001');
        assert.match(await page.innerText('#earlyStatus'),/Tap Send/);
      }
      if(scenario==='recheck'){
        await page.check('#cok');
        await page.evaluate(()=>{const now=Date.now();Date.now=()=>now+16000});
        mode='rejectRecheck';
        await page.locator('[data-act=submitReq]').last().click();
        await page.waitForFunction(()=>!document.querySelector('[data-act=submitReq]').disabled);
        assert.equal(final,null);
        assert.match(await page.innerText('#earlyStatus'),/Tap Send/);
      }
      if(['remove','replace','mobile'].includes(scenario)) await page.check('#cok');
      if(scenario==='remove'){
        await page.click('[data-act=discardFile][data-arg="0"]');
        assert.equal(await page.isChecked('#cok'),false);
        assert.equal(await page.locator('.docrow.done').count(),1);
        assert.equal(final,null);
      }
      if(['remove','replace'].includes(scenario)){
        await page.setInputFiles('input[data-doc="0"]:not([capture])',{name:'replacement.pdf',mimeType:'application/pdf',buffer:Buffer.concat([Buffer.from('%PDF-1.4 changed'),Buffer.alloc(bytes)])});
        await page.waitForSelector('.dpdf:has-text("replacement.pdf"),.docrow:has-text("replacement.pdf")');
      }
      if(scenario==='mobile') await page.fill('#cm','9000000002');
      if(['remove','replace','mobile'].includes(scenario)){
        assert.ok(await page.isVisible('[data-act=earlyUpload]'));
        assert.equal(await page.isChecked('#cok'),false);
      }
    }
    await page.check('#cok');
    calls.length=0;
    const t=await page.evaluate(()=>{
      const start=performance.now();
      document.querySelector('[data-act=submitReq]').click();
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('No confirmation')),30000);
        const o=new MutationObserver(()=>{
          if(!document.querySelector('#modal.on .big'))return;
          clearTimeout(timer);o.disconnect();resolve(Math.round(performance.now()-start));
        });
        o.observe(document.body,{subtree:true,childList:true});
      });
    });
    assert.ok(await page.isHidden('#transfer'));
    assert.equal(calls.filter(k=>k==='createRequest').length,['evicted','recheck'].includes(scenario)?2:1);
    if(scenario==='recheck') assert.ok(!calls.includes('uploadPart'));
    if(pre){
      if(['remove','replace','mobile','evicted','expired','failed','instant'].includes(scenario)){
        assert.ok(!final.driveTicket);
        if(['remove','replace'].includes(scenario)) assert.equal(final.docs[0].name,'replacement.pdf');
        if(scenario==='mobile') assert.equal(final.mobile,'9000000002');
      } else {
        assert.equal(final.driveTicket,'prepared');
        assert.deepEqual(final.docs,[]);
        assert.equal(drive.optIn,true);
        assert.equal(drive.schema,final.schema);
        assert.equal(drive.svc,final.svc);
        assert.equal(drive.submission,final.submission);
        let restored=drive.staged?'':drive.docs.map(d=>d.data.split(',')[1]).join('');
        for(let i=0;i<parts.size;i++) restored+=parts.get([final.submission,final.mobile,i].join(':'));
        if(drive.lastBlock) restored+=drive.lastBlock;
        if(local && bytes===1600000) assert.equal(parts.size,2);
        assert.equal(restored===Buffer.concat([Buffer.from('%PDF-1.4'),Buffer.alloc(bytes)]).toString('base64').repeat(2),true);
        if(scenario==='ready') assert.deepEqual(calls,['createRequest']);
      }
    }
    console.log(scenario,'Bytes per file',bytes,'UI ms',t,'calls',calls.join(','));
  }
  }
  assert.deepEqual(errors,[]);
  if(!local) for(let i=0;i<3;i++){
    const start=performance.now();
    // No service ID and no files. The receiptOnly branch exits before any writes.
    const res=await fetch(api,{method:'POST',body:JSON.stringify({fn:'createRequest',a:[{receiptOnly:true,svc:'',name:'Timing check',mobile:'9000000001',submission:randomBytes(16).toString('hex'),consent:true,docs:[]}]})});
    const result=await res.json();
    assert.equal(result.v,null);
    console.log('Read-only receipt lookup ms',Math.round(performance.now()-start));
  }
} finally {await browser.close();}
