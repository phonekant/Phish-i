// This serializer uses only observed fields; source labels never enter the classifier.
const strings=value=>Array.isArray(value)?value.filter(Boolean).map(String):typeof value==='string'&&value.trim()?[value]:[];
const sliceChars=(s,n)=>Array.from(s).slice(0,n).join('');
const singleLine=value=>String(value).split(/[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/u).filter(Boolean).join(' ');
function host(url){const value=String(url).trim().replaceAll('[.]','.').replace(/^hxxp/i,'http');const authority=value.match(/^(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#]*)/i)?.[1];if(!authority)return '';const server=authority.split('@').at(-1);return (server.startsWith('[')?server.slice(1,server.indexOf(']')):server.split(':')[0]).toLowerCase().replace(/\.+$/,'');}
export function prepareEvidence(row,metadata={},formatVersion='observed-email-v2'){
  if(!['observed-email-v2','observed-email-v3'].includes(formatVersion))throw Error('Unsupported email evidence format');
  if(['llm_completed','label_conditioned'].includes(metadata.provenance))return {...row,contextBody:row.body};
  const lines=[];
  if(formatVersion==='observed-email-v3'){const domain=singleLine(metadata.sender_domain||'');if(domain)lines.push('Sender domain: '+sliceChars(domain,255));}
  const reply=String(metadata['Reply-To']||'');const address=reply.match(/<([^<>]+)>/)?.[1]||reply.trim();if(address)lines.push('Reply-To address: '+sliceChars(address,200));
  const parsed=new DOMParser().parseFromString(String(metadata.html||''),'text/html');
  const links=[...parsed.querySelectorAll('a[href]')].map(a=>[a.getAttribute('href'),a.textContent.trim()]);
  const urls=[...strings(metadata.urls),...links.map(x=>x[0])];
  const hosts=[...new Set(urls.map(host).filter(Boolean))].sort();
  if(hosts.length)lines.push('Link destination hosts: '+hosts.slice(0,8).join(', '));
  if(formatVersion==='observed-email-v3'){
    const destinations=[...new Set(urls.map(singleLine).filter(Boolean))].slice(0,8);
    const shortened=destinations.map(url=>Array.from(url).length<=240?url:sliceChars(url,160)+'...'+Array.from(url).slice(-77).join(''));
    if(shortened.length)lines.push('Link destinations: '+shortened.join('; '));
  }
  const mismatches=[];for(const [url,label] of links){const visible=label.includes('://')?label:/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?$/i.test(label)?'https://'+label:'';if(host(visible)&&host(url)&&host(visible)!==host(url))mismatches.push(host(visible)+' -> '+host(url));}
  if(mismatches.length)lines.push('Visible address differs from destination: '+mismatches.slice(0,4).join('; '));
  const names=strings(metadata.attachment_names);if(names.length)lines.push('Attachment names: '+names.slice(0,8).map(n=>Array.from(n).length<=160?n:sliceChars(n,120)+'...'+Array.from(n).slice(-32).join('')).join(', '));
  const auth=metadata.trusted_authentication||{};for(const key of ['spf','dkim','dmarc'])if(['pass','fail'].includes(auth[key]))lines.push('Trusted '+key.toUpperCase()+' result: '+auth[key]);
  return {...row,contextBody:lines.length?'Email evidence (message fields can be spoofed):\n'+lines.join('\n')+'\n\n'+row.body:row.body};
}

export function prepareBaselineLinks(row,metadata={},view=null){
  if(view==null)return row;
  if(!['append_observed_v1','hashed_text_only_v1'].includes(view))throw Error('Unsupported baseline URL view');
  if(['llm_completed','label_conditioned'].includes(metadata.provenance))return {...row,baselineBody:row.body,baselineUrlView:view};
  const parsed=new DOMParser().parseFromString(String(metadata.html||''),'text/html');
  const links=[...parsed.querySelectorAll('a[href]')].map(a=>a.getAttribute('href'));
  const urls=[...new Set([...strings(metadata.urls),...links].map(singleLine).filter(Boolean))];
  const missing=urls.filter(url=>!row.body.includes(url)).slice(0,8);
  const shortened=missing.map(url=>Array.from(url).length<=240?url:sliceChars(url,160)+'...'+Array.from(url).slice(-77).join(''));
  return {...row,baselineBody:shortened.length?row.body+'\n\nObserved link destinations:\n'+shortened.join('\n'):row.body,baselineUrlView:view};
}
