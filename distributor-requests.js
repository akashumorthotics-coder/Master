/* Lazy-loaded distributor onboarding dialog; independent of the order cart and other modules. */
(() => {
  'use strict';
  const escape = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const api=(action,payload={})=>UMAuth.api(action,payload,{tries:1,timeout:90000});
  const fastMax=2*1024*1024, max=100*1024*1024, chunkMax=4*1024*1024, uid=()=>UMAuth.user?.id||'';
  const dialog=document.createElement('dialog');
  dialog.className='dr-dialog';dialog.setAttribute('aria-labelledby','drTitle');
  dialog.innerHTML='<header class="dr-head"><div><h3 id="drTitle">Distributor requests</h3><p data-dr-subtitle></p></div><button type="button" class="dr-btn" data-dr="close">Close</button></header><div data-dr-main class="dr-body"></div><div class="dr-message" data-dr-message role="status" aria-live="polite" hidden></div>';
  document.body.appendChild(dialog);
  const select=s=>dialog.querySelector(s), main=()=>select('[data-dr-main]');
  const btn=(action,label,attrs='',primary=false)=>'<button class="dr-btn'+(primary?' dr-primary':'')+'" type="button" data-dr="'+action+'" '+attrs+'>'+escape(label)+'</button>';
  const input=(name,label,value='',type='text',extra='')=>'<label>'+escape(label)+'<input name="'+name+'" type="'+type+'" value="'+escape(value)+'" '+extra+'></label>';
  const options=(values,selected,placeholder='Choose…')=>'<option value="">'+escape(placeholder)+'</option>'+values.map(v=>'<option value="'+escape(v)+'"'+(v===selected?' selected':'')+'>'+escape(v)+'</option>').join('');
  const dropdown=(name,label,values,selected)=>'<label>'+escape(label)+'<select name="'+name+'" required>'+options(values,selected)+'</select></label>';
  const textArea=(name,label,value='',required=false,maxLength=1000)=>'<label class="dr-full">'+escape(label)+'<textarea name="'+name+'" maxlength="'+maxLength+'" rows="3" '+(required?'required':'')+'>'+escape(value)+'</textarea></label>';
  let context=null, generation=0, busy=false, states=[], currentRequest=null, requestId='', listing=null, status='', page=1, mode='', uploadDraft=null;
  function message(text='',error=false){const node=select('[data-dr-message]');node.hidden=!text;node.textContent=text;node.classList.toggle('dr-error',error);}
  function title(value,sub=''){select('#drTitle').textContent=value;select('[data-dr-subtitle]').textContent=sub;}
  function current(g){return generation===g && context?.uid===uid() && dialog.open;}
  function setBusy(value){busy=value;dialog.setAttribute('aria-busy',String(value));dialog.querySelectorAll('button, input, select, textarea').forEach(el=>{el.disabled=value;});if(!value)syncTD();}
  function syncTD(){const form=select('form[data-dr-form]');if(!form)return;const td=form.elements.tdApplicable,pct=form.elements.tdPct;if(!td||!pct)return;pct.disabled=busy||td.value!=='Yes';pct.required=td.value==='Yes';pct.closest('label').hidden=td.value!=='Yes';}
  const formatDate=v=>{const d=new Date(v);return Number.isNaN(d.getTime())?'—':new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(d);};
  function fields(d={},admin=false){
    const td=d.tdApplicable||'No',cd=d.cdApplicable||'No';
    return '<div class="dr-fields">'+input('name','Party name',d.name,'text','required maxlength="200"')+input('city','City',d.city,'text','required maxlength="100"')+dropdown('state','State / region',states,d.state)+input('owner','Owner name',d.owner,'text','required maxlength="100"')+input('mobile','Mobile number',d.mobile,'tel','required maxlength="40"')+input('email','Email (optional)',d.email,'email','maxlength="254"')+input('gstin','GSTIN (optional)',d.gstin,'text','maxlength="15"')+dropdown('tdApplicable','TD applicable?', ['No','Yes'],td)+input('tdPct','TD percentage',d.tdPct||'', 'number','min="0.01" max="100" step="0.01"')+dropdown('cdApplicable','CD applicable? (2%)',['No','Yes'],cd)+textArea('address','Full billing / delivery address',d.address,true)+(admin?'': '<label class="dr-full">Supporting document<input type="file" name="attachment" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" required><small>One PDF, JPG or PNG, maximum 100 MB. The file is visible only to you and authorized administrators.</small></label>')+'</div>';
  }
  async function loadStates(admin,g){
    const response=await api('distributorRequestStates',{admin});if(!current(g))return false;states=response.states;
    if(!states.length)throw Error('No states are assigned. Please contact Administration.');return true;
  }
  function readForm(form){
    const value=name=>form.elements[name].value.trim();
    return Object.fromEntries(['name','city','state','owner','mobile','email','gstin','tdApplicable','tdPct','cdApplicable','address'].map(k=>[k,value(k)]));
  }
  function formDraft(){
    mode='create';title('New distributor request','Enter the proposed details for administrator review.');
    requestId=crypto.randomUUID();uploadDraft=null;
    main().innerHTML='<form data-dr-form="create">'+fields()+'<p class="dr-note">Requested TD and CD are not active until an administrator approves the distributor.</p><div class="dr-actions">'+btn('my','My requests')+'<button class="dr-btn dr-primary" type="submit">Submit for approval</button></div></form>';
    syncTD();
  }
  async function create(){
    mode='create';const g=++generation;title('New distributor request','Loading permitted states…');main().innerHTML='<p class="dr-empty">Loading state options…</p>';message();
    setBusy(true);
    try{if(await loadStates(false,g))formDraft();}
    catch(e){if(current(g)){message(e.message,true);main().innerHTML=btn('new','Try again');}}
    finally{if(current(g))setBusy(false);}
  }
  const fileBase64=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Could not read the document.'));reader.readAsDataURL(file);});
  async function submit(form){
    const file=form.elements.attachment.files[0], details=readForm(form);
    if(!file||!file.size||file.size>max||!['application/pdf','image/jpeg','image/png'].includes(file.type)){message('Attach one PDF, JPG or PNG, up to 100 MB.',true);return;}
    const g=generation;setBusy(true);message('Submitting distributor request…');
    try{
      let result;
      if(file.size<=fastMax){
        if(uploadDraft){requestId=crypto.randomUUID();uploadDraft=null;}
        const base64=await fileBase64(file);if(!current(g))return;
        result=await api('distributorRequestSubmit',{requestId,details,document:{name:file.name,mime:file.type,base64}});
      }else{
        const detailsKey=JSON.stringify(details);
        // A retry with the same selected File resumes, but editing the details
        // or selecting a different file starts a new, separately bound request.
        if(uploadDraft&&(uploadDraft.file!==file||uploadDraft.detailsKey!==detailsKey))requestId=crypto.randomUUID();
        uploadDraft={file,detailsKey};
        const document={name:file.name,mime:file.type,bytes:file.size},payload={requestId,details,document};
        message('Preparing private document upload…');
        const begin=await api('distributorRequestUploadBegin',payload);if(!current(g))return;
        if(begin.request)result=begin;
        else{
          let offset=begin.offset;
          const chunk=begin.chunkBytes;
          if(!Number.isSafeInteger(offset)||offset<0||offset>file.size||!Number.isSafeInteger(chunk)||chunk<256*1024||chunk>chunkMax)throw Error('Invalid upload progress. Retry the same request.');
          while(offset<file.size){
            if(!current(g))return;
            message('Uploading document… '+Math.floor(offset/file.size*100)+'% ('+(offset/1048576).toFixed(1)+' / '+(file.size/1048576).toFixed(1)+' MB)');
            const end=Math.min(offset+chunk,file.size),base64=await fileBase64(file.slice(offset,end));
            if(!current(g))return;
            const part=await api('distributorRequestUploadChunk',{requestId,offset,base64});
            if(!current(g))return;
            if(!Number.isSafeInteger(part.offset)||part.offset<=offset||part.offset>end)throw Error('Upload progress changed. Retry the same request.');
            offset=part.offset;
          }
          message('Document uploaded (100%). Saving distributor request…');
          result=await api('distributorRequestUploadFinish',payload);
        }
      }
      if(!current(g))return;
      mode='success';title('Request submitted','Awaiting approval by Administration.');
      main().innerHTML='<div class="dr-success"><strong>'+escape(result.request.original.name)+'</strong><p>Request ID: '+escape(result.request.id)+'</p><p>Your distributor will become available for order punching after approval.</p></div><div class="dr-actions">'+btn('my','View my requests','',true)+btn('close','Done')+'</div>';
      message();showToast('Distributor request submitted.','success');
    }catch(e){if(current(g))message(e.message+' If saving was interrupted, retry the same request.',true);}
    finally{if(current(g))setBusy(false);}
  }
  function listMarkup(r,admin){
    const counts=r.counts||{};
    const filters=['','Pending','Approved','Rejected'];
    return '<div class="dr-list-controls"><label>Status<select data-dr-status>'+options(filters.slice(1),status,'All statuses')+'</select></label><div class="dr-actions">'+(!admin?btn('new','+ New distributor','',true):'')+btn('refresh','Refresh')+'</div></div><div class="dr-stats">'+filters.slice(1).map(s=>'<div><span>'+s+'</span><strong>'+escape(counts[s]||0)+'</strong></div>').join('')+'</div>'+
      (r.items.length?'<div class="dr-scroll"><table class="dr-table"><thead><tr><th>Party / location</th>'+(admin?'<th>Requested by</th>':'')+'<th>Requested on</th><th>TD / CD</th><th>Status</th><th>Action</th></tr></thead><tbody>'+r.items.map(x=>{
        const d=x.approved||x.original;
        return '<tr><td><strong>'+escape(d.name)+'</strong><small>'+escape(d.city+', '+d.state)+'</small>'+(x.customerCode?'<small>'+escape(x.customerCode)+'</small>':'')+'</td>'+(admin?'<td>'+escape(x.submittedByName)+'<small>'+escape(x.submittedById)+'</small></td>':'')+'<td>'+escape(formatDate(x.submittedAt))+'</td><td>'+escape(d.tdPct)+'% / '+escape(d.cdApplicable)+'</td><td><span class="dr-status dr-'+escape(x.status.toLowerCase())+'">'+escape(x.status)+'</span></td><td>'+btn('detail',admin&&x.status==='Pending'?'Review':'View','data-id="'+escape(x.id)+'"')+(!admin&&x.status==='Approved'?btn('use','Punch order','data-code="'+escape(x.customerCode)+'"',true):'')+'</td></tr>';
      }).join('')+'</tbody></table></div>':'<p class="dr-empty">No distributor requests match the selected status.</p>')+
      '<div class="dr-pager"><span>'+escape(r.total)+' requests · Page '+escape(r.page)+' of '+escape(r.pages)+'</span><div class="dr-actions">'+btn('previous','Previous',r.page<=1?'disabled':'')+btn('next','Next',r.page>=r.pages?'disabled':'')+'</div></div>';
  }
  async function list(admin,reset=false){
    mode=admin?'admin':'my';if(reset){status=admin?'Pending':'';page=1;}
    const g=++generation;title(admin?'Distributor approvals':'My distributor requests',admin?'Review, correct or reject proposed distributor details.':'Track approval and begin punching orders for approved distributors.');
    main().innerHTML='<p class="dr-empty">Loading requests…</p>';message();setBusy(true);
    try{
      const result=await api('distributorRequestList',{admin,status,page,size:20});if(!current(g))return;
      listing=result;page=result.page;main().innerHTML=listMarkup(result,admin);
    }catch(e){if(current(g)){message(e.message,true);main().innerHTML=btn('refresh','Retry');}}
    finally{if(current(g)){setBusy(false);if(listing&&mode!=='create'){const prev=select('[data-dr="previous"]'),next=select('[data-dr="next"]');if(prev)prev.disabled=listing.page<=1;if(next)next.disabled=listing.page>=listing.pages;}}}
  }
  function detailBlock(d){
    const pairs=[['Party name',d.name],['City',d.city],['State',d.state],['Owner',d.owner],['Mobile',d.mobile],['Email',d.email],['GSTIN',d.gstin],['Address',d.address],['TD %',d.tdPct+'%'],['CD',d.cdApplicable]];
    return '<dl class="dr-details">'+pairs.map(([k,v])=>'<div><dt>'+escape(k)+'</dt><dd>'+escape(v||'—')+'</dd></div>').join('')+'</dl>';
  }
  async function detail(id){
    const r=listing?.items.find(x=>x.id===id);if(!r)return;currentRequest=r;
    const admin=context.admin, g=++generation, editable=admin&&r.status==='Pending';mode='detail';title(r.original.name,'Request '+r.id+' · '+r.status);message();
    const doc='<div class="dr-doc"><div><strong>Supporting document</strong><p>'+escape(r.documentName)+' · '+escape(r.documentBytes>=1048576?(r.documentBytes/1048576).toFixed(1)+' MB':Math.ceil(r.documentBytes/1024)+' KB')+'</p></div>'+btn('download','Download document')+'</div>';
    const meta='<p class="dr-note">Submitted by '+escape(r.submittedByName)+' on '+escape(formatDate(r.submittedAt))+'</p>';
    if(editable){
      main().innerHTML=meta+doc+'<p class="dr-empty">Loading approved state options…</p>';setBusy(true);
      try{
        if(!await loadStates(true,g))return;
        const defaultCode='D-'+r.id.slice(3).replace(/-/g,'').slice(0,16).toUpperCase();
        main().innerHTML=meta+doc+'<details class="dr-original"><summary>Original submitted details</summary>'+detailBlock(r.original)+'</details><form data-dr-form="approve"><h4>Approved distributor details</h4>'+fields(r.original,true)+'<div class="dr-fields">'+input('customerCode','Distributor code',defaultCode,'text','maxlength="80" required')+textArea('remarks','Admin remarks / rejection reason')+'</div><div class="dr-actions">'+btn('back','Back')+btn('reject','Reject request')+'<button class="dr-btn dr-primary" type="submit">Approve distributor</button></div></form>';
      }catch(e){if(current(g))message(e.message,true);}
      finally{if(current(g))setBusy(false);}
    }else{
      main().innerHTML=meta+doc+'<h4>'+ (r.approved?'Approved details':'Requested details')+'</h4>'+detailBlock(r.approved||r.original)+(r.approved?'<details class="dr-original"><summary>Original submitted details</summary>'+detailBlock(r.original)+'</details>':'')+(r.reviewedAt?'<p class="dr-note">Reviewed '+escape(formatDate(r.reviewedAt))+' by '+escape(r.reviewedById)+'</p>':'')+(r.remarks?'<div class="dr-doc"><div><strong>Admin remarks</strong><p>'+escape(r.remarks)+'</p></div></div>':'')+'<div class="dr-actions">'+btn('back','Back')+(!admin&&r.status==='Approved'?btn('use','Punch order','data-code="'+escape(r.customerCode)+'"',true):'')+'</div>';
    }
  }
  async function decide(approved){
    const form=select('form[data-dr-form="approve"]');if(!form||!currentRequest)return;
    const remarks=form.elements.remarks.value.trim();
    if(!approved&&!remarks){message('Enter a rejection reason in Admin remarks.',true);form.elements.remarks.focus();return;}
    if(approved&&!form.reportValidity())return;
    if(!confirm(approved?'Approve this distributor with the displayed details and pricing? It will become available for order punching.':'Reject this distributor request?'))return;
    const g=generation;setBusy(true);message(approved?'Approving distributor…':'Rejecting request…');
    try{
      const r=await api('distributorRequestDecide',{id:currentRequest.id,decision:approved?'Approved':'Rejected',details:approved?readForm(form):undefined,customerCode:form.elements.customerCode.value.trim(),remarks});
      if(!current(g))return;
      showToast(r.alreadyDecided?'This request was already '+r.request.status.toLowerCase()+'.':'Distributor request '+r.request.status.toLowerCase()+'.','success');
      await list(true,false);
    }catch(e){if(current(g))message(e.message,true);}
    finally{if(current(g))setBusy(false);}
  }
  async function download(){
    const g=generation;setBusy(true);message('Downloading document…');
    try{
      const payload={id:currentRequest.id,admin:context.admin};
      let r=await api('distributorRequestDocument',payload);
      if(!current(g))return;
      const name=r.name,mime=r.mime,decode=base64=>Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),parts=[];
      if(r.chunked){
        const total=r.total;
        if(!Number.isSafeInteger(total)||total!==currentRequest.documentBytes||total>max||total<=fastMax)throw Error('Invalid document size.');
        let offset=0;
        while(offset<total){
          if(!current(g))return;
          if(!r.chunked||r.total!==total||r.offset!==offset||r.name!==name||r.mime!==mime||!Number.isSafeInteger(r.nextOffset)||r.nextOffset<=offset||r.nextOffset>total||r.nextOffset-offset>chunkMax)throw Error('Invalid document download progress.');
          const bytes=decode(r.base64);
          if(bytes.length!==r.nextOffset-offset)throw Error('Incomplete document download.');
          parts.push(bytes);offset=r.nextOffset;
          message('Downloading document… '+Math.floor(offset/total*100)+'%');
          if(offset<total)r=await api('distributorRequestDocument',{...payload,offset});
        }
      }else parts.push(decode(r.base64));
      if(!current(g))return;
      const url=URL.createObjectURL(new Blob(parts,{type:mime})),a=document.createElement('a');
      a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);message();
    }catch(e){if(current(g))message(e.message,true);}
    finally{if(current(g))setBusy(false);}
  }
  function close(){
    if(busy)return;generation++;dialog.close();main().replaceChildren();message();context=null;currentRequest=null;listing=null;states=[];requestId='';uploadDraft=null;
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('change',e=>{if(e.target.name==='tdApplicable')syncTD();if(e.target.matches('[data-dr-status]')&&!busy){status=e.target.value;page=1;list(context.admin);}});
  dialog.addEventListener('submit',e=>{e.preventDefault();if(busy)return;if(e.target.dataset.drForm==='create')submit(e.target);else if(e.target.dataset.drForm==='approve')decide(true);});
  dialog.addEventListener('click',async e=>{
    const b=e.target.closest('button[data-dr]');if(!b||b.disabled||busy)return;
    switch(b.dataset.dr){
      case 'close':close();break;
      case 'new':create();break;
      case 'my':list(false,true);break;
      case 'refresh':list(context.admin);break;
      case 'previous':page=Math.max(1,page-1);list(context.admin);break;
      case 'next':page++;list(context.admin);break;
      case 'detail':detail(b.dataset.id);break;
      case 'back':list(context.admin);break;
      case 'reject':decide(false);break;
      case 'download':download();break;
      case 'use':{
        const cb=context.onUse,code=b.dataset.code;
        if(typeof cb==='function'){const g=generation;setBusy(true);message('Refreshing approved distributors…');
          try{await cb(code);if(current(g)){setBusy(false);close();}}catch(err){if(current(g))message(err.message,true);}finally{if(current(g))setBusy(false);}}
        break;
      }
    }
  });
  window.UMDistributorRequests={open(view,onUse){
    if(dialog.open)return;
    const admin=view==='admin';
    if(admin?!UMAuth.can('admin'):!(UMAuth.can('orders.create')||UMAuth.can('orders.manage')))return;
    context={uid:uid(),admin,onUse};busy=false;listing=null;states=[];currentRequest=null;dialog.showModal();
    if(view==='new')create();else list(admin,true);
  }};
})();
