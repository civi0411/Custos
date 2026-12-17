import { daemonClient } from '@/api/daemon_client';
import { stageRegistry } from './StageRegistry';
import type { StageArtifact, StageHost } from '@/types/stage';

const MAX_ATTACH_CHARS = 8192;

export type StageBridgeMessage =
  | { kind: 'error'; message: string }
  | { kind: 'attachContext'; label: string; text: string }
  | { kind: 'requestAction'; actionId: string; input?: unknown }
  | { kind: 'storage.get'; id: string | number; key: string }
  | { kind: 'storage.set'; id?: string | number; key: string; valueJson: string }
  | { kind: 'selectElement'; tag: string; selector: string; text?: string; rect?: { top: number; left: number; width: number; height: number } };

/**
 * Strict schema validation & normalization for opaque-sandbox postMessage payloads (Law L1 + L6).
 */
export function parseStageBridgeMessage(raw: unknown): StageBridgeMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, any>;

  if (obj.type === 'custos-artifact-error' || obj.method === 'custos/error') {
    const message = String(obj.message ?? obj.params?.message ?? '').trim();
    return message ? { kind: 'error', message } : null;
  }

  const method = typeof obj.method === 'string' ? obj.method : '';
  const params = obj.params && typeof obj.params === 'object' ? obj.params : {};

  if (method === 'custos/attachContext') {
    const text = typeof params.text === 'string' ? params.text.trim() : '';
    if (!text) return null;
    const label = String(params.label || 'Artifact Selection').slice(0, 120);
    return { kind: 'attachContext', label, text: text.slice(0, MAX_ATTACH_CHARS) };
  }

  if (method === 'custos/requestAction') {
    const actionId = typeof params.actionId === 'string' ? params.actionId.trim() : '';
    if (!actionId || actionId.length > 120) return null;
    return { kind: 'requestAction', actionId, input: params.input };
  }

  if (method === 'custos/storage.get') {
    const key = typeof params.key === 'string' ? params.key.trim() : '';
    if (!key || (obj.id !== undefined && typeof obj.id !== 'string' && typeof obj.id !== 'number')) return null;
    if (obj.id === undefined) return null;
    return { kind: 'storage.get', id: obj.id, key };
  }

  if (method === 'custos/storage.set') {
    const key = typeof params.key === 'string' ? params.key.trim() : '';
    if (!key) return null;
    const valueJson =
      typeof params.valueJson === 'string'
        ? params.valueJson
        : JSON.stringify(params.value ?? null);
    return {
      kind: 'storage.set',
      id: typeof obj.id === 'string' || typeof obj.id === 'number' ? obj.id : undefined,
      key,
      valueJson,
    };
  }

  if (method === 'custos/selectElement') {
    const tag = String(params.tag || 'element').toLowerCase().slice(0, 40);
    const selector = String(params.selector || tag).slice(0, 240);
    const text = typeof params.text === 'string' ? params.text.trim().slice(0, 240) : undefined;
    const rawRect = params.rect;
    const rect =
      rawRect &&
      typeof rawRect === 'object' &&
      Number.isFinite(rawRect.top) &&
      Number.isFinite(rawRect.left) &&
      Number.isFinite(rawRect.width) &&
      Number.isFinite(rawRect.height) &&
      rawRect.width > 0 &&
      rawRect.height > 0
        ? {
            top: Number(rawRect.top),
            left: Number(rawRect.left),
            width: Number(rawRect.width),
            height: Number(rawRect.height),
          }
        : undefined;
    if (rawRect !== undefined && !rect) return null;
    return { kind: 'selectElement', tag, selector, text, rect };
  }

  return null;
}

export async function dispatchStageBridgeMessage(
  msg: StageBridgeMessage,
  ctx: {
    artifact: StageArtifact | null;
    enabledWorkbenches: string[];
    host: StageHost;
    sourceWindow?: Window | null;
    onError: (msg: string) => void;
    onPickElement?: () => void;
  },
): Promise<void> {
  if (msg.kind === 'error') {
    ctx.onError(msg.message);
    return;
  }

  if (!ctx.artifact) return;

  if (msg.kind === 'attachContext') {
    ctx.host.attachContext(msg.label, msg.text, ctx.artifact.sessionId);
    return;
  }

  if (msg.kind === 'selectElement') {
    const preview = msg.text ? ` "${msg.text}"` : '';
    ctx.host.askAgent(
      `Edit element \`${msg.selector}\` (<${msg.tag}>${preview}) in "${ctx.artifact.title}" (v${ctx.artifact.version}): `,
      ctx.artifact.sessionId,
    );
    ctx.onPickElement?.();
    return;
  }

  if (msg.kind === 'storage.get') {
    try {
      const res = await daemonClient.shared.getArtifactKv(ctx.artifact.artifactId, msg.key);
      let parsed: unknown = null;
      if (typeof res.value_json === 'string') {
        try {
          parsed = JSON.parse(res.value_json);
        } catch {
          parsed = res.value_json;
        }
      }
      ctx.sourceWindow?.postMessage({ jsonrpc: '2.0', id: msg.id, result: { value: parsed } }, '*');
    } catch (e) {
      ctx.sourceWindow?.postMessage(
        { jsonrpc: '2.0', id: msg.id, error: { message: e instanceof Error ? e.message : String(e) } },
        '*',
      );
    }
    return;
  }

  if (msg.kind === 'storage.set') {
    try {
      await daemonClient.shared.setArtifactKv(ctx.artifact.artifactId, msg.key, msg.valueJson);
      if (msg.id !== undefined) {
        ctx.sourceWindow?.postMessage({ jsonrpc: '2.0', id: msg.id, result: { saved: true } }, '*');
      }
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      ctx.host.toast(errMsg);
      if (msg.id !== undefined) {
        ctx.sourceWindow?.postMessage({ jsonrpc: '2.0', id: msg.id, error: { message: errMsg } }, '*');
      }
    }
    return;
  }

  if (msg.kind === 'requestAction') {
    const resolved = stageRegistry.resolveActions(ctx.artifact, ctx.enabledWorkbenches);
    const match = resolved.find((entry) => entry.action.id === msg.actionId);
    if (!match) {
      ctx.host.toast(`Blocked unregistered Stage action '${msg.actionId}'`);
      return;
    }
    if (match.locked) {
      ctx.host.toast(`Enable ${match.workbenchId} workbench pod to run '${match.action.label}'`);
      return;
    }
    // Bridge-requested actions ALWAYS require explicit human ConfirmBar approval
    const approved = await ctx.host.confirm({
      title: match.action.label,
      summary: match.action.summary(ctx.artifact, msg.input),
      confirmLabel: match.action.label,
    });
    if (!approved) return;
    await match.action.run(ctx.artifact, ctx.host, msg.input);
  }
}

