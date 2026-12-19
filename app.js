const $ = s => document.querySelector(s);
let me = null, authMode = "login", pollTimer = null, activeMatch = null;
async function api(url, options={}) {
  const r = await fetch(url, { credentials:"same-origin", headers:{"Content-Type":"application/json",...(options.headers||{})}, ...options });
  const data = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(data.error || "Une erreur est survenue.");
  return data;
}
function toast(msg){const t=$("#toast");t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2600)}
function showPage(name){
  document.querySelectorAll(".page").forEach(x=>x.classList.add("hidden"));
  $(`#${name}Page`).classList.remove("hidden");
  document.querySelectorAll(".nav-link").forEach(x=>x.classList.toggle("active",x.dataset.page===name));
  if(name==="leaderboard") loadLeaderboard();
  if(name==="profile") loadProfile();
}
document.querySelectorAll("[data-page]").forEach(b=>b.onclick=()=>showPage(b.dataset.page));
document.querySelectorAll("[data-go]").forEach(b=>b.onclick=()=>showPage(b.dataset.go));
function updateAccount(){
  $("#accountArea").innerHTML = me ? `<span class="user-chip">${escapeHtml(me.username)} · ${me.elo} ELO</span> <button class="btn btn-small" id="logoutBtn">Déconnexion</button>` : `<button class="btn btn-small" id="openAuth">Connexion</button>`;
  $("#openAuth")?.addEventListener("click",()=>$("#authModal").classList.remove("hidden"));
  $("#logoutBtn")?.addEventListener("click",logout);
  $("#homeRank").textContent=me?.rank||"—";$("#homeElo").textContent=me?.elo??"—";$("#homeWins").textContent=me?.wins??"—";
  $("#homeRecord").textContent=me?`${me.wins} victoires · ${me.losses} défaites`:"Connecte-toi pour voir tes stats";
}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
$("#openAuth")?.addEventListener("click",()=>$("#authModal").classList.remove("hidden"));
$("#closeAuth").onclick=()=>$("#authModal").classList.add("hidden");
$("#closeMatch").onclick=()=>{ $("#matchModal").classList.add("hidden"); if(pollTimer)clearInterval(pollTimer); };
document.querySelectorAll("[data-auth]").forEach(b=>b.onclick=()=>setAuth(b.dataset.auth));
function setAuth(mode){authMode=mode;document.querySelectorAll("[data-auth]").forEach(b=>b.classList.toggle("active",b.dataset.auth===mode));$("#authTitle").textContent=mode==="login"?"Connexion":"Créer un compte";$("#authError").textContent=""}
$("#authForm").onsubmit=async e=>{
  e.preventDefault();const f=new FormData(e.target);$("#authError").textContent="";
  try{const d=await api(`/api/${authMode}`,{method:"POST",body:JSON.stringify({username:f.get("username"),password:f.get("password")})});me=d.user;updateAccount();$("#authModal").classList.add("hidden");e.target.reset();toast(authMode==="login"?"Connexion réussie":"Compte créé !");}
  catch(err){$("#authError").textContent=err.message}
};
async function logout(){try{await api("/api/logout",{method:"POST"});me=null;updateAccount();toast("Déconnexion effectuée");}catch(e){toast(e.message)}}
async function refreshMe(){try{const d=await api("/api/me");me=d.user;updateAccount()}catch{}}
async function loadLeaderboard(){
  const target=$("#leaderRows");if(!me){target.innerHTML='<div class="empty">Connecte-toi pour consulter le classement.</div>';return}
  try{const d=await api("/api/leaderboard");target.innerHTML=d.players.length?d.players.map((p,i)=>`<div class="leader-row"><span>${String(i+1).padStart(2,"0")}</span><span class="player">${escapeHtml(p.username)} ${p.id===me.id?"<small>(toi)</small>":""}</span><span><i class="rank-pill">${p.rank}</i></span><span class="elo">${p.elo}</span><span>${p.wins} / ${p.losses}</span></div>`).join(""):'<div class="empty">Aucun joueur pour le moment.</div>'}
  catch(e){target.innerHTML=`<div class="empty">${escapeHtml(e.message)}</div>`}
}
async function loadProfile(){
  const target=$("#profileContent");if(!me){target.innerHTML='<div class="empty">Connecte-toi pour afficher ton profil.</div>';return}
  try{const d=await api("/api/profile");me=d.user;updateAccount();target.innerHTML=`<div class="profile-top"><div><div class="eyebrow">JOUEUR</div><h2>${escapeHtml(me.username)}</h2><small class="rank-pill">${me.rank}</small></div><strong class="elo">${me.elo} ELO</strong></div><div class="profile-stats"><div><strong>${me.wins}</strong><small>Victoires</small></div><div><strong>${me.losses}</strong><small>Défaites</small></div><div><strong>${me.games}</strong><small>Matchs</small></div></div><div class="history"><h3>HISTORIQUE RÉCENT</h3>${d.history.length?d.history.map(x=>`<div class="history-row"><span>${escapeHtml(x.opponent)}</span><strong class="${x.result==="Victoire"?"win":"loss"}">${x.result}</strong></div>`).join(""):'<div class="empty">Pas encore de match terminé.</div>'}</div>`}
  catch(e){target.innerHTML=`<div class="empty">${escapeHtml(e.message)}</div>`}
}
$("#playBtn").onclick=async()=>{
  if(!me){$("#authModal").classList.remove("hidden");return}
  $("#matchModal").classList.remove("hidden");$("#matchContent").innerHTML='<h2 class="match-title">Recherche d’un adversaire</h2><p class="match-copy">On cherche un runner proche de ton niveau…</p><div class="searching"><div class="pulse"></div><strong>Recherche en cours</strong><p class="match-copy">Garde cette fenêtre ouverte.</p></div><button class="btn btn-ghost full" id="cancelQueue">Annuler</button>';
  try{await api("/api/queue",{method:"POST"});$("#cancelQueue").onclick=cancelQueue;startPolling()}catch(e){$("#matchContent").innerHTML=`<p class="form-error">${escapeHtml(e.message)}</p><button class="btn btn-ghost full" onclick="document.querySelector('#matchModal').classList.add('hidden')">Fermer</button>`}
};
async function cancelQueue(){try{await api("/api/queue",{method:"DELETE"})}catch{}if(pollTimer)clearInterval(pollTimer);$("#matchModal").classList.add("hidden")}
function startPolling(){if(pollTimer)clearInterval(pollTimer);pollStatus();pollTimer=setInterval(pollStatus,2500)}
async function pollStatus(){
  try{const d=await api("/api/status");if(d.match){activeMatch=d.match;renderMatch(d.match)}else if(d.queued){$("#matchContent").querySelector(".match-copy")?.replaceChildren(document.createTextNode("Recherche d’un joueur en cours…"))}}
  catch(e){if(pollTimer)clearInterval(pollTimer);toast(e.message)}
}
function renderMatch(m){
  if(pollTimer){clearInterval(pollTimer);pollTimer=null}
  const actions=m.status==="disputed"?'<p class="form-error">Résultats différents : le match est contesté. Aucun Elo n’a été modifié.</p>':m.status==="finished"?`<h2 class="match-title">${m.result==="win"?"Victoire !":"Défaite"}</h2><p class="match-copy">Résultat confirmé par les deux joueurs. Actualisation du classement…</p>`:m.myReport?'<h2 class="match-title">En attente</h2><p class="match-copy">Ton résultat est envoyé. En attente de la confirmation de ton adversaire.</p>':'<h2 class="match-title">Le duel est prêt</h2><p class="match-copy">Lancez le même défi dans le jeu, puis confirmez le résultat à la fin.</p><div class="result-actions"><button class="btn btn-win" id="reportWin">J’ai gagné</button><button class="btn btn-loss" id="reportLoss">J’ai perdu</button></div>';
  $("#matchContent").innerHTML=`<div class="eyebrow">ADVERSAIRE TROUVÉ</div>${actions}<div class="opponent"><div><small>TON ADVERSAIRE</small><strong>${escapeHtml(m.opponent?.username||"Runner")}</strong><small>${m.opponent?.rank||""}</small></div><strong class="elo">${m.opponent?.elo??"—"} ELO</strong></div><p class="match-copy">Les résultats doivent être confirmés par les deux joueurs. Ne valide que le résultat réel de votre duel.</p>${m.status==="awaiting"?'<button class="btn btn-ghost full" id="refreshMatch">Actualiser</button>':''}`;
  $("#reportWin")?.addEventListener("click",()=>report(m.id,"win"));$("#reportLoss")?.addEventListener("click",()=>report(m.id,"loss"));$("#refreshMatch")?.addEventListener("click",pollStatus);
  if(m.status==="awaiting"&&m.myReport){setTimeout(startPolling,3000)}
  if(m.status==="finished"){refreshMe();setTimeout(()=>{if($("#matchModal").classList.contains("hidden"))return;},100)}
}
async function report(id,outcome){try{const d=await api(`/api/matches/${id}/report`,{method:"POST",body:JSON.stringify({outcome})});renderMatch(d.match);if(d.match.status==="finished"){await refreshMe();toast("Résultat confirmé")}else if(d.match.status==="disputed")toast("Match contesté")}catch(e){toast(e.message)}}
refreshMe();
