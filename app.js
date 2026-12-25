(() => {
  "use strict";

  const API = "https://api.github.com";
  const SQL_JS = "https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/";
  const ACCOUNTS_KEY = "gh-pages-storage.accounts.v1";
  const ACTIVE_KEY = "gh-pages-storage.active.v1";
  const DB_NAME = "gh-pages-storage-cache";
  const DB_STORE = "sqlite";
  const HIDDEN_FILES = new Set(["index.html", "style.css", "app.js", "config.js", "readme.md", ".nojekyll", "favicon.ico"]);
  const $ = id => document.getElementById(id);
  const state = { owner:"", repo:"", branch:"", path:"", account:null, accounts:[], db:null, cacheReady:false, syncing:false, searchMode:false };
  let persistTimer = null;

  function readAccounts() { try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]"); } catch { return []; } }
  function saveAccounts() { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(state.accounts)); }
  function activeAccount() { const id = localStorage.getItem(ACTIVE_KEY); return state.accounts.find(a => a.id === id) || null; }
  function repoKey() { return `${state.owner}/${state.repo}`; }
  function setStatus(message, type="") { const el=$("status"); el.textContent=message; el.className="status "+type; }
  function setAccountMessage(message,error=false) { const el=$("account-message"); el.textContent=message; el.className="inline-message"+(error?" error":""); }
  function safeText(value) { return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function inferRepository() {
    const cfg=window.STORAGE_CONFIG||{}; if(cfg.owner&&cfg.repo) return {owner:cfg.owner,repo:cfg.repo,branch:cfg.branch||""};
    const host=location.hostname.toLowerCase(), parts=location.pathname.split("/").filter(Boolean);
    if(host.endsWith(".github.io")){const owner=host.slice(0,-".github.io".length);return {owner,repo:parts.length?parts[0]:`${owner}.github.io`,branch:""};}
    throw new Error("مخزن از این دامنه قابل تشخیص نیست. فایل config.js را تنظیم کنید.");
  }
  function apiHeaders(token=""){const h={Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"};if(token)h.Authorization=`Bearer ${token}`;return h;}
  async function api(url,options={},token=""){
    const response=await fetch(url,{...options,headers:{...apiHeaders(token),...(options.headers||{})}});
    const data=response.status===204?null:await response.json().catch(()=>null);
    if(!response.ok)throw new Error(data?.message||`GitHub API error (${response.status})`);return data;
  }
  function repoUrl(path=""){return `${API}/repos/${encodeURIComponent(state.owner)}/${encodeURIComponent(state.repo)}${path}`;}
  function openIDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains(DB_STORE))req.result.createObjectStore(DB_STORE);};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
  async function idbGet(key){const db=await openIDB();return new Promise((resolve,reject)=>{const tx=db.transaction(DB_STORE,"readonly"),r=tx.objectStore(DB_STORE).get(key);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error);tx.oncomplete=()=>db.close();});}
  async function idbPut(key,value){const db=await openIDB();return new Promise((resolve,reject)=>{const tx=db.transaction(DB_STORE,"readwrite");tx.objectStore(DB_STORE).put(value,key);tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>{db.close();reject(tx.error);};});}
  async function initDatabase(){
    if(!window.initSqlJs) throw new Error("کتابخانه SQLite بارگذاری نشد؛ اتصال اینترنت یا CDN را بررسی کنید.");
    const SQL=await window.initSqlJs({locateFile:file=>SQL_JS+file});
    const saved=await idbGet("main");state.db=saved?new SQL.Database(new Uint8Array(saved)):new SQL.Database();
    state.db.run(`CREATE TABLE IF NOT EXISTS files(repo TEXT NOT NULL,path TEXT NOT NULL,type TEXT NOT NULL,name TEXT NOT NULL,size INTEGER,sha TEXT,download_url TEXT,html_url TEXT,updated_at INTEGER NOT NULL,PRIMARY KEY(repo,path)); CREATE INDEX IF NOT EXISTS idx_files_path ON files(repo,path); CREATE INDEX IF NOT EXISTS idx_files_name ON files(repo,name); CREATE TABLE IF NOT EXISTS sync_state(repo TEXT PRIMARY KEY, synced_at INTEGER NOT NULL);`);
    state.cacheReady=true;
  }
  function persistDB(){clearTimeout(persistTimer);persistTimer=setTimeout(async()=>{try{await idbPut("main",state.db.export());}catch(e){console.error("SQLite cache persistence failed",e);setStatus("ذخیره کش مرورگر ناموفق بود.","error");}},80);}
  function query(sql,params=[]){const stmt=state.db.prepare(sql);try{stmt.bind(params);const out=[];while(stmt.step())out.push(stmt.getAsObject());return out;}finally{stmt.free();}}
  function exec(sql,params=[]){state.db.run(sql,params);}
  function getCurrentEntries(){
    const q=$("search-input").value.trim().toLowerCase();state.searchMode=!!q;
    if(q)return query("SELECT * FROM files WHERE repo=? AND type='file' AND lower(path) LIKE ? ORDER BY path",[repoKey(),`%${q}%`]);
    if(!state.path)return query("SELECT * FROM files WHERE repo=? AND instr(path,'/')=0 ORDER BY type DESC,name COLLATE NOCASE",[repoKey()]);
    return query("SELECT * FROM files WHERE repo=? AND substr(path,1,?)=? AND instr(substr(path,?),'/')=0 ORDER BY type DESC,name COLLATE NOCASE",[repoKey(),state.path.length+1,state.path+"/",state.path.length+2]);
  }
  function isHiddenPath(path){const parts=path.split("/");return parts.some((p,i)=>p.startsWith(".")||(i===0&&HIDDEN_FILES.has(p.toLowerCase())));}
  function rawUrl(path){return `https://raw.githubusercontent.com/${encodeURIComponent(state.owner)}/${encodeURIComponent(state.repo)}/${state.branch.split("/").map(encodeURIComponent).join("/")}/${path.split("/").map(encodeURIComponent).join("/")}`;}
  async function fetchRemoteTree(){
    const tree=await api(repoUrl(`/git/trees/${state.branch.split("/").map(encodeURIComponent).join("/")}?recursive=1`));
    if(tree.truncated)throw new Error("ساختار مخزن برای دریافت یک‌جای کامل بسیار بزرگ است؛ همگام‌سازی کامل انجام نشد.");
    const rows=new Map();
    for(const item of tree.tree||[]){if(isHiddenPath(item.path))continue;
      if(item.type==="tree") rows.set(item.path,{path:item.path,type:"dir",name:item.path.split("/").pop(),size:null,sha:item.sha,download_url:null,html_url:`https://github.com/${state.owner}/${state.repo}/tree/${encodeURIComponent(state.branch)}/${item.path.split("/").map(encodeURIComponent).join("/")}`});
      if(item.type==="blob"&&item.path.split("/").pop()!==".gitkeep") rows.set(item.path,{path:item.path,type:"file",name:item.path.split("/").pop(),size:item.size||0,sha:item.sha,download_url:rawUrl(item.path),html_url:`https://github.com/${state.owner}/${state.repo}/blob/${encodeURIComponent(state.branch)}/${item.path.split("/").map(encodeURIComponent).join("/")}`});
    }
    // Git tree APIs may omit explicit directory entries; derive them from file paths.
    for(const row of [...rows.values()]){const parts=row.path.split("/");for(let i=1;i<parts.length;i++){const p=parts.slice(0,i).join("/");if(!rows.has(p))rows.set(p,{path:p,type:"dir",name:parts[i-1],size:null,sha:null,download_url:null,html_url:`https://github.com/${state.owner}/${state.repo}/tree/${state.branch}/${p}`});}}
    return [...rows.values()];
  }
  function applyRemoteTree(rows){
    state.db.run("BEGIN");try{
      exec("CREATE TEMP TABLE IF NOT EXISTS incoming_paths(path TEXT PRIMARY KEY)");exec("DELETE FROM incoming_paths");
      const insert=state.db.prepare(`INSERT INTO files(repo,path,type,name,size,sha,download_url,html_url,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(repo,path) DO UPDATE SET type=excluded.type,name=excluded.name,size=excluded.size,sha=excluded.sha,download_url=excluded.download_url,html_url=excluded.html_url,updated_at=excluded.updated_at`);
      const mark=state.db.prepare("INSERT OR IGNORE INTO incoming_paths(path) VALUES(?)");const now=Date.now();
      for(const r of rows){insert.run([repoKey(),r.path,r.type,r.name,r.size,r.sha,r.download_url,r.html_url,now]);mark.run([r.path]);}
      insert.free();mark.free();exec("DELETE FROM files WHERE repo=? AND path NOT IN (SELECT path FROM incoming_paths)",[repoKey()]);
      exec("INSERT INTO sync_state(repo,synced_at) VALUES(?,?) ON CONFLICT(repo) DO UPDATE SET synced_at=excluded.synced_at",[repoKey(),now]);state.db.run("COMMIT");persistDB();
    }catch(e){state.db.run("ROLLBACK");throw e;}
  }
  async function syncRemote(showStatus=true){
    if(state.syncing)return;state.syncing=true;if(showStatus)setStatus("در حال همگام‌سازی پس‌زمینه با GitHub…");
    try{const rows=await fetchRemoteTree();applyRemoteTree(rows);renderBreadcrumbs();renderEntries();setStatus(`همگام‌سازی کامل شد · ${rows.filter(x=>x.type==="file").length} فایل`,"success");}
    catch(e){setStatus(`کش نمایش داده شد؛ همگام‌سازی انجام نشد: ${e.message}`,"error");}
    finally{state.syncing=false;}
  }
  async function initialize(){
    state.accounts=readAccounts();state.account=activeAccount();
    try{
      Object.assign(state,inferRepository());
      const branchKey=`gh-pages-storage.branch.${repoKey()}`;
      if(!state.branch)state.branch=localStorage.getItem(branchKey)||"";
      $("repo-label").textContent=`${state.owner}/${state.repo}`;updateAdminUI();
      await initDatabase();
      if(state.branch){
        // On repeat visits, paint the cached structure before waiting for GitHub.
        renderBreadcrumbs();renderEntries();
        const cached=query("SELECT COUNT(*) AS n FROM files WHERE repo=?",[repoKey()])[0]?.n||0;
        setStatus(cached?"ساختار ذخیره‌شده نمایش داده شد؛ بررسی تغییرات در پس‌زمینه…":"کش خالی است؛ در حال دریافت ساختار مخزن…",cached?"success":"");
        const syncPromise=syncRemote(false);
        try{const meta=await api(repoUrl());if(meta.default_branch&&meta.default_branch!==state.branch){state.branch=meta.default_branch;localStorage.setItem(branchKey,state.branch);await syncPromise;await syncRemote(false);}else localStorage.setItem(branchKey,state.branch);}
        catch(e){if(!cached)setStatus(`دریافت اطلاعات مخزن ناموفق بود: ${e.message}`,"error");}
        await syncPromise;
      }else{
        const meta=await api(repoUrl());state.branch=meta.default_branch;localStorage.setItem(branchKey,state.branch);
        $("repo-label").title=`Branch: ${state.branch}`;await syncRemote(false);
      }
      $("repo-label").title=`Branch: ${state.branch}`;
    }catch(e){$("repo-label").textContent="مخزن شناسایی نشد";setStatus(e.message,"error");$("file-area").innerHTML=`<div class="empty">راه‌اندازی کش یا دریافت مخزن ناموفق بود. ${safeText(e.message)}</div>`;}
  }
  function updateAdminUI(){$("upload-button").hidden=!state.account;$("upload-folder-button").hidden=!state.account;$("new-folder-button").hidden=!state.account;$("account-button").textContent=state.account?`● ${state.account.username}`:"ورود / حساب‌ها";}
  function renderBreadcrumbs(){const parts=state.path?state.path.split("/"):[];let path="";const crumbs=[`<button class="crumb ${parts.length?"":"active"}" data-path="">همه فایل‌ها</button>`];for(let i=0;i<parts.length;i++){path=path?`${path}/${parts[i]}`:parts[i];crumbs.push(`<span class="muted">/</span><button class="crumb ${i===parts.length-1?"active":""}" data-path="${safeText(path)}">${safeText(parts[i])}</button>`);}$("breadcrumbs").innerHTML=crumbs.join("");$("breadcrumbs").querySelectorAll("[data-path]").forEach(b=>b.addEventListener("click",()=>{state.path=b.dataset.path;renderBreadcrumbs();renderEntries();}));}
  function iconFor(entry){if(entry.type==="dir")return ["▰","folder"];const ext=entry.name.includes(".")?entry.name.split(".").pop().toLowerCase():"";const icons={pdf:"PDF",png:"▧",jpg:"▧",jpeg:"▧",gif:"▧",webp:"▧",zip:"ZIP",txt:"TXT",md:"MD",mp3:"♫",mp4:"▶",json:"{}",csv:"▦"};return [icons[ext]||"▤",""];}
  function formatSize(bytes){if(bytes==null)return "—";if(bytes<1024)return `${bytes} بایت`;if(bytes<1048576)return `${(bytes/1024).toFixed(1)} KB`;return `${(bytes/1048576).toFixed(1)} MB`;}
  function renderEntries(){
    if(!state.db)return;const entries=getCurrentEntries(),q=$("search-input").value.trim();const sort=$("sort-select").value;
    entries.sort((a,b)=>sort==="size"?(b.size||0)-(a.size||0):sort==="type"?a.type.localeCompare(b.type)||a.name.localeCompare(b.name):a.name.localeCompare(b.name));
    if(!entries.length){$("file-area").innerHTML=`<div class="empty">${q?"موردی با این جست‌وجو پیدا نشد.":"هنوز فایلی در این قسمت وجود ندارد."}</div>`;return;}
    const rows=entries.map(e=>{const [icon,cls]=iconFor(e),folder=e.type==="dir",canManage=!!state.account;const displayPath=q?`/${e.path}`:folder?"پوشه":`/${e.path}`;
      const actions=folder?`${canManage?`<button class="mini-button delete-folder" data-path="${safeText(e.path)}">حذف پوشه</button>`:""}<button class="mini-button open-folder" data-path="${safeText(e.path)}">باز کردن</button>`:`<a class="mini-button" href="${safeText(e.download_url||e.html_url)}" target="_blank" rel="noopener">دانلود</a>${canManage?`<button class="mini-button delete-file" data-path="${safeText(e.path)}" data-sha="${safeText(e.sha||"")}">حذف</button>`:""}`;
      return `<tr class="file-row"><td><div class="file-name"><span class="file-icon ${cls}">${icon}</span><div><div class="file-title">${safeText(e.name)}</div><div class="file-meta">${safeText(displayPath)}</div></div></div></td><td class="muted">${folder?"—":formatSize(e.size)}</td><td class="muted">${folder?"پوشه":"فایل"}</td><td><div class="row-actions">${actions}</div></td></tr>`;
    }).join("");
    $("file-area").innerHTML=`<table class="file-table"><thead><tr><th>نام</th><th>حجم</th><th>نوع</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    $("file-area").querySelectorAll(".open-folder").forEach(b=>b.addEventListener("click",()=>{state.path=b.dataset.path;$("search-input").value="";renderBreadcrumbs();renderEntries();}));
    $("file-area").querySelectorAll(".delete-file").forEach(b=>b.addEventListener("click",()=>confirmDeleteFile(b.dataset.path,b.dataset.sha)));
    $("file-area").querySelectorAll(".delete-folder").forEach(b=>b.addEventListener("click",()=>confirmDeleteFolder(b.dataset.path)));
  }
  function requireAccount(){if(!state.account){$("accounts-dialog").showModal();return false;}return true;}
  function openAccounts(){renderAccounts();setAccountMessage("");$("accounts-dialog").showModal();}
  function renderAccounts(){$("account-list").innerHTML=state.accounts.length?state.accounts.map(a=>`<div class="account-item ${state.account?.id===a.id?"active":""}"><div class="grow"><strong>${safeText(a.username)}</strong><small>${state.account?.id===a.id?"حساب فعال":"حساب ذخیره‌شده"}</small></div><button class="mini-button activate-account" data-id="${a.id}">${state.account?.id===a.id?"فعال":"انتخاب"}</button><button class="mini-button remove-account" data-id="${a.id}">حذف</button></div>`).join(""):`<p class="help small">هنوز حسابی اضافه نشده است.</p>`;
    $("account-list").querySelectorAll(".activate-account").forEach(b=>b.addEventListener("click",()=>{const a=state.accounts.find(x=>x.id===b.dataset.id);if(!a)return;state.account=a;localStorage.setItem(ACTIVE_KEY,a.id);updateAdminUI();renderAccounts();renderEntries();}));
    $("account-list").querySelectorAll(".remove-account").forEach(b=>b.addEventListener("click",()=>{state.accounts=state.accounts.filter(a=>a.id!==b.dataset.id);if(state.account?.id===b.dataset.id){state.account=null;localStorage.removeItem(ACTIVE_KEY);}saveAccounts();updateAdminUI();renderAccounts();renderEntries();}));}
  async function addAccount(){const username=$("github-username").value.trim(),token=$("github-token").value.trim();if(!username||!token)return setAccountMessage("نام کاربری و توکن را وارد کنید.",true);const button=$("save-account-button");button.disabled=true;button.textContent="در حال بررسی…";
    try{const user=await api(`${API}/user`,{},token);if(user.login.toLowerCase()!==username.toLowerCase())throw new Error(`این توکن متعلق به ${user.login} است، نه ${username}.`);const permissions=await api(repoUrl(),{},token);if(!permissions.permissions?.push)throw new Error("این حساب دسترسی نوشتن در مخزن را ندارد.");let a=state.accounts.find(x=>x.username.toLowerCase()===username.toLowerCase());if(a)a.token=token;else{a={id:crypto.randomUUID(),username:user.login,token};state.accounts.push(a);}saveAccounts();state.account=a;localStorage.setItem(ACTIVE_KEY,a.id);$("github-username").value="";$("github-token").value="";setAccountMessage("حساب با موفقیت اعتبارسنجی و ذخیره شد.");updateAdminUI();renderAccounts();renderEntries();}
    catch(e){setAccountMessage(e.message,true);}finally{button.disabled=false;button.textContent="اعتبارسنجی و ذخیره";}}
  function confirmAction(title,text,action){$("confirm-title").textContent=title;$("confirm-text").textContent=text;const dialog=$("confirm-dialog"),yes=$("confirm-yes");yes.onclick=async()=>{yes.disabled=true;yes.textContent="در حال انجام…";try{await action();dialog.close();}catch(e){setStatus(e.message,"error");}finally{yes.disabled=false;yes.textContent="حذف";}};dialog.showModal();}
  function upsertLocalFile(path,entry){const now=Date.now();const parts=path.split("/");for(let i=1;i<parts.length;i++){const parent=parts.slice(0,i).join("/");exec(`INSERT INTO files(repo,path,type,name,size,sha,download_url,html_url,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(repo,path) DO UPDATE SET type='dir',name=excluded.name,updated_at=excluded.updated_at`,[repoKey(),parent,"dir",parts[i-1],null,null,null,`https://github.com/${state.owner}/${state.repo}/tree/${state.branch}/${parent}`,now]);}exec(`INSERT INTO files(repo,path,type,name,size,sha,download_url,html_url,updated_at) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(repo,path) DO UPDATE SET type=excluded.type,name=excluded.name,size=excluded.size,sha=excluded.sha,download_url=excluded.download_url,html_url=excluded.html_url,updated_at=excluded.updated_at`,[repoKey(),path,entry.type,entry.name,entry.size,entry.sha,entry.download_url,entry.html_url,now]);persistDB();renderEntries();}
  async function deleteFile(path,sha){await api(repoUrl(`/contents/${path.split("/").map(encodeURIComponent).join("/")}`),{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:`Delete ${path}`,sha,branch:state.branch})},state.account.token);exec("DELETE FROM files WHERE repo=? AND path=?",[repoKey(),path]);persistDB();renderEntries();setStatus("فایل حذف شد.","success");}
  function confirmDeleteFile(path,sha){confirmAction("حذف فایل",`فایل «${path}» برای همیشه از مخزن حذف شود؟`,()=>deleteFile(path,sha));}
  function confirmDeleteFolder(path){confirmAction("حذف پوشه",`تمام محتویات پوشه «${path}» شامل زیرپوشه‌ها و فایل‌ها حذف می‌شوند. ادامه می‌دهید؟`,async()=>{const prefix=path+"/";const tree=await api(repoUrl(`/git/trees/${state.branch.split("/").map(encodeURIComponent).join("/")}?recursive=1`),{},state.account.token);if(tree.truncated)throw new Error("ساختار مخزن برای حذف بازگشتی بیش از حد بزرگ است.");const targets=(tree.tree||[]).filter(x=>x.type==="blob"&&x.path.startsWith(prefix));for(const item of targets){await api(repoUrl(`/contents/${item.path.split("/").map(encodeURIComponent).join("/")}`),{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:`Delete ${item.path}`,sha:item.sha,branch:state.branch})},state.account.token);}exec("DELETE FROM files WHERE repo=? AND (path=? OR path LIKE ?)",[repoKey(),path,prefix+"%"]);persistDB();renderBreadcrumbs();renderEntries();setStatus("پوشه و تمام زیرمجموعه‌های آن حذف شدند.","success");});}
  async function uploadFiles(fileList){if(!requireAccount())return;const files=Array.from(fileList);if(!files.length)return;for(const file of files){const relative=file.webkitRelativePath||file.name;const path=state.path?`${state.path}/${relative}`:relative;const parts=path.split("/");if(parts.some(part=>!part||part==="."||part===".."||part.startsWith("."))){setStatus(`مسیر فایل ${file.name} معتبر نیست یا شامل پوشه مخفی است.`,"error");return;}
      try{const existing=query("SELECT * FROM files WHERE repo=? AND path=?",[repoKey(),path])[0];const bytes=new Uint8Array(await file.arrayBuffer());let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));const content=btoa(binary);const result=await api(repoUrl(`/contents/${path.split("/").map(encodeURIComponent).join("/")}`),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:`Upload ${path}`,content,...(existing?{sha:existing.sha}:{}),branch:state.branch})},state.account.token);const item=result.content;upsertLocalFile(path,{type:"file",name:parts.at(-1),size:file.size,sha:item.sha,download_url:item.download_url||rawUrl(path),html_url:item.html_url||`https://github.com/${state.owner}/${state.repo}/blob/${state.branch}/${path}`});}
      catch(e){setStatus(`آپلود ${relative} ناموفق بود: ${e.message}`,"error");return;}}
    $("file-input").value="";setStatus("آپلود با موفقیت انجام شد.","success");}
  async function createFolder(){if(!requireAccount())return;const name=$("folder-name").value.trim();if(!/^[\p{L}\p{N}._ -]{1,80}$/u.test(name)||name==="."||name===".."||name.startsWith(".")){ $("folder-message").textContent="نام پوشه معتبر نیست.";$("folder-message").className="inline-message error";return;}
    const path=state.path?`${state.path}/${name}`:name;if(query("SELECT path FROM files WHERE repo=? AND path=?",[repoKey(),path]).length){$("folder-message").textContent="این نام از قبل وجود دارد.";$("folder-message").className="inline-message error";return;}
    try{const result=await api(repoUrl(`/contents/${path.split("/").map(encodeURIComponent).join("/")}/.gitkeep`),{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:`Create folder ${path}`,content:btoa(""),branch:state.branch})},state.account.token);upsertLocalFile(path,{type:"dir",name,size:null,sha:result.content?.sha||null,download_url:null,html_url:`https://github.com/${state.owner}/${state.repo}/tree/${state.branch}/${path}`});$("folder-name").value="";$("folder-dialog").close();setStatus("پوشه ساخته شد.","success");}catch(e){$("folder-message").textContent=e.message;$("folder-message").className="inline-message error";}}
  $("account-button").addEventListener("click",openAccounts);$("save-account-button").addEventListener("click",addAccount);
  $("logout-button").addEventListener("click",()=>{state.account=null;localStorage.removeItem(ACTIVE_KEY);updateAdminUI();renderAccounts();renderEntries();setAccountMessage("از حساب فعال خارج شدید.");});
  $("upload-button").addEventListener("click",()=>{if(requireAccount())$("file-input").click();});$("file-input").addEventListener("change",e=>uploadFiles(e.target.files));$("upload-folder-button").addEventListener("click",()=>{if(requireAccount())$("folder-input").click();});$("folder-input").addEventListener("change",e=>uploadFiles(e.target.files));
  $("new-folder-button").addEventListener("click",()=>{if(requireAccount()){$("folder-message").textContent="";$("folder-dialog").showModal();}});$("create-folder-button").addEventListener("click",createFolder);
  $("search-input").addEventListener("input",renderEntries);$("sort-select").addEventListener("change",renderEntries);
  initialize();
})();
