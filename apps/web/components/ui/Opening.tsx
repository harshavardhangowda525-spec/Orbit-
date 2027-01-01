/**
 * Orbit's opening, when the app opens: the logo drawn live in 3D by public/opening.js, once each time, over the page that
 * loads behind it. Plain script, so it is there before the app itself is. Not for alerts, links and customers' pages, people
 * who asked for less motion, or businesses with their own brand. A tap skips it; nobody waits for it if it is late.
 */
const script = `(function(){try{
var o=document.getElementById('opening'),l=location;
if(!/^\\/(bridge|login)?\\/?$/.test(l.pathname)||l.search||l.hash||sessionStorage.getItem('orbit:opened')||localStorage.getItem('orbit:own-brand')||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
sessionStorage.setItem('orbit:opened','1');
var c=navigator.connection,f,w,done=0;if(c&&c.saveData)return;
var end=function(){if(done)return;done=1;clearTimeout(late);o.className='out';setTimeout(function(){o.className='';o.textContent='';if(w)w.terminate()},late?300:0)};
var hear=function(m){if(m==='ready'){clearTimeout(late);if(!done){o.className='on live';setTimeout(end,4200)}}else{late=0;end()}};
var late=setTimeout(end,1800),v=document.createElement('canvas'),d=Math.max(1,window.devicePixelRatio||1),W=innerWidth,H=innerHeight;
o.className='on';o.appendChild(v);
o.onclick=function(){if(/live/.test(o.className)){if(w)w.postMessage('skip');else if(f)f.skip()}else end()};
var page=function(){var s=document.createElement('script');s.onload=function(){f=self.orbitOpening(v,W,H,d,hear)};s.onerror=end;s.src='/opening.js';document.head.appendChild(s)};
var v17=/Version\\/(\\d+).*Safari/.exec(navigator.userAgent);
if(v.transferControlToOffscreen&&window.Worker&&!(v17&&+v17[1]<17)){w=new Worker('/opening.js');w.onerror=end;w.onmessage=function(e){hear(e.data)};var k=v.transferControlToOffscreen();w.postMessage({canvas:k,w:W,h:H,dpr:d},[k])}else page();
}catch(e){}})()`;

export function Opening() {
  return (
    <>
      <div id="opening" aria-hidden="true" data-testid="opening" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: '' }} />
      <script dangerouslySetInnerHTML={{ __html: script }} />
    </>
  );
}
