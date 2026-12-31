export default function tracking({ R, RK, P, svcById, L, esc, selectedDoc, isSig, formTable, docRows: legacyRows, draw, view, CONSENT_SIGN, ic,
  payCard, rupee, chip, nm, timeline, fmt, voidNote, trDoc, service, pinnedService, pending, icOf, ui, toast,
  vHome, saveChoice, CONSENT_UP, canvas, printAdd, printSet, printOrder, validate, submit, receipt, early, earlyTask, payProof }) {
  if (draw) {
    const {a, openModal, $} = draw;
    openModal(L('Sign on screen', 'स्क्रीन पर साइन करें'), `<p class="muted small">${L('Sign the way you sign on paper. This image goes on your form or card.', 'जैसे कागज़ पर साइन करते हैं वैसे ही करें। यही फोटो आपके फॉर्म या कार्ड पर लगेगी।')}</p><canvas class="sig" id="dsig" style="height:clamp(120px,35dvh,200px)"></canvas><div class="row" style="margin-top:10px"><button class="sm" data-act="clearDsig">${L('Clear', 'मिटाएँ')}</button><button class="pri" data-act="saveDsig" data-arg="${esc(a)}">${L('Use this signature', 'यह साइन लगाएँ')}</button></div>`);
    return pad($('#dsig'));
  }
  if (view) {
    const {a,t,openModal,showFile,$} = view;
    const f = selectedDoc(a); if (!f) return; const row = t && t.closest('.docrow'), title = row ? row.querySelector('.n b').childNodes[0].textContent.trim() : f.name;
    const tip = `<p class="note small">${L('Check that all text, photo and numbers are clear and easy to read. If it is blurry, dark or cut off, close this and tap Retake.', 'देखें कि सारा लिखा हुआ, फोटो और नंबर साफ़ पढ़ने में आ रहे हैं। अगर धुंधला, अंधेरा या कटा हुआ है तो बंद करके "फिर से" दबाएँ।')}</p>`;
    if (/^data:image\//.test(f.data)) return openModal(title, `${tip}<img src="${esc(f.data)}" alt="">`);
    showFile(f, title); $('#mb').insertAdjacentHTML('afterbegin', tip);
    return;
  }
  // @tracking-begin
  const fileTile = (d, act, arg) => `<button class="thumb" data-act="${act}" data-arg="${esc(arg)}"><div class="pdf">${esc((d.name.split('.').pop() || 'FILE').toUpperCase())}</div><span>${esc(trDoc(d.label) || d.name)}</span></button>`;
  // @tracking-end
  if (canvas) return pad(canvas);
  // @form-begin
  // Print service: any number of files up to 20, each with pages, copies and a print type.
  const PRINT_TYPES = [['bw', 'Black and white', 'ब्लैक एंड व्हाइट'], ['colour', 'Colour', 'रंगीन'], ['photo', 'Photo print', 'फोटो प्रिंट']];
  const totalOf = s => s.print ? Math.round(Object.values(pending || {}).reduce((n, d) => n + (s.print[d.print] || 0) * (d.pages || 0) * (d.copies || 0), 0) * 100) / 100 : s.fee;
  const advanceFor = (s, total) => Math.min(total, s.adv ?? Math.ceil(Math.round(total * (P.shop.adv || 0)) / 100));
  // The advance step of this form, or null when there is nothing to pay online now.
  // Once the customer has attached a payment, keep asking for the amount they paid even if the total changes.
  const payStep = s => {
    const upi = (P.shop.upi || '').trim(), total = totalOf(s), sent = payProof || /^\d{12}$/.test(document.getElementById('utr')?.value.trim() || '');
    if (!upi || !(s.adv ?? P.shop.adv)) return null;
    s.paid = sent ? s.paid || s.need : 0;
    s.need = s.paid || advanceFor(s, total);
    return {inForm:true, status:'new', id:s.en.slice(0,40), fee:total, print:s.print, adv:{need:s.need}, paymentUpi:upi};
  };
  const printSum = s => {
    const total = totalOf(s), advance = s.paid || advanceFor(s, total), online = (P.shop.upi || '').trim();
    return !total ? L('Add files to see the total.', 'कुल राशि देखने के लिए फ़ाइलें जोड़ें।') : `<b>${L('Total', 'कुल')} ${rupee(total)}</b>` + (advance > 0 ? ` · ${(online ? L('advance', 'अग्रिम') : L('advance after sending', 'भेजने के बाद अग्रिम'))} <b>${rupee(advance)}</b>` : '') +
      (advance < total ? ` · ${L('balance when you collect', 'प्रिंट लेते समय बाकी')} ${rupee(Math.round((total - advance) * 100) / 100)}` : '') +
      `<br><span class="small">${L('The shop checks the page count and tells you if the total changes. Collect the prints from the shop.', 'दुकान पेज की गिनती जाँचेगी और राशि बदलने पर बताएगी। प्रिंट दुकान से लेने होंगे।')}</span>`;
  };
  if (printOrder) {
    printOrder.print = printOrder.docs.map((d,i) => ({label:'File ' + (i + 1), type:d.print, pages:d.pages, copies:d.copies}));
    printOrder.docs = printOrder.docs.map(({pages,copies,print,...d},i) => ({...d, label:'File ' + (i + 1)}));
    return;
  }
  if (printSet) {
    const {el,$} = printSet, [i, key] = el.dataset.popt.split('|'), d = pending[i];
    if (!d) return;
    d[key] = key === 'print' ? el.value : /^\d{1,3}$/.test(el.value.trim()) ? Number(el.value) : 0;
    const step = payStep(pinnedService), panel = $('#paymentPanel');
    if (step && panel) {
      const next = document.createElement('template');
      next.innerHTML = payCard(step);
      // Keep a typed UTR number and the attached screenshot. Only the amount and its QR change.
      if (panel.querySelector('#payScan') && next.content.querySelector('#payScan'))
        for (const part of ['#payHead','#payScan']) panel.querySelector(part).replaceWith(next.content.querySelector(part));
      else panel.replaceChildren(next.content);
    }
    $('#printTotal').innerHTML = printSum(pinnedService);
    return;
  }
  if (printAdd) return (async () => {
    const {files,featureTask,active,fail,renderKeep,ERR,fsz} = printAdd;
    // Page count of a PDF. Newer files keep their page list compressed, so those parts are unpacked first.
    const countPages = async data => {
      try {
        const bin = atob(data.slice(data.indexOf(',') + 1)), count = text => (text.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
        let n = count(bin);
        for (const m of bin.matchAll(/\/ObjStm[\s\S]{0,300}?stream\r?\n/g)) {
          const start = m.index + m[0].length, end = bin.indexOf('endstream', start);
          if (end < 0) break;
          const bytes = Uint8Array.from(bin.slice(start, end).replace(/\r?\n$/, ''), x => x.charCodeAt(0));
          n += count(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).text());
        }
        return n <= 500 ? n : 0;
      } catch (e) { return 0; }
    };
    const rates = pinnedService.print, first = k => rates[k] > 0;
    for (const f of files) {
      if (Object.keys(pending).length >= 20) { toast(L('Up to 20 files in one order. Send this one, then start another.', 'एक ऑर्डर में 20 फ़ाइलें। इसे भेजकर दूसरा शुरू करें।')); break; }
      try {
        const d = await featureTask('files', {file:f, fine:true}), pdf = d.type === 'application/pdf';
        const pages = pdf ? await countPages(d.data) : 1;
        if (!active()) return;
        const i = pinnedService.docs.length;
        pinnedService.docs.push({en:'File ' + (i + 1), hi:'', opt:true});
        pending[i] = {...d, pages, copies:1, print:['bw','colour','photo'].find(first)};
      } catch (e) {
        if (!active()) return;
        if (e.message === 'NET') return fail(e);
        toast(`${f.name}: ${await featureTask('files', {readError:e.message || 'FILE', fsz:f.size, L}) || L(...ERR.FILE)}`);
      }
    }
    renderKeep();
  })();
  if (validate) {
    const {n,m,docs,$,print} = validate;
    const files = Object.keys(pending), unclear = print && files.find(i => !(pending[i].pages >= 1 && pending[i].pages <= 500 && pending[i].copies >= 1 && pending[i].copies <= 100));
    const missing = docs.findIndex((d,i) => !d.opt && !pending[i]);
    const step = payStep(pinnedService), utr = $('#utr')?.value.replace(/\s/g,'') || '', online = step?.adv.need > 0 && !$('#paycash')?.checked;
    const error = !/^[6-9]\d{9}$/.test(m) ? [$('#cm'), L('Enter a valid 10-digit mobile number.', 'सही 10 अंकों का मोबाइल नंबर डालें।')]
      : !n ? [$('#cn'), L('Enter your full name.', 'अपना पूरा नाम लिखें।')]
      : print && !files.length ? [$('#printAdd'), L('Add at least one file or photo.', 'कम से कम एक फ़ाइल या फोटो जोड़ें।')]
      : unclear ? [$(`[data-popt="${unclear}|${pending[unclear].pages >= 1 && pending[unclear].pages <= 500 ? 'copies' : 'pages'}"]`), L('Write the number of pages (up to 500) and copies (up to 100).', 'पेज (500 तक) और कॉपी (100 तक) की संख्या लिखें।')]
      : missing >= 0 ? [$(`[data-slot="${missing}"]`), L('Select this required document.', 'यह ज़रूरी दस्तावेज़ चुनें।')]
      : online && utr && !/^\d{12}$/.test(utr) ? [$('#utr'), L('The UTR number has 12 digits.', 'UTR नंबर 12 अंकों का होता है।')]
      : online && !utr && !payProof ? [$('#payProofs') || $('#paymentPanel'), L('Pay the advance, then attach the payment screenshot or enter the 12-digit UTR number.', 'अग्रिम भुगतान करें, फिर स्क्रीनशॉट लगाएँ या 12 अंकों का UTR नंबर लिखें।')]
      : !$('#cok').checked ? [$('#cok'), L('Tick the consent box before sending.', 'भेजने से पहले सहमति पर टिक करें।')]
      : null;
    if (!error) return {payment: online ? {utr, amount:step.adv.need, ...(payProof ? {proof:{name:payProof.name, data:payProof.data}} : {})} : undefined};
    const [target,message] = error;
    const warning = document.createElement('p');
    warning.id = 'formError';
    warning.className = 'note bad small';
    warning.setAttribute('role','alert');
    warning.textContent = message;
    const clear = () => {
      target.removeAttribute('aria-invalid');
      target.removeAttribute('aria-describedby');
      warning.remove();
    };
    // Repeated sends must not leave a field pointing at another field's error.
    $('#formError')?.clearError();
    warning.clearError = () => {
      target.removeEventListener('input',clear);
      clear();
    };
    (target.closest('.chk') || target).after(warning);
    target.setAttribute('aria-invalid','true');
    target.setAttribute('aria-describedby',warning.id);
    target.addEventListener('input',clear,{once:true});
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center',behavior:'instant'});
    return false;
  }
  if (earlyTask) {
    const {mob,val,$,checkFee,hexBytes,validCatalogue,serviceSchema,featureTask,API,call,isOld,get,set,updateEarly}=earlyTask;
    const mobile=mob(val('cm')), service=pinnedService;
    if (!/^[6-9]\d{9}$/.test(mobile)) { $('#cm').focus(); return toast(L('Enter your mobile number first.','पहले मोबाइल नंबर डालें।')); }
    const files=Object.entries(pending), submission=hexBytes(crypto.getRandomValues(new Uint8Array(16)));
    const job={service,mobile,files,submission,deadline:Date.now()+1200000,progress:0};
    set(job);
    job.update=(serviceNow,selected)=>{
      const status=$('#earlyStatus');

      const changed=job.mobile!==mob(val('cm')) || Object.keys(selected).length!==files.length ||
        files.some(([i,d])=>selected[i]!==d);
      if (!status || changed || job.service!==serviceNow || Date.now()>=job.deadline) {
        set(null);
        if (changed && $('#cok')) $('#cok').checked=false;
        if (status) {
          status.textContent=L('Files will upload on Send.','भेजें दबाने पर फाइलें अपलोड होंगी।');
          $('[data-act=earlyUpload]').hidden=false;
        }
        return;
      }
      $('[data-act=earlyUpload]').hidden=true;
      status.textContent=job.progress===null ? L('Uploading to Google Drive…','Google Drive पर अपलोड हो रहा है…') :
        job.progress===100 ? $('[data-act=submitReq]').disabled ? L('Saving request…','आवेदन सहेज रहे हैं…') : L('Uploaded. Tap Send to submit.','अपलोड हो गया। आवेदन जमा करने के लिए भेजें दबाएँ।') :
        L('Uploading… ','अपलोड हो रहा है… ')+job.progress+'%';
      return job;
    };
    const active=()=>get()===job && updateEarly()===job;
    updateEarly();
    // The shared callback does not retain this draft's documents after navigation.
    setTimeout(updateEarly,1200000);
    job.promise=checkFee().then(live=>{
      const current=validCatalogue(live) && live.services.find(x=>x.id===service.id);
      if (!active() || !current || serviceSchema(current)!==serviceSchema(service)) throw Error('SCHEMA');
      job.started=true;
      const docs=files.map(([i,d])=>({...d,label:service.docs[i].en}));
      return featureTask('files',{payload:{docs,mobile,submission,svc:service.id,schema:serviceSchema(service),website:val('cweb')}, $, L, API, call, isOld,
        stage:{active,progress:(n,total,validFor)=>{
          if (get()!==job) return;
          if (Number.isFinite(validFor)) {
            // Use remaining server lifetime, allowing time for redirect and final delivery.
            const wait=Math.max(0,Math.min(validFor,1800000)-15000);
            job.deadline=Date.now()+wait;
            setTimeout(updateEarly,wait);
          }
          job.progress=total ? Math.floor(n*100/total) : null;
          updateEarly();
        }}});
    }).catch(err=>{
      if (err.message==='PRIVATE') job.blocked=true;
      if (active()) {
        set(null);
        $('[data-act=earlyUpload]').hidden=false;
        $('#earlyStatus').textContent=err.message==='PRIVATE'
          ? L('Private storage is unavailable. Please contact the shop.','निजी स्टोरेज उपलब्ध नहीं है। कृपया दुकान से संपर्क करें।')
          : L('Upload paused. Use Send to try again.','अपलोड रुका। फिर से प्रयास करने के लिए भेजें दबाएँ।');
      }
      return null;
    });
    return;
  }
  if (submit) return withProgress(submit);
  async function withProgress(input) {
    const panel=globalThis.document?.getElementById('transfer');
    if (!panel) return send(input);
    const busy=document.getElementById('busy');
    const size=input.payload.docs.reduce((sum,d)=>sum+d.data.length,0);
    // Rough end-to-end budget from live saves, adjusted for payload and network class.
    // Only acknowledgements from uploadPart are actual byte progress.
    const slow=['slow-2g','2g','3g'].includes(globalThis.navigator?.connection?.effectiveType);
    const budget=7+Math.ceil(size/(slow?100000:600000));
    const start=performance.now();
    const elapsed=()=>(performance.now()-start)/1000;
    // A Drive ticket already covers file storage. Cache blocks still need writing to Drive.
    const saveBudget=7+Math.ceil(size/1000000);
    let end=budget, floor=0, anchor=0, uploadStart=0, phase='check', uploaded=0;
    const saving=['Saving request…','आवेदन सहेज रहे हैं…'];
    const messages={
      check:['Checking application…','आवेदन जाँच रहे हैं…'],
      receipt:['Checking for your receipt…','रसीद जाँच रहे हैं…'],
      background:['Finishing background upload…','अपलोड पूरा हो रहा है…'],
      ticket:saving, save:saving,
      direct:['Sending documents and saving…','दस्तावेज़ भेजकर सहेज रहे हैं…'],
      final:['Sending final documents and saving…','अंतिम दस्तावेज़ भेजकर सहेज रहे हैं…']
    };
    panel.innerHTML=`<div id="transferLabel" role="status"></div>
      <progress id="transferMeter" aria-labelledby="transferLabel" aria-describedby="transferTime transferPercent" max="100" value="0"></progress>
      <div style="display:flex;justify-content:space-between;gap:8px;margin-top:6px;font-size:14px;font-weight:400">
        <span id="transferTime"></span><strong id="transferPercent"></strong>
      </div>`;
    const label=panel.querySelector('#transferLabel'), meter=panel.querySelector('progress');
    const time=panel.querySelector('#transferTime'), percent=panel.querySelector('#transferPercent');
    function tick() {
      // The pending receipt still belongs to the old draft after navigation.
      if (!input.active()) {
        panel.hidden=true;
        busy.hidden=false;
        return;
      }
      const title=phase==='parts'
        ? L('Uploaded '+uploaded+'% of documents', uploaded+'% दस्तावेज़ अपलोड हुए')
        : L(...messages[phase]);
      if (label.textContent!==title) label.textContent=title;
      const now=elapsed(), left=Math.ceil(end-now);
      const value=Math.min(95,Math.floor(floor+(95-floor)*(now-anchor)/Math.max(1,end-anchor)));
      meter.value=value;
      percent.textContent=L('Est. ','अनुमानित ')+value+'%';
      const seconds=Math.floor(now);
      const text=left>0 ? L('About '+left+'s left','लगभग '+left+' सेकंड बाकी')
        : L('Still working · '+seconds+'s elapsed','काम जारी है · '+seconds+' सेकंड हुए');
      if (time.textContent!==text) time.textContent=text;
    }
    function progress(next,fraction=0) {
      const previous=phase;
      phase=next;
      anchor=elapsed();
      uploaded=Math.floor(100*fraction);
      floor=Math.max(meter.value,Math.round((next==='ticket'?1:fraction)*65));
      if (next==='receipt' || next==='ticket') end=anchor+5;
      else if (next==='direct' || (next==='parts' && !fraction)) {
        uploadStart=anchor;
        end=anchor+budget;
      } else if (next==='save' || next==='final') {
        end=anchor+saveBudget;
      } else if (next==='parts' && fraction>=0.15) {
        // Concurrent blocks can arrive out of order. A tiny tail is not a speed sample.
        const spent=anchor-uploadStart;
        end=anchor+saveBudget+spent*(1-fraction)/fraction;
      } else if (previous==='receipt' && next==='check') end=anchor+budget;
      tick();
    }
    tick();
    panel.hidden=false;
    busy.hidden=true;
    const timer=setInterval(tick,250);
    try {
      const result=await send(input,progress);
      if (result?.id && result.key) meter.value=100;
      return result;
    } finally {
      clearInterval(timer);
      panel.hidden=true;
      busy.hidden=false;
      panel.replaceChildren();
    }
  }
  if (receipt) {
    const {id,key,openModal,advance,paid} = receipt;
    openModal(L('Request sent', 'आवेदन भेज दिया गया'), `<p class="muted">${L('Your request ID', 'आपकी आवेदन संख्या')}</p><div class="big">${esc(id)}</div><p class="muted" style="margin-top:10px">${L('Your 6-digit code', 'आपका 6 अंकों का कोड')}</p><div class="big">${esc(key)}</div><p style="margin-top:12px">${L('Save this ID and code (take a screenshot). You need them with your mobile number to check your form. Keep the code private.', 'यह संख्या और कोड सँभाल कर रखें (स्क्रीनशॉट ले लें)। फॉर्म देखने के लिए मोबाइल नंबर के साथ इनकी ज़रूरत होगी। कोड किसी को न बताएँ।')}</p>${advance?.state === 'claimed' ? `<p class="note">✓ ${L('Your advance payment details were sent with the form. The shop will check them and start your work.', 'अग्रिम भुगतान की जानकारी फॉर्म के साथ भेज दी गई। दुकान जाँचकर आपका काम शुरू करेगी।')}</p>` : advance && paid ? `<p class="note bad">${L('Your form is saved but the payment details did not reach the shop. Do not pay again. Close this and send the same screenshot or UTR number.', 'फॉर्म सहेजा गया, लेकिन भुगतान की जानकारी दुकान तक नहीं पहुँची। दोबारा भुगतान न करें। इसे बंद करके वही स्क्रीनशॉट या UTR नंबर भेजें।')}</p>` : advance ? `<p class="note"><b>${L('Next step', 'अगला कदम')}:</b> ${L('close this and pay the advance so we can start your work.', 'इसे बंद करके अग्रिम भुगतान करें, ताकि हम आपका काम शुरू कर सकें।')}</p>` : ''}`);
    return;
  }
  async function send(input,progress) {
    const result = await deliver(input,progress), {payment,mobile} = input.payload;
    // An earlier attempt can have saved the form without this payment. Add it instead of asking to pay again.
    if (payment && result?.id && result.key && result.request?.adv?.state === 'due') try {
      const request = await input.call('custPaid', result.id, mobile, result.key, payment.utr, payment.proof || null, result.request.rev);
      if (request?.id === result.id) result.request = request;
    } catch (e) {}
    return result;
  }
  async function deliver({payload, submissionToken, call, API, validCatalogue, serviceSchema, sendApplication, active},progress) {
    const docs = payload.docs;
    const size = docs.reduce((n,d)=>n+d.data.length,0);
    if (size > 30000000) throw Error('BIG');
    const { token, retry } = await submissionToken(payload);
    payload.submission = token;
    // Resolve a lost acknowledgement before uploading the same documents again.
    const lookup = () => {
      progress?.('receipt');
      return call('createRequest', { ...payload, docs: [], payment: undefined, receiptOnly: true });
    };
    const prior = retry && await lookup();
    // Recheck before spending mobile data on medium and large uploads.
    if (!prior && API && size > 1800000) {
      progress?.('check');
      const live = await call('getPublic');
      if (!validCatalogue(live)) throw Error('NET');
      const current = live.services.find(x => x.id === payload.svc);
      if (!current || serviceSchema(current) !== payload.schema) {
        const change = Error('SCHEMA');
        change.catalogue = live;
        throw change;
      }
    }
    if (!prior && !active()) throw Error('INTERRUPTED');
    if (prior) return prior;
    try { return await sendApplication(payload,progress); }
    catch (e) {
      // A dropped redirect can hide an already committed receipt. Never replay the upload here.
      if (e.message==='UNCERTAIN' && globalThis.navigator?.onLine!==false) {
        const recovered = await lookup().catch(()=>null);
        if (recovered?.id && recovered.key) return recovered;
      }
      throw e;
    }
  }
  // @form-end
  function pad(c) {
    const x = c.getContext('2d'); let d = false, has = false;
    const fit = () => { const r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1; c.width = Math.max(1, r.width * k); c.height = Math.max(1, r.height * k); x.setTransform(k, 0, 0, k, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, 0, r.width, r.height); x.lineWidth = 2.6; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#1d1250'; has = false; };
    fit();
    const p = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    c.addEventListener('pointerdown', e => { d = true; try { c.setPointerCapture(e.pointerId); } catch (_) {} const [a, b] = p(e); x.beginPath(); x.moveTo(a, b); });
    c.addEventListener('pointermove', e => { if (!d) return; const [a, b] = p(e); x.lineTo(a, b); x.stroke(); has = true; });
    const up = () => { d = false; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    // keep the saved image small: max 600px wide
    const out = type => { const s = Math.min(1, 600 / c.width), o = document.createElement('canvas'); o.width = Math.round(c.width * s); o.height = Math.round(c.height * s); const y = o.getContext('2d'); y.fillStyle = '#fff'; y.fillRect(0, 0, o.width, o.height); y.drawImage(c, 0, 0, o.width, o.height); return o.toDataURL(type, .9); };
    const restore = old => {
      x.save(); x.resetTransform(); x.drawImage(old, 0, 0, c.width, c.height); x.restore(); has = true;
    };
    return { clear: fit, restore, has: () => has, img: () => out('image/png'), jpg: () => out('image/jpeg') };
  }
  // @document-icons
  const docRows = legacyRows || ((s, again) => s.docs.map((d, i) => {
    const pdf = d.kind === 'pdf', image = ['image','signature'].includes(d.kind);
    const f = selectedDoc(i), img = f && /^data:image\//.test(f.data);
    return `<div tabindex="-1" data-slot="${i}" class="docrow ${f ? 'done' : ''}"><span class="dstate">${documentIcon(d)}${f ? ic('check') : ''}</span>
    <div class="n"><b>${esc(nm(d))}${d.opt ? ` <span class="opt">(${L('Optional, if available', 'वैकल्पिक, अगर हो')})</span>` : again ? '' : ` <span class="small required">(${L('Required','ज़रूरी')})</span>`}</b><small>${f ? esc(f.name) : pdf ? L('PDF only','केवल PDF') : d.kind === 'image' ? L('Photo only','केवल फोटो') : isSig(d) ? L('Sign on screen, or upload a photo', 'स्क्रीन पर साइन करें या फोटो डालें') : L('Clear photo or PDF', 'साफ़ फोटो या PDF')}</small></div>
    <div class="dbtns">${f ? `<button class="sm" data-act="viewDoc" data-arg="${i}">${ic('eye')}${L('View', 'देखें')}</button><button class="sm bad" data-act="discardFile" data-arg="${i}" aria-label="${L('Remove','हटाएँ')} ${esc(nm(d))}">${L('Remove','हटाएँ')}</button>` : ''}${isSig(d) ? `<button class="sm pri" data-act="drawDoc" data-arg="${i}">${ic('pen')}${L('Sign', 'साइन')}</button>` : ''}${pdf ? '' : `<label class="btn sm ${isSig(d) ? '' : 'pri'}">${ic('cam')}${f || again ? L('Retake', 'फिर से') : L('Photo', 'फोटो')}<input type="file" accept="image/*" capture="environment" data-doc="${i}" hidden></label>`}<label class="btn sm">${ic('upload')}${L('File', 'फ़ाइल')}<input type="file" accept="${pdf ? 'application/pdf' : image ? 'image/*' : 'image/*,application/pdf'}" data-doc="${i}" hidden></label></div>${f ? `<div class="dprev">${img ? `<button class="dprevb" data-act="viewDoc" data-arg="${i}" aria-label="${L('Open large', 'बड़ा देखें')}"><img src="${esc(f.data)}" alt="${esc(nm(d))}"></button>` : `<button class="dprevb dpdf" data-act="viewDoc" data-arg="${i}">${ic('file')}<span>PDF · ${esc(f.name)}</span></button>`}</div>` : ''}</div>`;
  }).join(''));
  // @form-begin
  const printRows = s => Object.keys(pending).map(i => {
    const d = pending[i], img = /^data:image\//.test(d.data);
    return `<div tabindex="-1" data-slot="${i}" class="docrow done"><span class="dstate">${documentIcon({en:d.name, icon:img ? 'photo' : 'file'})}${ic('check')}</span><div class="n"><b>${esc(d.name)}</b>${!d.pages ? `<small class="required">${L('Could not count the pages. Please write the number.', 'पेज गिने नहीं जा सके। संख्या लिखें।')}</small>` : ''}</div>
    <div class="dbtns"><button class="sm" data-act="viewDoc" data-arg="${i}">${ic('eye')}${L('View', 'देखें')}</button><button class="sm bad" data-act="discardFile" data-arg="${i}" aria-label="${L('Remove','हटाएँ')} ${esc(d.name)}">${L('Remove','हटाएँ')}</button></div>
    ${img ? `<div class="dprev"><button class="dprevb" data-act="viewDoc" data-arg="${i}" aria-label="${L('Open large', 'बड़ा देखें')}"><img style="max-height:120px" src="${esc(d.data)}" alt=""></button></div>` : ''}
    <div style="flex:1 1 100%;display:flex;gap:10px;flex-wrap:wrap">${img ? '' : `<div style="flex:1 1 80px"><label for="pp${i}">${L('Pages', 'पेज')}</label><input id="pp${i}" data-popt="${i}|pages" inputmode="numeric" maxlength="3" value="${d.pages || ''}"></div>`}<div style="flex:1 1 80px"><label for="pc${i}">${L('Copies', 'कॉपी')}</label><input id="pc${i}" data-popt="${i}|copies" inputmode="numeric" maxlength="3" value="${d.copies || ''}"></div>
    <div style="flex:2 1 170px"><label for="pt${i}">${L('Print type', 'प्रिंट का प्रकार')}</label><select id="pt${i}" data-popt="${i}|print">${PRINT_TYPES.filter(x => s.print[x[0]] > 0).map(([k, en, hi]) => `<option value="${k}" ${k === d.print ? 'selected' : ''}>${L(en, hi)} · ${rupee(s.print[k])}</option>`).join('')}</select></div></div></div>`;
  }).join('');
  function vService() {
    const s = pinnedService; if (!s) { ui.view = 'home'; setTimeout(() => toast(L('This service is not available right now.', 'यह सेवा अभी उपलब्ध नहीं है।')), 0); return vHome(); }
    const withdrawn = !P.services.some(x => x.id === s.id);
    const step = withdrawn ? null : payStep(s), advance = step ? 0 : advanceFor(s, s.fee), pays = step && (s.print || step.adv.need > 0);
    const files = Object.keys(pending).length, need = s.docs.filter(d => !d.opt).length, ready = s.docs.filter((d, i) => !d.opt && pending[i]).length;
    return `<section class="band svchead"><div class="wrap narrow"><button class="sm ghostw" data-act="home">← ${L('Back', 'वापस')}</button>
    <div class="row" style="margin-top:14px;flex-wrap:nowrap"><span class="sico lg">${ic(icOf(s))}</span><div><h1 style="margin:0">${esc(nm(s))}</h1><p style="margin:4px 0 0;opacity:.9">${s.print ? PRINT_TYPES.filter(x => s.print[x[0]] > 0).map(([k, en, hi]) => `${L(en, hi)} <b>${rupee(s.print[k])}</b>`).join(' · ') + ' ' + L('per page', 'प्रति पेज') : `${L('Service fee', 'सेवा शुल्क')} <b>${rupee(s.fee)}</b>. ${L('Government fee, if any, is told before you pay.', 'सरकारी शुल्क (अगर हो) भुगतान से पहले बताया जाएगा।')}`}</p></div></div></div></section>
    <section class="band"><div class="wrap narrow">
    ${withdrawn ? `<p class="note bad" id="withdrawn" role="alert">${L('This service has closed. You cannot send this application.', 'यह सेवा बंद हो गई है। आवेदन नहीं भेज सकते।')}</p>` : ''}
    <div class="card"><div class="sechead"><span class="num">1</span><h3>${s.print ? L('Add files to print', 'प्रिंट के लिए फ़ाइलें जोड़ें') : L('Upload documents', 'दस्तावेज़ अपलोड करें')}</h3><span class="pill">${s.print ? `${files}/20` : `${ready}/${need} ${L('required', 'ज़रूरी')}`}</span></div>
    <p class="small" id="retention">${L('Selecting files does not upload them. The shop uses them only for your application. Documents are scheduled for deletion 30 days after completion. Unfinished requests stay until the shop deletes them. You can ask the shop to delete yours.', 'सिर्फ़ फ़ाइल चुनने से वह अपलोड नहीं होती। दुकान आपके दस्तावेज़ केवल इसी आवेदन के लिए इस्तेमाल करती है। काम पूरा होने के 30 दिन बाद दस्तावेज़ हटाने की व्यवस्था है। अधूरे आवेदन दुकान के हटाने तक रहते हैं। हटवाने के लिए दुकान से संपर्क करें।')}</p>
    ${s.print ? `${printRows(s)}<div class="row" style="margin-top:14px"><label class="btn pri" id="printAdd" tabindex="-1">${ic('upload')}${files ? L('Add more files', 'और फ़ाइलें जोड़ें') : L('Choose files or photos', 'फ़ाइलें या फोटो चुनें')}<input type="file" multiple accept="image/*,application/pdf" data-print hidden></label><label class="btn">${ic('cam')}${L('Take photo', 'फोटो लें')}<input type="file" accept="image/*" capture="environment" data-print hidden></label></div><p class="small muted">${L('Photos and PDF files, up to 5 MB each. You can choose many at once.', 'फोटो और PDF, हर फ़ाइल 5 MB तक। एक साथ कई फ़ाइलें चुन सकते हैं।')}</p>` : docRows(s)}</div>
    <div class="card"><div class="sechead"><span class="num">2</span><h3>${L('Your details', 'आपकी जानकारी')}</h3></div>
    <label for="cm">${L('Mobile number', 'मोबाइल नंबर')}</label><input id="cm" inputmode="tel" maxlength="16" autocomplete="tel">
    ${early && !s.print && !withdrawn && ready===need && Object.values(pending).reduce((n,d)=>n+d.data.length,0)>1800000 ? `<div class="note">
    <p class="small" id="earlyInfo">${L('Ready? Skip this and tap Send below for the quickest receipt. Still filling in details? Upload to the shop’s Drive now. Only Send submits. Unsent files go to Drive trash at cleanup after 30 minutes.', 'तैयार हैं? जल्दी रसीद के लिए इसे छोड़कर नीचे भेजें दबाएँ। जानकारी भर रहे हैं तो अभी दुकान के Drive पर अपलोड कर सकते हैं। आवेदन केवल भेजें दबाने पर जमा होगा। बिना जमा की फ़ाइलें 30 मिनट बाद सफ़ाई पर ट्रैश में जाएँगी।')}</p>
    <button type="button" aria-describedby="earlyInfo" data-act="earlyUpload">${L('Upload now','अभी अपलोड करें')}</button>
    <span role="status" id="earlyStatus" class="small"></span></div>` : ''}
    <label for="cn">${L('Full name', 'पूरा नाम')}</label><input id="cn" autocomplete="name">
    <label for="cnote">${s.print ? L('Paper size, both sides, photo size or anything else (optional)', 'पेपर साइज़, दोनों तरफ़, फोटो साइज़ या कुछ और (वैकल्पिक)') : L('Anything we should know? (optional)', 'कुछ बताना है? (वैकल्पिक)')}</label><textarea id="cnote" rows="2"></textarea><input id="cweb" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" class="hp"></div>
    ${pays ? `<div id="paymentPanel" tabindex="-1">${payCard(step)}</div>` : ''}
    <div class="card"><div class="sechead"><span class="num">${pays ? 4 : 3}</span><h3>${L('Agree and send', 'सहमति दें और भेजें')}</h3></div>
    ${saveChoice("csave")}
    ${s.print ? `<p class="note" id="printTotal" aria-live="polite">${printSum(s)}</p>` : advance > 0 ? `<p class="note" id="advanceInfo">${advance < s.fee ? L('After sending, pay an advance of ', 'भेजने के बाद अग्रिम भुगतान करें: ') + `<b>${rupee(advance)}</b>. ` + L('We fill your form once it is received. You pay the balance after you check and sign the form.', 'यह मिलने पर हम आपका फॉर्म भरेंगे। बाकी राशि फॉर्म जाँचकर साइन करने के बाद देनी है।') : L('After sending, pay the service fee of ', 'भेजने के बाद सेवा शुल्क का भुगतान करें: ') + `<b>${rupee(advance)}</b>. ` + L('We fill your form once it is received.', 'यह मिलने पर हम आपका फॉर्म भरेंगे।')}</p>` : ''}
    <label class="chk"><input type="checkbox" id="cok"><span>${esc(L(...CONSENT_UP))}</span></label>
    <p></p><button ${withdrawn ? 'disabled' : ''} class="pri big" data-act="submitReq" style="width:100%">${pays ? L('Send form and payment', 'फॉर्म और भुगतान भेजें') : L('Send documents', 'दस्तावेज़ भेजें')}</button></div></div></section>
    <div class="actionbar"><span>${s.print ? `<b>${files}</b> ${L('files added', 'फ़ाइलें जोड़ीं')}` : `<b>${ready}/${need}</b> ${L('required documents ready', 'ज़रूरी दस्तावेज़ तैयार')}`}</span><button ${withdrawn ? 'disabled' : ''} class="pri" data-act="submitReq">${L('Send', 'भेजें')}</button></div>`;
  }
  if (service) return vService();
  // @form-end
  // @tracking-begin
  const NEXT_C = { new: ['Documents sent. Waiting for the shop to confirm receipt.', 'दस्तावेज़ भेज दिए गए हैं। दुकान की पुष्टि का इंतज़ार है।'], review: ['The shop has received your documents. Your form is under review.', 'दुकान को आपके दस्तावेज़ मिल गए हैं। आपके फॉर्म की जाँच जारी है।'], correction: ['Please fix the documents below and send them again.', 'नीचे दिए दस्तावेज़ ठीक करके फिर से भेजें।'], preview: ['Your form is ready. Please check it and sign below.', 'आपका फॉर्म तैयार है। जाँचें और नीचे साइन करें।'], signed: ['Thank you for signing. Please pay to continue.', 'साइन के लिए धन्यवाद। आगे बढ़ने के लिए भुगतान करें।'], paid: ['Payment sent. The shop will confirm it and submit your form.', 'भुगतान भेजा गया। दुकान पुष्टि करके फॉर्म जमा करेगी।'], submitted: ['Your form is submitted on the government portal.', 'आपका फॉर्म सरकारी पोर्टल पर जमा हो गया।'], done: ['All done. Thank you!', 'काम पूरा हुआ। धन्यवाद!'] };
  if (R.print) Object.assign(NEXT_C, { new: ['Files sent. The shop will print them.', 'फ़ाइलें भेज दी गईं। दुकान प्रिंट निकालेगी।'], review: ['The shop has your files and is printing them.', 'दुकान को फ़ाइलें मिल गईं, प्रिंट निकल रहे हैं।'], signed: ['Your prints are ready. Pay the balance here or at the shop, then collect them.', 'आपके प्रिंट तैयार हैं। बाकी राशि यहाँ या दुकान पर देकर ले जाएँ।'], paid: ['Payment sent. The shop will confirm it.', 'भुगतान भेजा गया। दुकान पुष्टि करेगी।'] });
  const nextTone = s => ({ correction: 'warn', preview: 'gold', signed: 'gold' })[s] || '';
  const r = R;
  const s = { docs: r.svcDocs || (svcById(r.svc) || { docs: [] }).docs };
  const adv = r.adv, balance = r.due ?? r.fee, asked = ['new', 'review', 'correction'].includes(r.status) ? adv?.state : '';
  let main = '';
  if (r.status === 'correction') {
    main = `<div class="card"><h3>${L('Please correct', 'कृपया सुधार करें')}</h3><div class="note bad">${esc(r.msg)}</div>${s ? docRows(s, true) : ''}<p></p><button class="pri big" data-act="resend">${L('Send again', 'फिर से भेजें')}</button></div>`;
  } else if (r.status === 'preview') {
    main = `<div class="card"><h3>${L('Check your form', 'अपना फॉर्म जाँचें')}</h3>${r.msg ? `<div class="note"><b>${L('Message from shop', 'दुकान से संदेश')}:</b> ${esc(r.msg)}</div>` : ''}
    ${formTable(r.form)}${r.preview ? `<p><b>${L('Form preview', 'फॉर्म का प्रीव्यू')}</b></p><div class="thumbs">${fileTile(r.preview, 'custFile', 'preview')}</div>` : ''}</div>
    <div class="card"><h3>${L('Approve and sign', 'स्वीकार करें और साइन करें')}</h3>
    <p class="row sp" id="approvalFee"><b>${L('Final fee', 'अंतिम शुल्क')}</b><strong class="fee">${rupee(r.fee)}</strong></p>
    ${adv?.state === 'ok' ? `<p class="row sp"><span>${L('Advance received', 'अग्रिम मिला')}</span><span>${rupee(adv.amount)}</span></p><p class="row sp" id="approvalDue"><b>${balance < 0 ? L('Refund due', 'वापसी बाकी') : L('Balance to pay after signing', 'साइन के बाद देनी है')}</b><strong class="fee">${rupee(Math.abs(balance))}</strong></p>` : ''}
    <label>${L('Sign with your finger', 'उंगली से साइन करें')}</label><canvas class="sig" id="sig"></canvas><div class="row" style="margin-top:8px"><button class="sm" data-act="clearSig">${L('Clear', 'मिटाएँ')}</button></div>
    <label for="sname">${L('Type your full name', 'अपना पूरा नाम लिखें')}</label><input id="sname">
    <label class="chk"><input type="checkbox" id="sok"><span>${esc(L(...CONSENT_SIGN))}</span></label>
    <p></p><div class="row"><button class="pri big" data-act="sign">${ic('pen')}${L('Approve and sign', 'स्वीकार करें और साइन करें')}</button><button class="bad" data-act="issue">${L('Something is wrong', 'कुछ गलत है')}</button></div>
    <div id="issueBox" hidden><label for="itext">${L('What should we change?', 'क्या बदलना है?')}</label><textarea id="itext"></textarea><p></p><button data-act="sendIssue">${L('Send to shop', 'दुकान को भेजें')}</button></div></div>`;
  } else if (r.status === 'signed') {
    main = (r.payBad ? `<div class="note bad"><b>${L('The shop could not find your payment', 'दुकान को आपका भुगतान नहीं मिला')}</b> (UTR ${esc(r.payBad.utr)})${r.payBad.why ? ': ' + esc(r.payBad.why) : ''}. ${L('Please check the UTR and try again, or contact the shop.', 'कृपया UTR जाँचकर फिर से भेजें, या दुकान से संपर्क करें।')}</div>` : '') + `<div id="paymentPanel">${payCard(r)}</div>`;
  } else if (r.status === 'paid') {
    main = r.pay.ok ? `<div class="card"><h3>${L('Payment confirmed', 'भुगतान की पुष्टि हो गई')}</h3><p>${rupee(r.pay.received ?? r.fee)} · ${r.pay.mode === 'advance' ? L('Advance', 'अग्रिम') : r.pay.utr === 'CASH' ? L('Cash', 'नकद') : esc(r.pay.utr || 'UPI')}</p></div>` : r.pay.unknown ? `<div class="card">${L('The shop needs to verify the previous payment. Please contact the shop before paying again.', 'पिछले भुगतान की जाँच बाकी है। दोबारा भुगतान से पहले दुकान से संपर्क करें।')}</div>` : r.pay.adjustment ? `<div class="card">${L('Received', 'मिला')} ${rupee(r.pay.received)}. ${r.fee > r.pay.received ? L('Balance due', 'बाकी') : L('Refund due', 'वापसी बाकी')} ${rupee(Math.abs(r.fee - r.pay.received))}. ${L('Please contact the shop.', 'दुकान से संपर्क करें।')}</div>` : `<div class="card"><h3>${L('Payment sent', 'भुगतान भेजा गया')}</h3>${r.pay.utr ? `<p>UTR: <b>${esc(r.pay.utr)}</b></p>` : ''}${r.pay.proof ? `<p>✓ ${L('Payment screenshot sent', 'भुगतान का स्क्रीनशॉट भेजा गया')}</p>` : ''}<p class="muted small">${L('The shop will check it and confirm.', 'दुकान जाँचकर पुष्टि करेगी।')}</p></div>`;
  } else if (r.status === 'submitted' || r.status === 'done') {
    main = (r.status === 'done' && P.shop.review ? `<div class="card reviewcard">${ic('star')}<div><b>${L('Happy with our service?', 'हमारी सेवा पसंद आई?')}</b><p class="muted small" style="margin:2px 0 8px">${L('Please rate us on Google. It takes one minute and helps other people find us.', 'कृपया Google पर हमें रेटिंग दें। एक मिनट लगेगा और दूसरों को हमें ढूँढने में मदद मिलेगी।')}</p><a class="btn pri sm" href="${esc(P.shop.review)}" target="_blank" rel="noopener">${ic('star')}${L('Rate us on Google', 'Google पर रेटिंग दें')}</a></div></div>` : '') + `<div class="card">${r.appNo ? `<p class="muted" style="margin:0">${L('Application number', 'आवेदन क्रमांक')}</p><div class="big">${esc(r.appNo)}</div>` : ''}${r.msg ? `<div class="note">${esc(r.msg)}</div>` : ''}${r.receipt && !r.purged ? `<p><b>${L('Receipt / certificate', 'रसीद / प्रमाण पत्र')}</b></p><div class="thumbs">${fileTile(r.receipt, 'custFile', 'receipt')}</div>` : ''}</div>`;
  }
  if (r.print && r.msg && ['signed', 'paid'].includes(r.status)) main = `<div class="note"><b>${L('Message from shop', 'दुकान से संदेश')}:</b> ${esc(r.msg)}</div>` + main;
  if (asked === 'due') {
    main = (adv.bad ? `<div class="note bad"><b>${L('The shop could not find your advance payment', 'दुकान को आपका अग्रिम भुगतान नहीं मिला')}</b>${adv.bad.utr ? ` (UTR ${esc(adv.bad.utr)})` : ''}${adv.bad.why ? ': ' + esc(adv.bad.why) : ''}. ${L('Please check and send it again, or contact the shop.', 'कृपया जाँचकर फिर से भेजें, या दुकान से संपर्क करें।')}</div>` : '') + `<div id="paymentPanel">${payCard(r)}</div>` + main;
  } else if (asked === 'claimed') {
    main = `<div class="card" id="advanceSent"><h3>${L('Advance sent', 'अग्रिम भुगतान भेजा गया')} <span class="fee">${rupee(adv.amount)}</span></h3>${adv.utr ? `<p>UTR: <b>${esc(adv.utr)}</b></p>` : ''}${adv.proof ? `<p>✓ ${L('Payment screenshot sent', 'भुगतान का स्क्रीनशॉट भेजा गया')}</p>` : ''}<p class="muted small">${r.print ? L('The shop will check it, then print your files.', 'दुकान इसे जाँचकर प्रिंट निकालेगी।') : L('The shop will check it, then fill your form.', 'दुकान इसे जाँचकर आपका फॉर्म भरेगी।')}</p></div>` + main;
  } else if (asked === 'ok') {
    main = `<div class="card" id="advancePaid"><h3>✓ ${L('Advance received', 'अग्रिम मिल गया')} <span class="fee">${rupee(adv.amount)}</span></h3><p class="muted small">${r.print ? L('The shop is printing your files. We will show here when they are ready to collect.', 'दुकान प्रिंट निकाल रही है। तैयार होने पर यहाँ दिखेगा।') : L('The shop is working on your form. You will check and sign it, then pay the balance.', 'दुकान आपके फॉर्म पर काम कर रही है। आप उसे जाँचकर साइन करेंगे, फिर बाकी राशि देंगे।')}</p></div>` + main;
  }
  const nextText = r.status === 'correction' ? NEXT_C.correction : asked === 'due' && r.print ? ['Pay the advance below. We print your files after we receive it.', 'नीचे अग्रिम भुगतान करें। मिलने पर हम प्रिंट निकालेंगे।'] : asked === 'claimed' && r.print ? ['Advance sent. The shop will confirm it and print your files.', 'अग्रिम भुगतान भेजा गया। दुकान पुष्टि करके प्रिंट निकालेगी।'] : asked === 'due' ? ['Pay the advance below. We fill your form after we receive it.', 'नीचे अग्रिम भुगतान करें। मिलने पर हम आपका फॉर्म भरेंगे।']
    : asked === 'claimed' ? ['Advance sent. The shop will confirm it and fill your form.', 'अग्रिम भुगतान भेजा गया। दुकान पुष्टि करके आपका फॉर्म भरेगी।'] : NEXT_C[r.status];
  return `<section class="band"><div class="wrap narrow"><div class="row sp"><button class="sm" data-act="home">← ${L('Back', 'वापस')}</button><button class="sm" data-act="forget" data-arg="${esc(r.id)}">${L("Forget on device","डिवाइस से हटाएँ")}</button><button class="sm" data-act="refresh">${ic('refresh')}${L('Refresh', 'रीफ़्रेश')}</button></div>
  <div class="card" style="margin-top:14px"><div class="row sp" style="align-items:flex-start"><div><p class="muted small" style="margin:0">${L('Request ID', 'आवेदन संख्या')}</p><div class="big">${esc(r.id)}</div></div>${chip(r)}</div>
  <h2 style="margin:10px 0 2px">${esc(nm(r.svcName))}</h2><p class="muted" style="margin:0">${esc(r.name)} · ${esc(r.mobile)}${RK ? ` · ${L('Code', 'कोड')} <b>${esc(RK)}</b>` : ''}</p></div>
  <div class="nextbox ${asked === 'due' && r.status !== 'correction' ? 'gold' : nextTone(r.status)}">${esc(L(...(r.status === 'paid' && r.pay && r.pay.ok && r.print ? ['Paid. Your prints are ready, collect them at the shop.', 'भुगतान हो गया। प्रिंट तैयार हैं, दुकान से ले जाएँ।'] : r.status === 'paid' && r.pay && r.pay.ok ? ['Payment confirmed. Portal submission is pending.', 'भुगतान की पुष्टि हो गई। पोर्टल पर आवेदन जमा करना बाकी है।'] : r.status === 'paid' && (r.pay?.adjustment || r.pay?.unknown) ? ['Contact the shop about your payment.', 'भुगतान के बारे में दुकान से संपर्क करें।'] : nextText)))}</div>
  ${main}
  <div class="card"><h3>${L('Progress', 'प्रगति')}</h3>${timeline(r)}</div>
  ${r.sign ? `<div class="card"><h3>${L('Your approval', 'आपकी स्वीकृति')}</h3>${r.sigImg ? `<img class="sigimg" src="${esc(r.sigImg)}" alt="">` : ''}<p class="muted small">${esc(r.sign.name)} · ${esc(fmt(r.sign.at))}</p>${r.ack ? `<button class="pri" data-act="viewAck">${L('View my approval copy', 'मेरी स्वीकृति की कॉपी देखें')}</button>` : ''}</div>` : ''}
  ${voidNote(r)}
  <div class="card"><h3>${r.print ? L('Files to print', 'प्रिंट की फ़ाइलें') : L('Documents you sent', 'आपके भेजे दस्तावेज़')}</h3>${r.purged ? `<p class="muted">${L('Deleted 30 days after completion, as promised.', 'वादे के अनुसार काम पूरा होने के 30 दिन बाद हटा दिए गए।')}</p>` : `<ul class="plain">${r.docs.map(d => `<li>${ic('file')}${r.print ? `<span>${esc(d.name)}<br><small class="muted">${esc(printText(r, d.label))}</small></span>` : esc(trDoc(d.label) || d.label)}</li>`).join('')}</ul>`}</div></div></section>`;
  // @tracking-end

}
