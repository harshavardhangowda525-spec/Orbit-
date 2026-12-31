/**
 * Orbit's logo film (made in Blender, design/logos), when the app opens: once each time, over the page that loads behind it.
 * Plain script, so it is there before the app itself is. Not for alerts, links and customers' pages, people who asked for
 * less motion, or businesses with their own brand. A tap skips it; a slow connection never waits for it.
 */
const FILM = 2075;
const script = `(function(){try{
var o=document.getElementById('opening'),l=location;
if(!/^\\/(bridge|login)?\\/?$/.test(l.pathname)||l.search||l.hash||sessionStorage.getItem('orbit:opened')||localStorage.getItem('orbit:own-brand')||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
sessionStorage.setItem('orbit:opened','1');
var done=0,end=function(){if(done)return;done=1;o.className='out';setTimeout(function(){o.className='';o.textContent=''},380)};
var c=navigator.connection;if(c&&(c.saveData||/2g|3g/.test(c.effectiveType||'')))return;
var i=new Image(),late=setTimeout(function(){end();i.onload=null;i.src=''},1800);
i.alt='';i.onload=function(){clearTimeout(late);if(!done){o.appendChild(i);setTimeout(end,${FILM}+350)}};i.onerror=end;
o.className='on';o.onclick=end;i.src='/icons/orbit-open.webp';
}catch(e){}})()`;

export function Opening() {
  return (
    <>
      <div id="opening" aria-hidden="true" data-testid="opening" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: '' }} />
      <script dangerouslySetInnerHTML={{ __html: script }} />
    </>
  );
}
