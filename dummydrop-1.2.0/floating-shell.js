(function(){function e(e){return e==null||typeof e==`function`?{main:e}:e}function t(e){return{width:Math.max(280,Math.min(400,e.width-16)),height:Math.max(240,Math.min(592,e.height-16))}}function n(e,t,n){let r=Math.max(8,n.width-t.width-8),i=Math.max(8,n.height-t.height-8);return{x:Math.round(Math.min(Math.max(e.x,8),r)),y:Math.round(Math.min(Math.max(e.y,8),i))}}function r(e,t){return n({x:e.width-t.width-24,y:72},t,e)}var i={ArrowLeft:{x:-1,y:0},ArrowRight:{x:1,y:0},ArrowUp:{x:0,y:-1},ArrowDown:{x:0,y:1}};function a(e,t,n){let r=i[t];if(!r)return null;let a=n?48:12;return{x:e.x+r.x*a,y:e.y+r.y*a}}function o(e){return typeof e==`object`&&!!e&&Number.isFinite(e.x)&&Number.isFinite(e.y)}var s=`dummydrop-floating`,c=`
  :host { all: initial; }
  * { box-sizing: border-box; }
  button { font: inherit; color: inherit; }
  .launcher {
    position: fixed; width: 48px; height: 48px; padding: 0; border: 0; border-radius: 14px;
    cursor: grab; touch-action: none; background: transparent;
    box-shadow: 0 8px 24px rgba(20,22,40,.35), 0 1px 3px rgba(20,22,40,.3);
    transition: transform 120ms ease, box-shadow 120ms ease;
  }
  .launcher:hover { transform: scale(1.06); }
  .launcher:active, .launcher.dragging { cursor: grabbing; transform: scale(1.02); }
  .launcher svg { display: block; width: 100%; height: 100%; border-radius: 14px; pointer-events: none; }
  .launcher:focus-visible, .bar:focus-visible, .bar button:focus-visible { outline: 2px solid #7b7bef; outline-offset: 2px; }
  .panel {
    position: fixed; display: flex; flex-direction: column; overflow: hidden; border-radius: 14px;
    background: #fff; border: 1px solid rgba(120,124,150,.35);
    box-shadow: 0 18px 48px rgba(20,22,40,.38), 0 2px 8px rgba(20,22,40,.25);
    transition: opacity 120ms ease;
  }
  .panel[hidden], .launcher[hidden] { display: none; }
  .panel[data-peek="true"] { opacity: .3; }
  .bar {
    flex: none; height: 32px; display: flex; align-items: center; gap: 6px; padding: 0 6px 0 12px;
    background: #f1f2f7; color: #3b4054; font: 600 12px/1 system-ui, 'Segoe UI', sans-serif; cursor: grab;
    touch-action: none; user-select: none; border-bottom: 1px solid rgba(120,124,150,.3);
  }
  .bar.dragging { cursor: grabbing; }
  .grip { width: 14px; height: 14px; opacity: .55; flex: none; }
  .title { flex: 1; }
  .bar button {
    width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px; background: transparent; cursor: pointer;
    display: grid; place-items: center; font-size: 16px; line-height: 1;
  }
  .bar button:hover { background: rgba(120,124,150,.22); }
  iframe { flex: 1; width: 100%; border: 0; display: block; background: #fff; }
  .panel.dragging iframe { pointer-events: none; }
  @media (prefers-color-scheme: dark) {
    .panel { background: #14151a; border-color: rgba(160,166,200,.28); }
    .bar { background: #1f2029; color: #d4d7e4; border-bottom-color: rgba(160,166,200,.22); }
    iframe { background: #14151a; }
  }
  @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`,l=`<svg viewBox="0 0 128 128" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7676EB"/><stop offset="1" stop-color="#4A4AC4"/></linearGradient>
  </defs>
  <rect width="128" height="128" rx="30" fill="url(#bg)"/>
  <rect x="26" y="90" width="76" height="12" rx="6" fill="#fff" fill-opacity=".28"/>
  <path d="M64 16c17 20 28 34 28 49a28 28 0 0 1-56 0c0-15 11-29 28-49Z" fill="#fff"/>
</svg>`,u=`<svg class="grip" viewBox="0 0 16 16" aria-hidden="true" focusable="false" fill="currentColor">
  <circle cx="5" cy="3" r="1.4"/><circle cx="11" cy="3" r="1.4"/><circle cx="5" cy="8" r="1.4"/><circle cx="11" cy="8" r="1.4"/><circle cx="5" cy="13" r="1.4"/><circle cx="11" cy="13" r="1.4"/>
</svg>`,d=class{opts;doc;host=null;launcher;panel;bar;frame=null;point=null;opened=!1;onResize=()=>this.layout();constructor(e){this.opts=e,this.doc=e.doc}get isOpen(){return this.opened}get isMounted(){return this.host?.isConnected===!0}get frameWindow(){return this.frame?.contentWindow??null}async mount(e=!0){if(this.host)return;let t=await this.opts.store.load().catch(()=>null),n=this.doc.createElement(s);n.style.cssText=`all: initial !important; position: fixed !important; inset: 0 auto auto 0 !important; width: 0 !important; height: 0 !important; margin: 0 !important; padding: 0 !important; border: 0 !important; overflow: visible !important; background: transparent !important; display: block !important; z-index: 2147483647 !important;`;let r=n.attachShadow({mode:this.opts.shadowMode??`closed`}),i=this.doc.createElement(`style`);i.textContent=c,this.launcher=this.doc.createElement(`button`),this.launcher.type=`button`,this.launcher.className=`launcher`,this.launcher.setAttribute(`aria-label`,`Open DummyDrop`),this.launcher.title=`DummyDrop. Click to open, drag to move`,this.launcher.innerHTML=l,this.panel=this.doc.createElement(`div`),this.panel.className=`panel`,this.panel.setAttribute(`role`,`dialog`),this.panel.setAttribute(`aria-label`,`DummyDrop`),this.panel.hidden=!0,this.bar=this.doc.createElement(`div`),this.bar.className=`bar`,this.bar.tabIndex=0,this.bar.setAttribute(`role`,`group`),this.bar.setAttribute(`aria-label`,`Move DummyDrop. Drag, or use the arrow keys (hold Shift for bigger steps)`),this.bar.innerHTML=`${u}<span class="title">DummyDrop</span>`;let a=this.button(`Collapse to icon`,`–`,()=>this.collapse()),o=this.button(`Close DummyDrop`,`×`,()=>this.destroy());this.bar.append(a,o),this.panel.append(this.bar),r.append(i,this.launcher,this.panel),this.doc.documentElement.appendChild(n),this.host=n;try{n.popover=`manual`,n.showPopover()}catch{}this.point=t??null,this.wireDrag(this.launcher,`launcher`),this.wireDrag(this.bar,`bar`),this.bar.addEventListener(`keydown`,e=>this.onBarKey(e)),this.launcher.addEventListener(`click`,e=>{this.suppressClick?(e.preventDefault(),this.suppressClick=!1):this.expand()}),this.doc.defaultView?.addEventListener(`resize`,this.onResize),this.layout(),e&&this.expand()}expand(){this.host&&(this.ensureFrame(),this.opened=!0,this.panel.hidden=!1,this.launcher.hidden=!0,this.layout())}collapse(){this.host&&(this.opened=!1,this.panel.hidden=!0,this.panel.removeAttribute(`data-peek`),this.launcher.hidden=!1,this.layout(),this.launcher.focus({preventScroll:!0}))}toggle(){this.opened?this.collapse():this.expand()}peek(e){this.host&&(e&&this.opened?this.panel.setAttribute(`data-peek`,`true`):this.panel.removeAttribute(`data-peek`))}destroy(){this.doc.defaultView?.removeEventListener(`resize`,this.onResize),this.host?.remove(),this.host=null,this.frame=null,this.opened=!1,this.opts.onClosed?.()}button(e,t,n){let r=this.doc.createElement(`button`);return r.type=`button`,r.setAttribute(`aria-label`,e),r.title=e,r.textContent=t,r.addEventListener(`click`,n),r.addEventListener(`pointerdown`,e=>e.stopPropagation()),r}ensureFrame(){if(this.frame)return;let e=this.doc.createElement(`iframe`);e.title=`DummyDrop`,e.src=this.opts.frameUrl,this.frame=e,this.panel.append(e)}viewport(){let e=this.doc.defaultView;return{width:e?.innerWidth??1024,height:e?.innerHeight??768}}box(){return this.opened?t(this.viewport()):{width:48,height:48}}layout(){if(!this.host)return;let e=this.viewport(),i=this.box(),a=n(this.point??r(e,t(e)),i,e);this.point=a,this.opened?(this.panel.style.left=`${a.x}px`,this.panel.style.top=`${a.y}px`,this.panel.style.width=`${i.width}px`,this.panel.style.height=`${i.height}px`):(this.launcher.style.left=`${a.x}px`,this.launcher.style.top=`${a.y}px`)}persist(){this.point&&this.opts.store.save(this.point)}suppressClick=!1;wireDrag(e,t){let n=null,r=!1;e.addEventListener(`pointerdown`,t=>{t.button===0&&(n={px:t.clientX,py:t.clientY,origin:{...this.point??{x:0,y:0}}},r=!1,e.setPointerCapture?.(t.pointerId))}),e.addEventListener(`pointermove`,i=>{if(!n)return;let a=i.clientX-n.px,o=i.clientY-n.py;!r&&Math.hypot(a,o)<4||(r||(r=!0,e.classList.add(`dragging`),t===`bar`&&this.panel.classList.add(`dragging`)),this.point={x:n.origin.x+a,y:n.origin.y+o},this.layout())});let i=i=>{n&&=(e.releasePointerCapture?.(i.pointerId),e.classList.remove(`dragging`),this.panel.classList.remove(`dragging`),r&&(this.persist(),t===`launcher`&&(this.suppressClick=!0,setTimeout(()=>this.suppressClick=!1,60))),null)};e.addEventListener(`pointerup`,i),e.addEventListener(`pointercancel`,i)}onBarKey(e){if(e.target!==this.bar)return;let t=a(this.point??{x:0,y:0},e.key,e.shiftKey);t&&(e.preventDefault(),this.point=t,this.layout(),this.persist())}},f=`dd:floating`;function p(e){if(typeof e!=`object`||!e)return!1;let t=e;return t.dd===`floating`&&(t.cmd===`peek`||t.cmd===`close`||t.cmd===`collapse`||t.cmd===`toggle`)}var m=`__ddFloating__`;function h(){try{return!!chrome.runtime?.id}catch{return!1}}var g=e(()=>{let e=globalThis,t=e[m];if(t){if(t.isAlive()){t.toggle();return}try{t.destroy()}catch{}}let n=new d({doc:document,shadowMode:`closed`,frameUrl:chrome.runtime.getURL(`/floating.html`),store:{load:async()=>{let e=(await chrome.storage.local.get(f))[f];return o(e)?e:null},save:e=>void chrome.storage.local.set({[f]:e})},onClosed:()=>{chrome.runtime.onMessage.removeListener(r),delete e[m]}}),r=e=>{p(e)&&(e.cmd===`peek`?n.peek(e.on===!0):e.cmd===`close`?n.destroy():e.cmd===`collapse`?n.collapse():e.cmd===`toggle`&&n.toggle())};chrome.runtime.onMessage.addListener(r),e[m]={toggle:()=>n.toggle(),destroy:()=>n.destroy(),isAlive:h},n.mount(!0)}),_={debug:(...e)=>([...e],void 0),log:(...e)=>([...e],void 0),warn:(...e)=>([...e],void 0),error:(...e)=>([...e],void 0)};return(()=>{let e;try{e=g.main(),e instanceof Promise&&(e=e.catch(e=>{throw _.error(`The unlisted script "floating-shell" crashed on startup!`,e),e}))}catch(e){throw _.error(`The unlisted script "floating-shell" crashed on startup!`,e),e}return e})()})();