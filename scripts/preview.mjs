// Render the actual panel and diff with synthetic data. No workspace or credentials required.
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const sample = `@@ -1,17 +1,20 @@
 export function shippingCost(cart) {
   const { subtotal, destination } = cart
-  const limit = 50
+  const limit = freeShippingLimit(destination)
${' '}
-  if (subtotal > limit) return 0
+  if (subtotal >= limit) return 0
   return shippingRate(destination)
 }
${' '}
+function freeShippingLimit(country) {
+  return country === 'CA' ? 75 : 50
+}
+
 function shippingRate(country) {
   switch (country) {
     case 'CA':
-      return 10
+      return 12
     default:
       return 5
   }
 }`
const groups = [
  [
    'checkout',
    ['src/shipping.js', 'src/cart.js', 'tests/shipping.test.js', 'README.md'],
  ],
  [
    'storefront',
    ['components/Cart.tsx', 'components/Shipping.tsx', 'styles/cart.css'],
  ],
  ['docs', ['guides/delivery.md']],
].map(([repo, paths]) => ({
  repo,
  files: paths.map((path, i) => ({
    path,
    repo,
    status: repo === 'docs' ? '?' : i === (repo === 'checkout' ? 3 : 2) ? 'A' : 'M',
  })),
}))
const id = JSON.stringify(['checkout', 'src/shipping.js'])
const data = {
  scan: {
    groups,
    rootName: 'shop',
    rootPath: '/demo/shop',
    workspaceId: 'demo',
    expanded: null,
    selected: id,
  },
  preview: { id, patch: sample, workspaceId: 'demo' },
  chats: [{ title: 'Checkout review', id: 'a0b2c4' }],
  notes: [
    {
      key: '1',
      id,
      side: 'new',
      line: 5,
      code: '  if (subtotal >= limit) return 0',
      text: 'Add a test for a subtotal exactly at the limit.',
    },
    {
      key: '2',
      id: JSON.stringify(['storefront', 'components/Cart.tsx']),
      side: 'new',
      line: 18,
      code: '<Cart />',
      text: 'Check narrow screens.',
    },
  ],
}
const ru = process.argv.includes('--ru')
if (ru) {
  data.notes[0].text =
    'Добавь тест для суммы заказа, равной порогу бесплатной доставки.'
  data.notes[1].text = 'Проверь корзину на узком экране.'
  data.chats[0].title = 'Ревью корзины'
}
const dir = mkdtempSync(join(tmpdir(), 'review-preview-'))
function frame(name) {
  const read = (f) => readFileSync(f, 'utf8')
  const script = `<script>Object.defineProperty(navigator,'language',{value:'${process.argv.includes('--ru') ? 'ru-RU' : 'en-US'}'});const fixtures=${JSON.stringify(data)};window.orca={document:{get:async()=>{}},plugin:{on(k,fn){this[k]=fn},request:async (k,p)=>{if(k==='scan'&&Object.values(p).includes(undefined))throw Error('Invalid scan input');if(k==='scan'&&p.comparison)fixtures.scan.comparison=p.comparison;if(k==='markReviewed')return p.mark?'reviewed':'';if(k==='reviewVisible'){window.ack=p.token;return true}if(k==='setRepoHidden'){const names=new Set(fixtures.scan.hiddenRepos);if(p.hidden)names.add(p.repo);else names.delete(p.repo);return fixtures.scan.hiddenRepos=[...names]}if(k==='sortFolders'){const orders=new Map(fixtures.scan.orders);orders.set(p.scope,p.order);fixtures.scan.orders=[...orders];return true}return fixtures[k]}}}</script>`
  return read(name + '.html')
    .replace(
      '<script src="i18n.js"></script>',
      () => script + '<script>' + read('i18n.js') + '</script>',
    )
    .replace(
      '<script src="' +
        (name === 'index' ? 'panel' : 'diff') +
        '.js"></script>',
      () =>
        '<script>' +
        read(name === 'index' ? 'panel.js' : 'diff.js') +
        '</script>',
    )
}
try {
  for (const f of ['index', 'diff'])
    writeFileSync(join(dir, f + '.html'), frame(f))
  const page = join(dir, 'demo.html')
  writeFileSync(
    page,
    `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{overflow:hidden;display:grid;grid-template-columns:1fr 360px;background:#19191c;margin:0}iframe{width:100%;height:100vh;border:0}iframe+iframe{border-left:1px solid #444}</style><iframe src="diff.html"></iframe><iframe src="index.html"></iframe>
 <script>window.onload=()=>setTimeout(async ()=>{
 const [diff,panel]=[...document.querySelectorAll('iframe')].map(e=>e.contentDocument)
 if(!diff.querySelector('main article')||panel.querySelectorAll('.file').length!==8)return
 const frame=diff.defaultView
 window.onunhandledrejection=e=>document.title=e.reason.message;window.onerror=m=>document.title=m
 await frame.orca.plugin.changed({workspaceId:'demo',token:'visible'})
 if(frame.ack!=='visible')return
 const changeButton=id=>diff.getElementById(id).click()
 document.title='test-next';changeButton('next')
 if(!diff.querySelector('.row.jump')||!diff.getElementById('counter').textContent.startsWith('1 /'))return
 document.title='test-prev';changeButton('prev')
 if(diff.getElementById('counter').textContent.startsWith('1 /'))return
 const lines=diff.querySelectorAll('.row > span:last-child > code')
 lines[1].dispatchEvent(new MouseEvent('mousedown',{bubbles:true}))
 frame.getSelection().setBaseAndExtent(lines[1],0,lines[5],1)
 lines[5].dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))
 if(diff.activeElement.tagName!=='TEXTAREA'||diff.querySelectorAll('.selectedLines').length!==5||!diff.querySelector('aside small').textContent.includes('2–6'))return
 diff.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
 if(diff.querySelector('.selectedLines'))return
 const mark=diff.querySelector('#mark')
 await mark.onclick()
 if(mark.dataset.state!=='reviewed')return
 const initial=frame.orca.plugin.request
 frame.orca.plugin.request=async(k,p)=>k==='preview'?{...await initial(k,p),available:true,review:'reviewed',patch:p.since?'@@ -1,13 +1,13 @@'+String.fromCharCode(10)+[...Array(12).fill(' same'),'-before','+after'].join(String.fromCharCode(10)):(await initial(k,p)).patch}:initial(k,p)
 document.title='test-since';changeButton('since')
 await new Promise(resolve=>setTimeout(resolve,10))
 if(diff.getElementById('since').getAttribute('aria-pressed')!=='true'||!diff.querySelector('.red'))return
 document.title='test-foldContext';changeButton('foldContext')
 if(!diff.querySelector('.row[hidden]'))return
 diff.querySelector('.gap').click()
 if(diff.querySelector('.row[hidden]'))return
 document.title='test-foldContext';changeButton('foldContext')
 document.title='test-gitMode';changeButton('gitMode')
 await new Promise(resolve=>setTimeout(resolve,10))
 await mark.onclick()
 if(mark.dataset.state!=='')return
 frame.orca.plugin.request=initial
 const notify=(path,review)=>panel.defaultView.orca.plugin.reviewChanged({id:JSON.stringify(['checkout',path]),workspaceId:'demo',review})
 notify('src/cart.js','changed')
 notify('src/shipping.js','reviewed')
 if(!panel.querySelector('.reviewState.changed')||!panel.querySelector('.reviewState.reviewed'))return
 if(panel.querySelectorAll('.views button[aria-label][title] svg').length!==2)return
 for(const toggle of panel.querySelectorAll('summary > .subtree')){
   const count=toggle.parentElement.querySelector('small')
   if(Math.abs(count.getBoundingClientRect().left-toggle.getBoundingClientRect().right-5)>1)return
 }
 const checkStatus=()=>[...panel.querySelectorAll('.fileRow')].every(row=>{
   const status=row.querySelector('.copyPath + b[data-s]:last-child')
   return status && status.getBoundingClientRect().left>status.previousElementSibling.getBoundingClientRect().right
 })
 if(!checkStatus())return
 const click=s=>panel.querySelector(s).click()
 const copied=[]
 panel.execCommand=cmd=>cmd==='copy' && copied.push(panel.activeElement.value)
 if(panel.defaultView.getComputedStyle(panel.querySelector('.copyPath')).visibility!=='hidden')return
 click('.repo .copyPath'); click('.folder .copyPath'); click('.fileRow .copyPath')
 if(panel.querySelector('details:not([open])')||copied.join('|')!=='/demo/shop/checkout|/demo/shop/checkout/src|/demo/shop/checkout/src/shipping.js')return
 click('#fold');if(panel.querySelector('details[open]'))return
 click('#expand');if(panel.querySelector('details:not([open])'))return
 click('#listView');if(panel.querySelector('.folder')||!checkStatus())return
 panel.querySelector('.fileRow .copyPath').dispatchEvent(new MouseEvent('click',{shiftKey:true,cancelable:true,bubbles:true}))
 if(copied.at(-1)!=='checkout/src/shipping.js')return
 click('#treeView');click('.badge');if(!panel.querySelector('dialog[open] .entry'))return
 click('.close')
 const tick=()=>new Promise(resolve=>setTimeout(resolve,10))
 window.onunhandledrejection=e=>document.title=e.reason.message; const drag=async(selector)=>{document.title=selector
   const [first,second]=panel.querySelectorAll(selector)
   const transfer=new DataTransfer()
   const fire=(row,type)=>row.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer,clientY:Math.floor(second.getBoundingClientRect().bottom)-1}))
   fire(first,'dragstart');fire(second,'dragover')
   if(!second.classList.contains('dropBelow'))throw Error('Missing drop indicator')
   fire(second,'drop');await tick()
   if(panel.querySelector(selector).dataset.name!==second.dataset.name)throw Error('Move failed')
 }
 const untracked=panel.querySelector('.fileRow[data-status="?"] .file')
 if(!untracked||panel.defaultView.getComputedStyle(untracked).color!=='rgb(255, 133, 133)')throw Error('Untracked color')
 for(const id of ['masterBase','headBase']){
   click('#'+id);await tick()
   if(panel.getElementById(id).getAttribute('aria-pressed')!=='true')throw Error('Comparison switch')
 }
 const repoBody=()=>panel.querySelector('.repo').nextElementSibling
 if(!repoBody().querySelector(':scope > details > .folder')||panel.querySelector('summary.group'))throw Error('Expected folders directly under repository')
 await drag('.folder')
 await drag('.repo')
 document.title='refresh';click('#refresh');await tick()
 if(panel.querySelector('.repo').dataset.name!=='storefront')return
 click('#listView')
 if(!repoBody().querySelector(':scope > .fileRow')||repoBody().querySelector('details'))throw Error('Expected flat file list under repository')
 if(panel.querySelector('.repo').dataset.name!=='storefront')return
 const undo=async selector=>{
   panel.querySelector(selector).dispatchEvent(new KeyboardEvent('keydown',{altKey:true,key:'ArrowDown',bubbles:true}))
   await tick()
 }
 document.title='undo';await undo('.repo');click('#treeView')
 if(panel.querySelector('.folder').dataset.name!=='tests')return
 await undo('.folder')
 if(panel.querySelector('.folder').dataset.name!=='src'||panel.querySelector('.repo').dataset.name!=='checkout')return
 if(panel.querySelectorAll('.repo > .hideRepo').length!==3 || panel.querySelectorAll('.hideRepo').length!==3)return
 click('.repo .hideRepo');await tick()
 click('#listView');click('#refresh');await tick()
 if(panel.querySelectorAll('.repo').length!==2 || panel.querySelector('[data-name="checkout"]'))return
 if(!panel.querySelector('main + #hiddenRepos summary'))return
 const pinned=()=>Math.abs(panel.querySelector('#hiddenRepos').getBoundingClientRect().bottom-panel.defaultView.innerHeight)<1
 if(!pinned())return
 const edges=[...panel.querySelectorAll('summary > small')].map(node=>node.getBoundingClientRect().right)
 if(edges.length<3 || Math.max(...edges)-Math.min(...edges)>1)return
 click('#hiddenRepos summary');click('.restoreRepo');await tick()
 if(panel.querySelector('.repo').dataset.name!=='checkout'||panel.querySelector('#hiddenRepos details'))return
 for(let i=0;i<3;i++){click('.hideRepo');await tick()}
 if(!pinned()||panel.querySelector('.repo')||panel.querySelectorAll('.restoreRepo').length!==3)return
 click('#hiddenRepos summary')
 for(let i=0;i<3;i++){click('.restoreRepo');await tick()}
 click('#treeView')
 if(panel.querySelectorAll('.file').length!==8 || panel.querySelector('.folder .hideRepo'))return
 if(location.hash==='#notes'){
   click('#listView')
   diff.getElementById('review').click()
   if(diff.querySelectorAll('#queue article').length!==2 || diff.getElementById('queue').hidden)return
 }
 notify('src/cart.js','changed');notify('src/shipping.js','reviewed');await mark.onclick()
 document.title='PASS'
 },100)</script>`,
  )
  const flags = [
    '--headless',
    '--disable-gpu',
    '--allow-file-access-from-files',
    '--no-first-run',
    '--disable-background-networking',
    '--user-data-dir=' + join(dir, 'profile'),
    '--window-size=1440,900',
    '--virtual-time-budget=700',
  ]
  for (const view of ['review', 'notes']) {
    const launch = (...args) =>
      execFileSync(
        process.env.CHROME || 'google-chrome',
        [...flags, ...args, 'file://' + page + '#' + view],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      )
    assert.match(launch('--dump-dom'), /<title>PASS<\/title>/)
    if (process.argv.includes('--capture')) {
      const file = view + (ru ? '-ru' : '') + '.png'
      launch('--screenshot=' + join(process.cwd(), 'docs/images', file))
    }
  }
  console.log('Demo passed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
