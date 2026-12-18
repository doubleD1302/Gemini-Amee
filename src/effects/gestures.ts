import { themes, type Theme } from '../music/art';

type Gesture = 'click' | 'enter' | 'open' | 'add' | 'type';
const folderEvent = 'amee:folder-feedback';
export function folderFeedback(action: 'open' | 'add', target?: Element | null) {
  const row = target || document.querySelector('.project-sidebar-row.active .project-pick');
  const anchor = row?.getClientRects().length ? row : document.querySelector('.topbar-project-pill');
  anchor?.dispatchEvent(new CustomEvent(folderEvent,{ detail: action, bubbles: true }));
}

type Toggles = { clicks: boolean; typing: boolean; folders: boolean };

// Only animate small, short-lived elements. No fullscreen event canvas or
// continuously running loop. Use the target's top layer for dialogs/popovers.
export function listenForGestures(vivid: boolean, theme: Theme, prefs: Toggles) {
  const colors = themes[theme].colors;
  const active = new Set<HTMLElement>();
  const events = new AbortController();
  const options = { capture: true, signal: events.signal };
  const textField = (el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement =>
    (el instanceof HTMLTextAreaElement && !el.matches('.preview-editor-textarea') ||
     el instanceof HTMLInputElement && (el.type === 'text' || el.type === 'search')) &&
    !el.readOnly && !el.disabled;

  function effect(target: Element, action: Gesture, x: number, y: number, width = 0) {
    const parent = target.closest('dialog[open], :popover-open') ?? document.body;
    const origin = document.createElement('span');
    origin.className = 'work-gesture';
    origin.dataset.gesture = action;
    origin.setAttribute('aria-hidden','true');
    origin.style.left = x+'px';
    origin.style.top = y+'px';
    if (active.size >= 10) {
      const oldest = active.values().next().value!;
      oldest.remove();
      active.delete(oldest);
    }
    active.add(origin);
    parent.appendChild(origin);
    const click = action === 'click', type = action === 'type';
    const duration = (type ? 265 : click ? 415 : action==='add' ? 890 : 655)*(vivid ? 1.12 : .91);
    const reach = (vivid ? 1 : .75)*(click ? 26 : 38);
    const life = origin.animate([{opacity: .96}, {opacity: .92,offset:.29}, {opacity:0}], {duration,fill:'forwards'});
    life.onfinish = life.oncancel = () => { active.delete(origin); origin.remove(); };
    function mark(kind: string, color: string, frames: Keyframe[], ms = duration) {
      const part = document.createElement('i');
      part.className = kind;
      part.style.color = color;
      origin.appendChild(part);
      part.animate(frames,{duration: ms, easing:'cubic-bezier(.17,.68,.25,1)', fill:'forwards'});
      return part;
    }
    if (width) {
      const centered = action==='enter' || type;
      const sweep = mark('work-sweep',colors[1],[
        { transform:'scaleX(.025)' }, { transform:'scaleX(1)',offset:.68 }, {transform:'scaleX(1)',opacity:0},
      ]);
      sweep.style.width = width+'px';
      if (centered) {
        sweep.style.left = -width/2+'px';
        sweep.style.transformOrigin = 'center';
      }
      if (type) return;
      if (action==='enter') {
        for (const side of [-1,1]) {
          mark('work-tip',colors[side===1 ? 0 : 3],[
            {transform:'translateX(0) scale(.42)'}, {transform:'translateX('+side*width*.49+'px) scale(1.2)'},
          ],duration*.82);
        }
      }
    }
    if (theme==='tide' || action==='open' || click && theme==='galaxy') {
      const tilt = theme==='galaxy' ? 'rotate(-28deg) scaleY(.48)' : theme==='tide' ? 'scaleY(.61)' : '';
      for (let i=0;i<(vivid ? 2 : 1);i++) {
        mark('work-ring',colors[i+1],[
          {transform:tilt+' scale(.13)'}, {transform:tilt+' scale('+(reach/14-i*.49)+')',opacity:0},
        ]);
      }
    }
    const count = (action==='add' ? 10 : click ? 5 : 7)+(vivid ? 3 : 0);
    for (let i=0;i<count;i++) {
      const a = action==='enter' ? -Math.PI*(i+.5)/count : Math.PI*2*i/count-.61;
      const angle = a*180/Math.PI;
      const r = reach*(.67+.33*Math.cos(5*i));
      const dx = r*Math.cos(a), dy = r*Math.sin(a);
      const start = 'rotate('+angle+'deg) scale(.4)';
      const end = 'translate('+dx+'px,'+dy+'px) rotate('+(angle+(theme==='blossom'?95:0))+'deg)';
      mark('work-speck '+theme,colors[i%4],[
        {transform:start}, {transform:end+' scale(1)',offset:.68}, {transform:end+' scale(.22)',opacity:0},
      ],duration*(.78+.22*(i%3)/2));
    }
  }

  if (prefs.clicks) document.addEventListener('click', event => {
    const el = event.target;
    if (!(el instanceof Element) || !event.detail || event.button !== 0 ||
        el.closest(':disabled,[aria-disabled=true],.st-stage,.draft-view,.draft-3d,canvas,.preview-editor-textarea')) return;
    if (prefs.folders && el.closest('.folder-row[aria-expanded=false]')) return;
    effect(el,'click',event.clientX,event.clientY);
  },options);
  if (prefs.folders) {
    document.addEventListener(folderEvent, event => {
      if (!(event.target instanceof Element)) return;
      const target = event.target;
      const rect = target.getBoundingClientRect();
      const icon = target.querySelector('.folder-ico, svg')?.getBoundingClientRect();
      const x = icon ? icon.left+icon.width/2 : rect.left+12;
      effect(target,(event as CustomEvent<'open'|'add'>).detail,x,rect.top+rect.height/2,rect.right-x);
    },options);
  }
  if (prefs.typing) {
    document.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.repeat || event.isComposing || event.keyCode===229 ||
          event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || !textField(event.target)) return;
      const field = event.target;
      const edge = field.parentElement?.querySelector(':scope > .typing-edge');
      const rect = (edge?.parentElement || field).getBoundingClientRect();
      effect(field,'enter',rect.left+rect.width/2,rect.top,rect.width*.95);
    },options);
    let last = -Infinity;
    document.addEventListener('input', event => {
      const field = event.target;
      if (!textField(field) || field.parentElement?.querySelector(':scope > .typing-edge')) return;
      if (performance.now()-last<86) return;
      last = performance.now();
      const rect = field.getBoundingClientRect();
      effect(field,'type',rect.left+rect.width/2,rect.bottom,Math.min(230,rect.width));
    },options);
  }
  return () => {
    events.abort();
    for (const origin of active) origin.remove();
    active.clear();
  };
}
