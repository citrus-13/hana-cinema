import {recommendNext} from './next-in-series.mjs?v=1';
const root=document.querySelector('#root');
let catalog, pending, route='', panel;
const load=()=> {
  if (catalog) return Promise.resolve(catalog);
  if (pending) return pending;
  pending=Promise.resolve().then(async()=>{
    const embedded=document.querySelector('#rana-library');
    if(embedded) return JSON.parse(embedded.textContent).films;
    const response=await fetch(new URL('./catalog.json',location.href),{credentials:'omit',cache:'no-cache'});
    if(!response.ok) throw Error('catalog unavailable');
    return (await response.json()).films;
  }).then(rows=>catalog=rows).catch(()=>null).finally(()=>{pending=null});
  return pending;
};
if(root){
  function update(){
    const id=location.hash.match(/^#\/watch\/([a-zA-Z0-9_-]+)(?:\?|$)/)?.[1];
    if(!id){route='';panel?.remove();panel=null;return;}
    const anchor=root.querySelector('.wrap.similar');
    if(!anchor) return;
    if(panel?.isConnected && route===id && panel.nextElementSibling===anchor) return;
    panel?.remove();panel=null;route=id;
    if(anchor.dataset.ranaNextChecked===id) return;
    anchor.dataset.ranaNextChecked=id;
    void load().then(rows=>{
      if(!rows || route!==id || !anchor.isConnected || location.hash.match(/^#\/watch\/([a-zA-Z0-9_-]+)(?:\?|$)/)?.[1]!==id) return;
      const next=recommendNext(rows.find(f=>f.id===id),rows);
      if(!next) return;
      panel=document.createElement('section');
      panel.className='wrap rana-next';
      panel.setAttribute('aria-label',next.label+'推荐');
      const heading=document.createElement('h2');
      heading.textContent=next.label+'推荐';
      const link=document.createElement('a');
      link.href='#/watch/'+next.item.id;
      const title=document.createElement('strong');
      title.textContent=next.item.title;
      const meta=document.createElement('span');
      meta.textContent=[next.item.year,next.item.kind].filter(Boolean).join(' · ');
      const arrow=document.createElement('span');
      arrow.textContent='→';arrow.setAttribute('aria-hidden','true');
      link.append(title,meta,arrow);
      panel.append(heading,link);
      anchor.before(panel);
    });
  }
  const observer=new MutationObserver(update);
  observer.observe(root,{childList:true,subtree:true});
  window.addEventListener('hashchange',update);
  update();
}
