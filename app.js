(() => {
  "use strict";

  const API = "https://api.github.com";
  const ACCOUNTS_KEY = "gh-pages-storage.accounts.v1";
  const ACTIVE_KEY = "gh-pages-storage.active.v1";
  const HIDDEN_FILES = new Set([
    "index.html", "style.css", "app.js", "config.js",
    "readme.md", ".nojekyll", "favicon.ico"
  ]);
  const $ = (id) => document.getElementById(id);
  const state = { owner: "", repo: "", branch: "", path: "", entries: [], account: null, accounts: [] };

  function readAccounts() {
    try { return JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || "[]"); }
    catch { return []; }
  }
  function saveAccounts() { localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(state.accounts)); }
  function activeAccount() {
    const id = localStorage.getItem(ACTIVE_KEY);
    return state.accounts.find(a => a.id === id) || null;
  }
  function setStatus(message, type = "") {
    const el = $("status"); el.textContent = message; el.className = "status " + type;
  }
  function setAccountMessage(message, error = false) {
    const el = $("account-message"); el.textContent = message; el.className = "inline-message" + (error ? " error" : "");
  }
  function safeText(value) { return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
  function inferRepository() {
    const cfg = window.STORAGE_CONFIG || {};
    if (cfg.owner && cfg.repo) return { owner: cfg.owner, repo: cfg.repo, branch: cfg.branch || "" };
    const host = location.hostname.toLowerCase();
    const parts = location.pathname.split("/").filter(Boolean);
    if (host.endsWith(".github.io")) {
      const owner = host.slice(0, -".github.io".length);
      // User/organization site: username.github.io/ ; project site: username.github.io/repo/
      const repo = parts.length ? parts[0] : `${owner}.github.io`;
      return { owner, repo, branch: "" };
    }
    throw new Error("مخزن از این دامنه قابل تشخیص نیست. فایل config.js را تنظیم کنید.");
  }
  function apiHeaders(token = "") {
    const h = { "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  }
  async function api(url, options = {}, token = "") {
    const response = await fetch(url, { ...options, headers: { ...apiHeaders(token), ...(options.headers || {}) } });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const msg = data?.message || `GitHub API error (${response.status})`;
      throw new Error(msg);
    }
    return data;
  }
  function repoUrl(path = "") {
    return `${API}/repos/${encodeURIComponent(state.owner)}/${encodeURIComponent(state.repo)}${path}`;
  }
  async function initialize() {
    state.accounts = readAccounts();
    state.account = activeAccount();
    try {
      Object.assign(state, inferRepository());
      const meta = await api(repoUrl());
      if (!state.branch) state.branch = meta.default_branch;
      $("repo-label").textContent = `${state.owner}/${state.repo}`;
      $("repo-label").title = `Branch: ${state.branch}`;
      updateAdminUI();
      await loadDirectory("");
    } catch (e) {
      $("repo-label").textContent = "مخزن شناسایی نشد";
      setStatus(e.message, "error");
      $("file-area").innerHTML = `<div class="empty">برای دامنه سفارشی، owner و repo را در <code>config.js</code> تنظیم کنید.</div>`;
    }
  }
  function updateAdminUI() {
    $("upload-button").hidden = !state.account;
    $("new-folder-button").hidden = !state.account || !!state.path;
    $("account-button").textContent = state.account ? `● ${state.account.username}` : "ورود / حساب‌ها";
  }
  function isHidden(entry) {
    return entry.type === "file" && (HIDDEN_FILES.has(entry.name.toLowerCase()) || entry.name.startsWith("."));
  }
  async function loadDirectory(path = state.path) {
    state.path = path;
    setStatus("در حال دریافت فهرست…");
    $("file-area").innerHTML = `<div class="loading"><span class="spinner"></span> در حال بارگذاری</div>`;
    try {
      const url = repoUrl(`/contents${path ? "/" + path.split("/").map(encodeURIComponent).join("/") : ""}?ref=${encodeURIComponent(state.branch)}`);
      const result = await api(url);
      if (!Array.isArray(result)) throw new Error("این مسیر یک پوشه نیست.");
      state.entries = result.filter(e => !isHidden(e) && e.name !== ".gitkeep")
        .filter(e => state.path ? e.type === "file" : e.type === "file" || e.type === "dir");
      renderBreadcrumbs();
      renderEntries();
      setStatus(`${state.entries.length} مورد`, "success");
    } catch (e) {
      setStatus(e.message, "error");
      $("file-area").innerHTML = `<div class="empty">دریافت فایل‌ها ناموفق بود. ${safeText(e.message)}</div>`;
    }
  }
  function renderBreadcrumbs() {
    const root = `<button class="crumb ${state.path ? "" : "active"}" data-path="">همه فایل‌ها</button>`;
    const current = state.path ? `<span class="muted">/</span><button class="crumb active">${safeText(state.path)}</button>` : "";
    $("breadcrumbs").innerHTML = root + current;
    $("breadcrumbs").querySelector('[data-path=""]').addEventListener("click", () => loadDirectory(""));
  }
  function iconFor(entry) {
    if (entry.type === "dir") return ["▰", "folder"];
    const ext = entry.name.includes(".") ? entry.name.split(".").pop().toLowerCase() : "";
    const icons = { pdf:"PDF", png:"▧",jpg:"▧",jpeg:"▧",gif:"▧",webp:"▧",zip:"ZIP",txt:"TXT",md:"MD",mp3:"♫",mp4:"▶",json:"{}",csv:"▦" };
    return [icons[ext] || "▤", ""];
  }
  function formatSize(bytes) {
    if (bytes == null) return "—";
    if (bytes < 1024) return `${bytes} بایت`;
    if (bytes < 1048576) return `${(bytes/1024).toFixed(1)} KB`;
    return `${(bytes/1048576).toFixed(1)} MB`;
  }
  function renderEntries() {
    const q = $("search-input").value.trim().toLowerCase();
    const sort = $("sort-select").value;
    let entries = state.entries.filter(e => e.name.toLowerCase().includes(q));
    entries.sort((a,b) => sort === "size" ? (b.size||0)-(a.size||0) : sort === "type" ? a.type.localeCompare(b.type) || a.name.localeCompare(b.name) : (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
    if (!entries.length) {
      $("file-area").innerHTML = `<div class="empty">${q ? "موردی با این جست‌وجو پیدا نشد." : "هنوز فایلی در این قسمت وجود ندارد."}</div>`;
      return;
    }
    const rows = entries.map(e => {
      const [icon, cls] = iconFor(e);
      const folder = e.type === "dir";
      const canManage = !!state.account;
      const actions = folder
        ? `${canManage ? `<button class="mini-button delete-folder" data-name="${safeText(e.name)}">حذف پوشه</button>` : ""}<button class="mini-button open-folder" data-name="${safeText(e.name)}">باز کردن</button>`
        : `<a class="mini-button" href="${safeText(e.download_url || e.html_url)}" target="_blank" rel="noopener">دانلود</a>${canManage ? `<button class="mini-button delete-file" data-name="${safeText(e.name)}" data-sha="${e.sha}">حذف</button>` : ""}`;
      return `<tr class="file-row"><td><div class="file-name"><span class="file-icon ${cls}">${icon}</span><div><div class="file-title">${safeText(e.name)}</div><div class="file-meta">${folder ? "پوشه" : safeText(e.path)}</div></div></div></td><td class="muted">${folder ? "—" : formatSize(e.size)}</td><td class="muted">${folder ? "پوشه" : "فایل"}</td><td><div class="row-actions">${actions}</div></td></tr>`;
    }).join("");
    $("file-area").innerHTML = `<table class="file-table"><thead><tr><th>نام</th><th>حجم</th><th>نوع</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    $("file-area").querySelectorAll(".open-folder").forEach(b => b.addEventListener("click", () => loadDirectory(b.dataset.name)));
    $("file-area").querySelectorAll(".delete-file").forEach(b => b.addEventListener("click", () => confirmDeleteFile(b.dataset.name, b.dataset.sha)));
    $("file-area").querySelectorAll(".delete-folder").forEach(b => b.addEventListener("click", () => confirmDeleteFolder(b.dataset.name)));
  }
  function requireAccount() {
    if (!state.account) { $("accounts-dialog").showModal(); return false; }
    return true;
  }
  function openAccounts() { renderAccounts(); setAccountMessage(""); $("accounts-dialog").showModal(); }
  function renderAccounts() {
    $("account-list").innerHTML = state.accounts.length ? state.accounts.map(a => `
      <div class="account-item ${state.account?.id === a.id ? "active" : ""}">
        <div class="grow"><strong>${safeText(a.username)}</strong><small>${state.account?.id === a.id ? "حساب فعال" : "حساب ذخیره‌شده"}</small></div>
        <button class="mini-button activate-account" data-id="${a.id}">${state.account?.id === a.id ? "فعال" : "انتخاب"}</button>
        <button class="mini-button remove-account" data-id="${a.id}">حذف</button>
      </div>`).join("") : `<p class="help small">هنوز حسابی اضافه نشده است.</p>`;
    $("account-list").querySelectorAll(".activate-account").forEach(b => b.addEventListener("click", () => {
      const account = state.accounts.find(a => a.id === b.dataset.id);
      if (!account) return;
      state.account = account; localStorage.setItem(ACTIVE_KEY, account.id);
      updateAdminUI(); renderAccounts(); loadDirectory(state.path);
    }));
    $("account-list").querySelectorAll(".remove-account").forEach(b => b.addEventListener("click", () => {
      state.accounts = state.accounts.filter(a => a.id !== b.dataset.id);
      if (state.account?.id === b.dataset.id) { state.account = null; localStorage.removeItem(ACTIVE_KEY); }
      saveAccounts(); updateAdminUI(); renderAccounts(); loadDirectory(state.path);
    }));
  }
  async function addAccount() {
    const username = $("github-username").value.trim();
    const token = $("github-token").value.trim();
    if (!username || !token) return setAccountMessage("نام کاربری و توکن را وارد کنید.", true);
    const button = $("save-account-button"); button.disabled = true; button.textContent = "در حال بررسی…";
    try {
      const user = await api(`${API}/user`, {}, token);
      if (user.login.toLowerCase() !== username.toLowerCase()) throw new Error(`این توکن متعلق به ${user.login} است، نه ${username}.`);
      const permissions = await api(repoUrl(), {}, token);
      if (!permissions.permissions?.push) throw new Error("این حساب دسترسی نوشتن در مخزن را ندارد.");
      let account = state.accounts.find(a => a.username.toLowerCase() === username.toLowerCase());
      if (account) { account.token = token; }
      else { account = { id: crypto.randomUUID(), username: user.login, token }; state.accounts.push(account); }
      saveAccounts(); state.account = account; localStorage.setItem(ACTIVE_KEY, account.id);
      $("github-username").value = ""; $("github-token").value = "";
      setAccountMessage("حساب با موفقیت اعتبارسنجی و ذخیره شد.");
      updateAdminUI(); renderAccounts(); await loadDirectory(state.path);
    } catch (e) { setAccountMessage(e.message, true); }
    finally { button.disabled = false; button.textContent = "اعتبارسنجی و ذخیره"; }
  }
  function confirmAction(title, text, action) {
    $("confirm-title").textContent = title; $("confirm-text").textContent = text;
    const dialog = $("confirm-dialog");
    const yes = $("confirm-yes");
    yes.onclick = async () => {
      yes.disabled = true; yes.textContent = "در حال انجام…";
      try { await action(); dialog.close(); }
      catch (e) { setStatus(e.message, "error"); }
      finally { yes.disabled = false; yes.textContent = "حذف"; }
    };
    dialog.showModal();
  }
  async function deleteFile(path, sha) {
    await api(repoUrl(`/contents/${path.split("/").map(encodeURIComponent).join("/")}`), {
      method:"DELETE", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({message:`Delete ${path}`,sha,branch:state.branch})
    }, state.account.token);
    await loadDirectory(state.path); setStatus("فایل حذف شد.", "success");
  }
  function confirmDeleteFile(name, sha) {
    confirmAction("حذف فایل", `فایل «${name}» برای همیشه از مخزن حذف شود؟`, () => deleteFile(state.path ? `${state.path}/${name}` : name, sha));
  }
  async function confirmDeleteFolder(name) {
    if (!requireAccount()) return;
    confirmAction("حذف پوشه", `تمام فایل‌های داخل پوشه «${name}» و سپس خود پوشه حذف می‌شوند. ادامه می‌دهید؟`, async () => {
      const contents = await api(repoUrl(`/contents/${encodeURIComponent(name)}?ref=${encodeURIComponent(state.branch)}`), {}, state.account.token);
      if (!Array.isArray(contents) || contents.some(x => x.type === "dir")) throw new Error("پوشه دارای زیرپوشه است؛ حذف خودکار آن مجاز نیست.");
      for (const item of contents) {
        await api(repoUrl(`/contents/${encodeURIComponent(name)}/${encodeURIComponent(item.name)}`), {
          method:"DELETE", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({message:`Delete ${name}/${item.name}`,sha:item.sha,branch:state.branch})
        }, state.account.token);
      }
      await loadDirectory(""); setStatus("پوشه حذف شد.", "success");
    });
  }
  async function uploadFiles(fileList) {
    if (!requireAccount()) return;
    const files = Array.from(fileList);
    if (!files.length) return;
    if (state.path && files.some(f => f.webkitRelativePath || f.name.includes("/"))) {
      setStatus("آپلود ساختار پوشه‌ای پشتیبانی نمی‌شود.", "error"); return;
    }
    for (const file of files) {
      const path = state.path ? `${state.path}/${file.name}` : file.name;
      if (state.path && path.split("/").length > 2) { setStatus("عمق پوشه‌ها فقط یک سطح است.", "error"); return; }
      try {
        const existing = state.entries.find(e => e.name === file.name && e.type === "file");
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = ""; const chunk = 0x8000;
        for (let i=0;i<bytes.length;i+=chunk) binary += String.fromCharCode(...bytes.subarray(i,i+chunk));
        const content = btoa(binary);
        await api(repoUrl(`/contents/${path.split("/").map(encodeURIComponent).join("/")}`), {
          method:"PUT", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({message:`Upload ${path}`,content,...(existing ? {sha:existing.sha} : {}),branch:state.branch})
        }, state.account.token);
      } catch (e) { setStatus(`آپلود ${file.name} ناموفق بود: ${e.message}`, "error"); return; }
    }
    $("file-input").value = ""; await loadDirectory(state.path); setStatus("آپلود با موفقیت انجام شد.", "success");
  }
  async function createFolder() {
    if (!requireAccount()) return;
    const name = $("folder-name").value.trim();
    if (!/^[\p{L}\p{N}._ -]{1,80}$/u.test(name) || name === "." || name === ".." || name.startsWith(".")) {
      $("folder-message").textContent = "نام پوشه معتبر نیست."; $("folder-message").className = "inline-message error"; return;
    }
    if (state.entries.some(e => e.name.toLowerCase() === name.toLowerCase())) {
      $("folder-message").textContent = "این نام از قبل وجود دارد."; $("folder-message").className = "inline-message error"; return;
    }
    try {
      await api(repoUrl(`/contents/${encodeURIComponent(name)}/.gitkeep`), {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({message:`Create folder ${name}`,content:btoa(""),branch:state.branch})
      }, state.account.token);
      $("folder-name").value = ""; $("folder-dialog").close(); await loadDirectory(""); setStatus("پوشه ساخته شد.", "success");
    } catch(e) { $("folder-message").textContent = e.message; $("folder-message").className = "inline-message error"; }
  }
  $("account-button").addEventListener("click", openAccounts);
  $("save-account-button").addEventListener("click", addAccount);
  $("logout-button").addEventListener("click", () => { state.account = null; localStorage.removeItem(ACTIVE_KEY); updateAdminUI(); renderAccounts(); loadDirectory(state.path); setAccountMessage("از حساب فعال خارج شدید."); });
  $("upload-button").addEventListener("click", () => { if (requireAccount()) $("file-input").click(); });
  $("file-input").addEventListener("change", e => uploadFiles(e.target.files));
  $("new-folder-button").addEventListener("click", () => { if (requireAccount()) { $("folder-message").textContent = ""; $("folder-dialog").showModal(); } });
  $("create-folder-button").addEventListener("click", createFolder);
  $("search-input").addEventListener("input", renderEntries);
  $("sort-select").addEventListener("change", renderEntries);
  initialize();
})(); 
