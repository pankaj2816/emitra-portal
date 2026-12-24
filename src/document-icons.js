// Shared by the owner picker and the two on-demand upload views.
// All SVG geometry is local. Only a short preset key is saved with a document.
const documentIcons = [
  ['family','Jan Aadhaar','जन आधार',/jan\s*aa?dh|जन\s*आधार/i,'#7c319c','#f5e6fc',
    '<circle cx="10" cy="11" r="3"/><circle cx="22" cy="11" r="3"/><circle cx="16" cy="17" r="2.5"/><path d="M4 23v-2a6 6 0 0 1 7-6m17 8v-2a6 6 0 0 0-7-6m-10 11v-1a5 5 0 0 1 10 0v1"/>'],
  ['aadhaar','Aadhaar','आधार',/\baa?dh+aa?r|आधार/i,'#a83818','#fff0d8',
    '<path d="M6 16a10 10 0 0 1 20 0v4M6 20v-1m4 5c1-3 0-5 1-9a5 5 0 0 1 10 1c0 3-1 7 2 9M14 27c2-4 1-7 2-11m2 5c0 2 0 4 1 6"/><path stroke="#ed8500" d="M16 2v1M5 6l1 1m20 0 1-1"/>'],
  ['pan','PAN card','पैन कार्ड',/\bpan(?:\s*card)?\b|पैन/i,'#124c9c','#e3eeff',
    '<rect x="2" y="6" width="28" height="20" rx="3"/><circle cx="9" cy="15" r="2.4"/><path d="M5 22a4 4 0 0 1 8 0m3-2h10"/><text x="15" y="16" fill="currentColor" stroke="none" font-size="6" font-weight="900" font-family="Arial,sans-serif">PAN</text>'],
  ['home','Address proof','पते का प्रमाण',/address|domicile|पते|निवास/i,'#16644a','#dcf6eb',
    '<path d="M3 15 16 4l13 11m-23-2v14h20V13M13 27v-9h6v9"/>'],
  ['bank','Bank / passbook','बैंक / पासबुक',/bank|pass\s*book|बैंक|पासबुक/i,'#005874','#d8f4ff',
    '<path d="m3 12 13-8 13 8H3Zm4 4v7m6-7v7m6-7v7m6-7v7M4 27h24"/>'],
  ['photo','Photo','फोटो',/photo|portrait|फोटो|फ़ोटो/i,'#a92361','#ffe4f0',
    '<rect x="5" y="3" width="22" height="26" rx="3"/><circle cx="16" cy="12" r="4"/><path d="M9 24a7 7 0 0 1 14 0Z"/>'],
  ['sign','Signature','हस्ताक्षर',/sign(?:ature)?\b|हस्ताक्षर|साइन/i,'#613bb0','#efe8ff',
    '<path d="M4 24l2-7L20 3l5 5-14 14-7 2Zm13-18 5 5M5 28h22m-12-5c5-9 3 3 8-3 1-1 2 2 5 0"/>'],
  ['school','Marksheet','अंकतालिका',/mark\s*sheet|school|qualification|अंक|विद्यालय/i,'#303ca3','#e7eaff',
    '<path d="m2 12 14-7 14 7-14 7L2 12Zm5 3v7q9 7 18 0v-7m4-2v10"/>'],
  ['certificate','Certificate','प्रमाण पत्र',/certificate|birth|प्रमाण|जन्म/i,'#946000','#fff3cc',
    '<path d="M14 25H5V4h22v13M10 10h12m-12 5h5m3 9-1 5 4-2 4 2-1-5"/><circle cx="21" cy="20" r="5"/>'],
  ['bill','Bill / receipt','बिल / रसीद',/bill|receipt|बिल|रसीद/i,'#00684e','#d6f6ed',
    '<path d="M6 4h20v24l-5-3-5 3-5-3-5 3Z M12 9h8m-8 4h8m-5-4c4 1 4 7-3 7l6 5"/>'],
  ['ration','Ration card','राशन कार्ड',/ration\s*card|राशन/i,'#755119','#f9eddb',
    '<rect x="4" y="5" width="24" height="22" rx="3"/><path d="M16 23V11m0 10q-5 0-6-5 6 0 6 5Zm0-4q5 0 6-5-6 0-6 5Z"/>'],
  ['id','Other ID','अन्य पहचान पत्र',/passport|voter|licen[cs]e|identity|पहचान|मतदाता/i,'#175c80','#e1f3fa',
    '<rect x="3" y="6" width="26" height="20" rx="3"/><circle cx="11" cy="14" r="3"/><path d="M6 22a5 5 0 0 1 10 0m3-9h6m-6 5h5"/>'],
  ['file','Document','दस्तावेज़',/.*/,'#495467','#eef1f6',
    '<path d="M7 3h12l7 7v19H7zM18 3v8h8M12 17h9m-9 5h7"/>']
];
function documentIcon(d) {
  const key=d.icon || (d.kind==='signature'?'sign':'');
  const selected=documentIcons.find(x=>x[0]===key) || documentIcons.find(x=>x[3].test(d.en+' '+(d.hi||'')));
  const [id,,,,color,bg,shape]=selected;
  return `<svg class="doc-icon" data-icon="${id}" viewBox="0 0 32 32" width="38" height="38" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" style="color:${color};background:${bg};border-radius:10px;padding:3px">${shape}</svg>`;
}