export const STAGE_BRIDGE_IFRAME_SCRIPT = `<script>
(function(){
  if(window.__custosBridgeReady)return;window.__custosBridgeReady=true;
  window.addEventListener('error',function(e){parent.postMessage({type:'custos-artifact-error',message:String(e.message||'Runtime error')},'*');});
  window.addEventListener('unhandledrejection',function(e){parent.postMessage({type:'custos-artifact-error',message:String((e.reason&&e.reason.message)||e.reason||'Unhandled rejection')},'*');});
  var seq=0,pending={},pickerOn=false,hlBox=null;
  window.custos={
    attachContext:function(label,text){parent.postMessage({jsonrpc:'2.0',method:'custos/attachContext',params:{label:label,text:text}},'*');},
    requestAction:function(actionId,input){parent.postMessage({jsonrpc:'2.0',method:'custos/requestAction',params:{actionId:actionId,input:input}},'*');},
    storage:{
      get:function(key){return new Promise(function(res,rej){var id='kv_'+(++seq);pending[id]={res:res,rej:rej};parent.postMessage({jsonrpc:'2.0',id:id,method:'custos/storage.get',params:{key:key}},'*');});},
      set:function(key,val){return new Promise(function(res,rej){var id='kv_'+(++seq);pending[id]={res:res,rej:rej};parent.postMessage({jsonrpc:'2.0',id:id,method:'custos/storage.set',params:{key:key,value:val}},'*');});}
    }
  };
  function cssPath(el){
    if(!el||el.nodeType!==1)return '';
    if(el.id)return '#'+el.id;
    var parts=[];var cur=el;
    while(cur&&cur.nodeType===1&&cur!==document.body&&parts.length<4){
      var s=cur.tagName.toLowerCase();
      if(cur.classList&&cur.classList.length){s+='.'+Array.from(cur.classList).slice(0,2).join('.');}
      parts.unshift(s);cur=cur.parentElement;
    }
    return parts.join(' > ')||el.tagName.toLowerCase();
  }
  function setPicker(on){
    pickerOn=!!on;
    document.body.style.cursor=pickerOn?'crosshair':'';
    if(!pickerOn&&hlBox&&hlBox.parentNode){hlBox.parentNode.removeChild(hlBox);hlBox=null;}
  }
  window.addEventListener('message',function(ev){
    var d=ev.data;if(!d||typeof d!=='object')return;
    if(d.id&&pending[d.id]){var p=pending[d.id];delete pending[d.id];if(d.error)p.rej(new Error(d.error.message||'KV error'));else p.res(d.result&&d.result.value);return;}
    if(d.method==='custos/picker'){setPicker(d.params&&d.params.enabled);return;}
    if(d.method==='custos/theme'&&d.params){
      var root=document.documentElement;var dark=!!d.params.isDark;
      root.classList.toggle('dark',dark);root.classList.toggle('light',!dark);
      root.style.colorScheme=dark?'dark':'light';
      if(d.params.tokens&&typeof d.params.tokens==='object'){
        Object.keys(d.params.tokens).forEach(function(k){root.style.setProperty(k,d.params.tokens[k]);});
      }
    }
  });
  document.addEventListener('mouseover',function(e){
    if(!pickerOn||!e.target||e.target===hlBox)return;
    if(!hlBox){hlBox=document.createElement('div');hlBox.style.cssText='position:fixed;pointer-events:none;border:2px solid var(--accent,#f59e0b);background:rgba(245,158,11,0.12);z-index:999999;border-radius:3px;transition:all 60ms;';document.body.appendChild(hlBox);}
    var r=e.target.getBoundingClientRect();
    hlBox.style.left=r.left+'px';hlBox.style.top=r.top+'px';hlBox.style.width=r.width+'px';hlBox.style.height=r.height+'px';
  },true);
  document.addEventListener('click',function(e){
    if(!pickerOn)return;
    e.preventDefault();e.stopPropagation();
    var el=e.target;var br=el.getBoundingClientRect();setPicker(false);
    parent.postMessage({jsonrpc:'2.0',method:'custos/selectElement',params:{tag:el.tagName||'',selector:cssPath(el),text:(el.innerText||'').trim().slice(0,120),rect:{top:br.top,left:br.left,width:br.width,height:br.height}}},'*');
  },true);
})();
</script>`;
