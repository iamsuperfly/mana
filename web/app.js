const StellarSdk=window.StellarSdk;
const ISSUER="GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const ASSET=new StellarSdk.Asset("MANAUSD",ISSUER);
const HORIZON="https://horizon-testnet.stellar.org";
const FUND_URL="https://regcmnrlrohjnwquatgd.supabase.co/functions/v1/mana-fund";
const FACTORY="CBEXC3L7YZXHXMXCGKJTYZQB5FMKQTX6RJ47NSU7U4ZICJRMDOX5Z3R4";
const ARBITER="CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G";
const SAC="CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const USDC_ISSUER="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const USDC_SAC="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const USDC_ASSET=new StellarSdk.Asset("USDC",USDC_ISSUER);
const ASSETS={
 MANAUSD:{code:"MANAUSD",issuer:ISSUER,sac:SAC,defaultAmount:"100",note:"MANAUSD has clawback on. The issuer can claw money back, and Mana gives the deal a cure path."},
 USDC:{code:"USDC",issuer:USDC_ISSUER,sac:USDC_SAC,defaultAmount:"1",note:"Testnet USDC has clawback off, so it cannot be clawed back. Escrow, dispute, timeout and sweep still work. The clawback demo runs on MANAUSD only. Get test USDC from the Circle faucet on the home screen."}
};
let pickedAsset="MANAUSD";
const dealAsset=d=>ASSETS[d&&d.assetCode]||ASSETS.MANAUSD;
const assetBalance=code=>code==="USDC"?(wallet&&wallet.usdcBalance||"0"):(wallet&&wallet.balance||"0");
const fmtBal=v=>Number(v||0).toLocaleString(undefined,{maximumFractionDigits:7});
const RECEPTIONIST="CDC34EJAOKXMR3CBMK6PLC5J5EXYMOU4MNWQ4VPAENKAABCHN3FICPZF";
const server=new StellarSdk.Horizon.Server(HORIZON);
const rpc=new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const $=id=>document.getElementById(id);
const load=(k,f)=>{try{return JSON.parse(localStorage.getItem(k)||"null")??f}catch{return f}};
let wallet=load("mana-wallet",null), recipientWallet=load("mana-recipient",null), deals=load("mana-deals",[]);
const short=a=>a?a.slice(0,6)+"..."+a.slice(-6):"";
const save=()=>{localStorage.setItem("mana-wallet",JSON.stringify(wallet));localStorage.setItem("mana-deals",JSON.stringify(deals));if(recipientWallet)localStorage.setItem("mana-recipient",JSON.stringify(recipientWallet))};

async function copyText(text,btn){
 try{await navigator.clipboard.writeText(text)}catch{
  const ta=document.createElement("textarea");ta.value=text;document.body.appendChild(ta);ta.select();document.execCommand("copy");ta.remove();}
 if(btn){const old=btn.textContent;btn.textContent="Copied";setTimeout(()=>{btn.textContent=old},1600)}
}
document.addEventListener("click",e=>{
 const b=e.target.closest("[data-copy]"); if(b)copyText(b.dataset.copy,b);
});
function renderSettings(){
 if(!wallet)return;
 $("settings-sender").textContent=short(wallet.publicKey);
 const hasRecipient=!!(recipientWallet&&recipientWallet.publicKey);
 $("settings-recipient-row").hidden=!hasRecipient;
 if(hasRecipient)$("settings-recipient").textContent=short(recipientWallet.publicKey);
 if(wallet.balance)$("settings-balance").textContent=fmtBal(wallet.balance);
 $("settings-balance-usdc").textContent=fmtBal(wallet.usdcBalance);
 $("settings-usdc-trustline-row").hidden=wallet.hasUsdcTrustline!==false;
 $("settings-deals-count").textContent=String(deals.length);
}
function showView(name){
 document.querySelectorAll(".view").forEach(v=>v.hidden=v.id!=="view-"+name);
 document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
 window.scrollTo(0,0);
}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));
// role switcher handled in deal detail below

function dealHtml(d,i){return `<article class="deal"><div><strong>${d.amount} ${dealAsset(d).code}</strong><span class="state">${d.state==="Funded"?"Locked":(d.state||"Proposed")}</span><p>Recipient address <span class="mono">${short(d.recipient)}</span> <button class="ghost copy-chip" type="button" data-copy="${d.recipient}">Copy</button></p><p>Escrow contract address <span class="mono">${short(d.escrow)}</span> <button class="ghost copy-chip" type="button" data-copy="${d.escrow}">Copy</button></p><button class="ghost open-deal" data-deal="${i}">Open deal</button></div></article>`}
function renderDeals(){
 const empty=`<div class="empty"><h3>No deals yet</h3><p>Create your first escrow. Recipient accepts before money locks.</p><button class="primary small-btn" onclick="document.querySelector('[data-view=new]').click()">New escrow</button></div>`;
 const html=deals.length?deals.map((d,i)=>dealHtml(d,i)).join(""):empty;
 $("deals-list").innerHTML=html;$("deals-list-2").innerHTML=html;
 $("activity-list").innerHTML=deals.length?deals.map(d=>`<p>Deal created ${d.amount} ${dealAsset(d).code}<br><code>${d.hash}</code>${d.acceptHash?`<br>Recipient accepted<br><code>${d.acceptHash}</code>`:""}${d.depositHash?`<br>Sender deposited, money locked<br><code>${d.depositHash}</code>`:""}</p>`).join(""):`<p class="muted">No activity yet.</p>`;
 renderSettings();
 document.querySelectorAll(".open-deal").forEach(b=>b.addEventListener("click",()=>openDeal(Number(b.dataset.deal))));
}
function showHome(){
 $("welcome").hidden=true;$("shell").hidden=false;
 $("copy").textContent=short(wallet.publicKey)+"  Copy address";
 renderSettings();
 if(wallet.balance)$("balance").textContent=fmtBal(wallet.balance);
 $("balance-usdc").textContent=fmtBal(wallet.usdcBalance);
 $("usdc-trustline-note").hidden=wallet.hasUsdcTrustline!==false;
 if(recipientWallet&&recipientWallet.publicKey){$("recipient").value=recipientWallet.publicKey;$("recipient-status").textContent="Recipient wallet ready, funded 1,000 MANAUSD, USDC trustline added."}
 $("fund-note").hidden=localStorage.getItem("mana-funded-seen")==="1";
 renderDeals();summary();refresh();
}
async function refresh(){
 if(!wallet)return;
 try{
  const acct=await server.loadAccount(wallet.publicKey);
  const m=acct.balances.find(b=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
  const u=acct.balances.find(b=>b.asset_code==="USDC"&&b.asset_issuer===USDC_ISSUER);
  wallet.balance=m?m.balance:"0";
  wallet.usdcBalance=u?u.balance:"0";
  wallet.hasUsdcTrustline=!!u;
  save();
  $("balance").textContent=fmtBal(wallet.balance);
  $("balance-usdc").textContent=fmtBal(wallet.usdcBalance);
  $("usdc-trustline-note").hidden=wallet.hasUsdcTrustline;
  renderSettings();
 }catch{}
}
function step(name,state){document.querySelectorAll("#steps li").forEach(li=>{if(li.dataset.step===name)li.className=state})}
async function fundWallet(kp,onStep){
 onStep&&onStep("friendbot");
 const fb=await fetch("https://friendbot.stellar.org/?addr="+encodeURIComponent(kp.publicKey()));
 if(!fb.ok)throw new Error("Friendbot funding failed. Try again.");
 onStep&&onStep("trustline");
 const acct=await server.loadAccount(kp.publicKey());
 const tx=new StellarSdk.TransactionBuilder(acct,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(StellarSdk.Operation.changeTrust({asset:ASSET}))
  .addOperation(StellarSdk.Operation.changeTrust({asset:USDC_ASSET})).setTimeout(60).build();
 tx.sign(kp);await server.submitTransaction(tx);
 onStep&&onStep("fund");
 const res=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:kp.publicKey()})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||"Test money funding failed.");
 return data.hash||null;
}
async function create(){
 const btn=$("create");btn.disabled=true;$("welcome").classList.add("creating");$("progress").hidden=false;
 try{
  step("wallet","active");$("status").textContent="Creating your test wallet...";
  const kp=StellarSdk.Keypair.random();
  wallet={publicKey:kp.publicKey(),secret:kp.secret(),balance:"1000",usdcBalance:"0",hasUsdcTrustline:true};save();step("wallet","done");
  const stages=["friendbot","trustline","fund"];let i=0;
  wallet.fundingHash=await fundWallet(kp,s=>{step(s,"active");$("status").textContent={friendbot:"Funding test XLM...",trustline:"Adding MANAUSD and USDC to your wallet...",fund:"Sending 1,000 MANAUSD test money..."}[s];if(i>0)step(stages[i-1],"done");i++});
  step("fund","done");save();$("status").textContent="Wallet ready.";showHome();
 }catch(e){$("status").textContent=e.message||"Something failed. Try again.";btn.disabled=false;$("welcome").classList.remove("creating")}
}
$("create").addEventListener("click",create);
$("copy").addEventListener("click",()=>copyText(wallet.publicKey,$("copy")));
$("refresh").addEventListener("click",refresh);
$("settings-copy-sender").addEventListener("click",e=>copyText(wallet.publicKey,e.currentTarget));
$("settings-copy-recipient").addEventListener("click",e=>{if(recipientWallet)copyText(recipientWallet.publicKey,e.currentTarget)});
$("settings-refresh").addEventListener("click",async e=>{const b=e.currentTarget;b.textContent="Refreshing...";await refresh();b.textContent="Refresh balance"});
$("settings-proof").addEventListener("click",()=>{showView("home");setTimeout(()=>$("proof-panel").scrollIntoView({behavior:"smooth",block:"start"}),60)});
let clearArmed=false,resetArmed=false;
$("clear-deals").addEventListener("click",e=>{
 const b=e.currentTarget;
 if(!clearArmed){clearArmed=true;b.textContent="Tap again to clear";b.classList.add("armed");
  $("settings-status").textContent="This clears the saved deal list from this browser only. Deals on Stellar testnet stay on chain.";
  setTimeout(()=>{clearArmed=false;b.textContent="Clear saved deals";b.classList.remove("armed")},5000);return;}
 clearArmed=false;deals=[];save();renderDeals();renderSettings();
 b.textContent="Clear saved deals";b.classList.remove("armed");
 $("settings-status").textContent="Saved deals cleared from this browser.";
});
$("reset-wallet").addEventListener("click",e=>{
 const b=e.currentTarget;
 if(!resetArmed){resetArmed=true;b.textContent="Tap again to reset";b.classList.add("armed");
  $("settings-status").textContent="Reset deletes the test wallet, recipient wallet and saved deals from this browser. Test money only, nothing real is lost.";
  setTimeout(()=>{resetArmed=false;b.textContent="Reset test wallet";b.classList.remove("armed")},5000);return;}
 resetArmed=false;
 ["mana-wallet","mana-recipient","mana-deals","mana-funded-seen"].forEach(k=>localStorage.removeItem(k));
 wallet=null;recipientWallet=null;deals=[];
 $("shell").hidden=true;$("welcome").hidden=false;$("welcome").classList.remove("creating");
 $("progress").hidden=true;$("status").textContent="";$("create").disabled=false;
 document.querySelectorAll("#steps li").forEach(li=>li.className="");
 showView("home");window.scrollTo(0,0);
});
$("fund-dismiss").addEventListener("click",()=>{localStorage.setItem("mana-funded-seen","1");$("fund-note").hidden=true});

async function addUsdcTrustline(btn,statusEl){
 if(!wallet)return; btn.disabled=true; const old=btn.textContent; btn.textContent="Adding USDC trustline...";
 try{
  const kp=StellarSdk.Keypair.fromSecret(wallet.secret);
  const acct=await server.loadAccount(kp.publicKey());
  const tx=new StellarSdk.TransactionBuilder(acct,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
   .addOperation(StellarSdk.Operation.changeTrust({asset:USDC_ASSET})).setTimeout(60).build();
  tx.sign(kp); await server.submitTransaction(tx);
  wallet.hasUsdcTrustline=true; save(); await refresh();
  if(statusEl)statusEl.textContent="USDC trustline added. You can now receive and deposit test USDC.";
 }catch(e){ if(statusEl)statusEl.textContent=e.message||"Adding USDC trustline failed. Try again."; }
 btn.disabled=false; btn.textContent=old;
}
$("add-usdc-home").addEventListener("click",e=>addUsdcTrustline(e.currentTarget,$("get-usdc-status")));
$("add-usdc-settings").addEventListener("click",e=>addUsdcTrustline(e.currentTarget,$("settings-status")));
$("get-usdc-copy").addEventListener("click",e=>{if(wallet)copyText(wallet.publicKey,e.currentTarget)});
$("get-usdc-refresh").addEventListener("click",async e=>{const b=e.currentTarget;b.textContent="Refreshing...";await refresh();b.textContent="Refresh balance";$("get-usdc-status").textContent="USDC balance: "+fmtBal(wallet.usdcBalance)+" USDC."});

$("create-recipient").addEventListener("click",async()=>{
 const btn=$("create-recipient");btn.disabled=true;
 try{
  $("recipient-status").textContent="Creating recipient wallet, adding MANAUSD and USDC trustlines, funding 1,000 MANAUSD...";
  const kp=StellarSdk.Keypair.random();
  recipientWallet={publicKey:kp.publicKey(),secret:kp.secret(),balance:"1000",usdcBalance:"0",hasUsdcTrustline:true};save();
  recipientWallet.fundingHash=await fundWallet(kp);save();
  $("recipient").value=kp.publicKey();
  $("recipient-status").textContent="Recipient wallet ready, funded 1,000 MANAUSD, USDC trustline added. Address filled in.";
  renderSettings();summary();
 }catch(e){$("recipient-status").textContent=e.message||"Recipient wallet failed. Try again."}
 btn.disabled=false;
});

const timeoutNames=["Refund sender","Release recipient","Split 50/50"];
function summary(){
 const r=$("recipient").value.trim(),amt=$("amount").value||"0",asset=ASSETS[pickedAsset];
 const bal=Number(assetBalance(asset.code)),amtNum=Number(amt);
 const balLine=isNaN(amtNum)?"":(amtNum>bal?`Your ${asset.code} balance is ${fmtBal(bal)}. Deposit will be blocked until you hold at least ${amt} ${asset.code}.`:`Your ${asset.code} balance is ${fmtBal(bal)}. Enough to deposit.`);
 $("summary").innerHTML=`<p><span>Sender address</span><strong>${wallet?short(wallet.publicKey):""}</strong></p>
 <p><span>Recipient address</span><strong>${r?short(r):"Not set"}</strong></p>
 <p><span>Asset</span><strong>${asset.code}</strong></p>
 <p><span>Amount</span><strong>${amt} ${asset.code}</strong></p>
 <p><span>Cure window</span><strong>${$("cure").selectedOptions[0].textContent}</strong></p>
 <p><span>Dispute window</span><strong>${$("dispute").selectedOptions[0].textContent}</strong></p>
 <p><span>Referees silent</span><strong>${timeoutNames[Number($("timeout-rule").value)]}</strong></p>
 <p><span>Your balance</span><strong>${balLine}</strong></p>`;
}
["recipient","amount","cure","dispute","timeout-rule"].forEach(id=>$(id).addEventListener("input",summary));

document.querySelectorAll(".asset-option").forEach(b=>b.addEventListener("click",()=>{
 pickedAsset=b.dataset.asset;
 document.querySelectorAll(".asset-option").forEach(x=>{const on=x.dataset.asset===pickedAsset;x.classList.toggle("active",on);x.setAttribute("aria-checked",on?"true":"false")});
 $("amount-label").textContent="Amount in "+pickedAsset;
 $("amount").value=ASSETS[pickedAsset].defaultAmount;
 $("asset-note").textContent=ASSETS[pickedAsset].note;
 summary();
}));
function parseUnits(v){const [w,f=""]=String(v).trim().split(".");if(!/^\d+$/.test(w)||!/^\d*$/.test(f)||f.length>7)throw new Error("Amount is not valid.");return BigInt(w)*10000000n+BigInt(f.padEnd(7,"0")||"0")}
async function invoke(contractId,method,args,kp,onStage){
 const account=await rpc.getAccount(kp.publicKey());
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(contractId).call(method,...args)).setTimeout(120).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 const assembled=StellarSdk.rpc.assembleTransaction(tx,sim).build();
 const op=assembled.operations[0];
 if(op.auth&&op.auth.length){
  const validUntil=(await rpc.getLatestLedger()).sequence+100;
  for(let i=0;i<op.auth.length;i++){
   const entry=op.auth[i],cred=typeof entry.credentials==="function"?entry.credentials():entry.credentials;
   const name=cred&&cred.switch?cred.switch().name:cred&&cred.type;
   if(name==="sorobanCredentialsSourceAccount")continue;
   op.auth[i]=await StellarSdk.authorizeEntry(entry,kp,validUntil,StellarSdk.Networks.TESTNET);
  }
 }
 onStage&&onStage("sign");
 assembled.sign(kp); onStage&&onStage("send");
 const sent=await rpc.sendTransaction(assembled);
 if(sent.status==="ERROR")throw new Error("Send failed. Try again.");
 onStage&&onStage("confirm");
 let got=await rpc.getTransaction(sent.hash);
 while(got.status==="NOT_FOUND"){await new Promise(r=>setTimeout(r,2000));got=await rpc.getTransaction(sent.hash)}
 if(got.status!=="SUCCESS")throw new Error("Transaction failed: "+got.status);
 return {hash:sent.hash,value:got.returnValue?StellarSdk.scValToNative(got.returnValue):null};
}
$("new-form").addEventListener("submit",async e=>{
 e.preventDefault();
 const btn=$("create-escrow");btn.disabled=true;
 try{
  const recipient=$("recipient").value.trim();
  if(!StellarSdk.StrKey.isValidEd25519PublicKey(recipient))throw new Error("Recipient address is not a valid Stellar address.");
  if(recipient===wallet.publicKey)throw new Error("Recipient address must be different from sender address.");
  const amount=$("amount").value,units=parseUnits(amount);
  if(units<=0n)throw new Error("Amount must be above zero.");
  const asset=ASSETS[pickedAsset];
  $("new-status").textContent="Creating "+asset.code+" escrow on Stellar testnet...";
  const addr=a=>StellarSdk.nativeToScVal(a,{type:"address"});
  const salt=crypto.getRandomValues(new Uint8Array(32));
  const out=await invoke(FACTORY,"create_escrow",[
   addr(wallet.publicKey),addr(recipient),addr(ARBITER),addr(asset.sac),
   StellarSdk.nativeToScVal(units,{type:"i128"}),
   StellarSdk.nativeToScVal(BigInt($("cure").value),{type:"u64"}),
   StellarSdk.nativeToScVal(BigInt(Math.floor(Date.now()/1000)+7*86400),{type:"u64"}),
   StellarSdk.nativeToScVal(0,{type:"u32"}),
   StellarSdk.nativeToScVal(BigInt($("dispute").value),{type:"u64"}),
   StellarSdk.nativeToScVal(Number($("timeout-rule").value),{type:"u32"}),
   StellarSdk.xdr.ScVal.scvBytes(salt)
  ],StellarSdk.Keypair.fromSecret(wallet.secret));
  const deal={escrow:String(out.value),hash:out.hash,recipient,sender:wallet.publicKey,amount,assetCode:asset.code,assetIssuer:asset.issuer,assetContract:asset.sac,state:"Proposed",cure:$("cure").selectedOptions[0].textContent,dispute:$("dispute").selectedOptions[0].textContent,timeoutRule:timeoutNames[Number($("timeout-rule").value)],createdAt:Date.now()};
  deals.unshift(deal);save();renderDeals();
  $("success-escrow").textContent=deal.escrow;$("success-hash").textContent=deal.hash;
  $("success-deal").textContent=deal.amount+" "+deal.assetCode+" to recipient "+short(deal.recipient);
  $("new-status").textContent="";showView("success");
 }catch(err){$("new-status").textContent=err.message||"Create escrow failed. Try again."}
 btn.disabled=false;
});
if(wallet&&wallet.publicKey)showHome();

$("amount").addEventListener("wheel",e=>{if(document.activeElement===e.target)e.target.blur()},{passive:true});

// Step 3 deal detail
let currentDeal=0, currentRole="sender";
const REFEREES=["GC334CANC7QQ2KMHR3ROSHRTRR6JPZNTK6QTCGWDLHPN46LXSR5FKLZW","GA2ORXRD7ETDRSXZEPWOCUB6GQP36HWVTSEGED637XYC4XEWFHZ23A55","GBSYNHJQZBRJW3WESHUA3TKNMFACMW4TKC3XB6QP7HFHTFJL3QRIN7NC"];
const stateNames=["Proposed","Accepted","Funded","Cure","Disputed","Released","Refunded","Settled","Cancelled"];
const fmtUnits=u=>{try{return (Number(BigInt(u))/1e7).toLocaleString(undefined,{maximumFractionDigits:7})}catch{return "0"}};
async function readContract(contractId,method){
 const account=await rpc.getAccount(wallet.publicKey);
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(contractId).call(method)).setTimeout(60).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 return StellarSdk.scValToNative(sim.result.retval);
}
function openDeal(i){currentDeal=i;renderDeal();showView("deal");refreshDealOnchain();}
function hashRow(label,hash){return hash?`<p class="addr-label">${label}</p><p><code>${hash}</code> <button class="ghost copy-hash" data-hash="${hash}">Copy hash</button></p>`:""}
function renderDeal(){
 const d=deals[currentDeal]; if(!d)return;
 document.querySelectorAll("#view-deal .role").forEach(b=>b.classList.toggle("active",b.dataset.role===currentRole));
 $("role-note").textContent={sender:"Viewing as Sender. You proposed the terms and deposit after recipient accepts.",recipient:"Viewing as Recipient. You accept the terms before sender can deposit.",referee:"Viewing as Referee. Read only in this step. Referees vote only if a dispute opens."}[currentRole];
 const asset=dealAsset(d);
 $("deal-amount").textContent=d.amount; $("deal-asset").textContent=asset.code;
 const shown=d.state==="Funded"?"Locked":(d.state||"Proposed");
 $("deal-state").textContent=shown;
 const order=["Proposed","Accepted","Funded"]; const idx=Math.max(0,order.indexOf(d.state||"Proposed"));
 document.querySelectorAll("#deal-steps li").forEach((li,j)=>{li.className=j<idx?"done":(j===idx?"active":"")});
 $("deal-escrow-balance").textContent=(d.escrowBalance|| (d.state==="Funded"?d.amount:"0"))+" "+asset.code;
 $("deal-sender-balance").textContent=fmtBal(assetBalance(asset.code))+" "+asset.code;
 const terms=[
  ["Sender address",d.sender||wallet.publicKey],["Recipient address",d.recipient],
  ["Escrow contract address",d.escrow],["Asset",asset.code],["Asset contract address",asset.sac],["Asset issuer address",asset.issuer],["Amount",d.amount+" "+asset.code],
  ["Cure window",d.cure||"1 day"],["Dispute window",d.dispute||"1 day"],
  ["If referees stay silent",d.timeoutRule||"Split 50/50"],
  ["Referee 1 address",REFEREES[0]],["Referee 2 address",REFEREES[1]],["Referee 3 address",REFEREES[2]],
  ["Arbiter contract address",ARBITER]];
 $("deal-terms").innerHTML=terms.map(([k,v])=>`<p><span>${k}</span><strong><code>${v}</code></strong></p>`).join("")+`<p class="muted">Arbiter contract counts referee votes. It holds no money.</p>`;
 let action="";
 const hasRecipientKey=recipientWallet&&recipientWallet.publicKey===d.recipient;
 if(currentRole==="recipient"&&d.state==="Proposed"){
  action=hasRecipientKey?`<button id="accept-btn" class="primary form-btn">Accept terms</button><p class="muted">Accepting signs on Stellar testnet with recipient wallet. No money moves yet.</p>`
   :`<button class="primary form-btn" disabled>Accept terms</button><p class="muted">Recipient wallet is not in this browser, so this page cannot sign for recipient.</p>`;
 }else if(currentRole==="sender"&&d.state==="Proposed"){
  action=`<button class="primary form-btn" disabled>Deposit ${d.amount} ${asset.code}</button><p class="muted">Waiting for recipient to accept. Deposit is locked until recipient accepts the terms.</p>`;
 }else if(currentRole==="sender"&&d.state==="Accepted"){
  action=`<button id="deposit-btn" class="primary form-btn">Deposit ${d.amount} ${asset.code}</button><p class="muted">Recipient accepted. Deposit locks the money in the escrow contract.</p>`;
 }else if(d.state==="Funded"){
  action=`<p class="locked-note">Money locked in escrow. Release and dispute come next.</p>`;
 }else if(currentRole==="referee"){
  action=`<p class="muted">Referee view is read only here. No dispute is open.</p>`;
 }else{
  action=`<p class="muted">Nothing for ${currentRole} to do in state ${shown}.</p>`;
 }
 $("deal-action").innerHTML=action;
 $("deal-hashes").innerHTML=hashRow("Creation hash",d.hash)+hashRow("Accept hash",d.acceptHash)+hashRow("Deposit hash",d.depositHash);
 document.querySelectorAll(".copy-hash").forEach(b=>b.addEventListener("click",async()=>{await navigator.clipboard.writeText(b.dataset.hash);b.textContent="Copied"}));
 const ab=$("accept-btn"); if(ab)ab.addEventListener("click",acceptDeal);
 const db=$("deposit-btn"); if(db)db.addEventListener("click",depositDeal);
}
async function refreshDealOnchain(){
 const d=deals[currentDeal]; if(!d||!wallet)return;
 try{
  const [st,bal]=await Promise.all([readContract(d.escrow,"get_state"),readContract(d.escrow,"get_balance")]);
  d.state=stateNames[Number(st)]||d.state; d.escrowBalance=fmtUnits(bal); save(); renderDeals(); renderDeal();
 }catch{}
 refresh().then(()=>{if(!$("view-deal").hidden)renderDeal()});
}
function dealStage(stage,label){
 $("deal-progress").hidden=false; $("deal-status").textContent=label;
 const order=["sign","send","confirm","done"]; const idx=order.indexOf(stage);
 document.querySelectorAll("[data-dstep]").forEach(li=>{const j=order.indexOf(li.dataset.dstep);li.className=j<idx?"done":(j===idx?"active":"")});
}
async function acceptDeal(){
 const d=deals[currentDeal]; const btn=$("accept-btn"); btn.disabled=true;
 try{
  dealStage("sign","Recipient accepting terms...");
  const out=await invoke(d.escrow,"accept",[],StellarSdk.Keypair.fromSecret(recipientWallet.secret),s=>dealStage(s,{sign:"Signing accept...",send:"Sending accept to Stellar testnet...",confirm:"Confirming accept..."}[s]));
  d.acceptHash=out.hash; d.state="Accepted"; save(); dealStage("done","Recipient accepted. Sender can deposit now.");
  renderDeals(); renderDeal(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Accept failed. Try again."); btn.disabled=false;}
}
async function depositDeal(){
 const d=deals[currentDeal]; const btn=$("deposit-btn"); btn.disabled=true;
 try{
  const asset=dealAsset(d);
  await refresh();
  if(Number(assetBalance(asset.code))<Number(d.amount)){
   dealStage("sign","Deposit blocked. Your "+asset.code+" balance is "+fmtBal(assetBalance(asset.code))+", this deal needs "+d.amount+" "+asset.code+"."+(asset.code==="USDC"?" Get test USDC from the Circle faucet on the home screen, select Stellar testnet, then refresh balance.":""));
   btn.disabled=false; return;
  }
  dealStage("sign","Sender depositing "+d.amount+" "+asset.code+"...");
  const out=await invoke(d.escrow,"deposit",[],StellarSdk.Keypair.fromSecret(wallet.secret),s=>dealStage(s,{sign:"Signing deposit...",send:"Sending deposit to Stellar testnet...",confirm:"Confirming deposit..."}[s]));
  d.depositHash=out.hash; d.state="Funded"; d.escrowBalance=d.amount; save();
  dealStage("done","Deposit confirmed. Money locked in escrow.");
  await refresh(); renderDeals(); renderDeal(); $("deal-progress").hidden=false;
 }catch(e){dealStage("sign",e.message||"Deposit failed. Try again."); btn.disabled=false;}
}
document.querySelectorAll("#view-deal .role").forEach(b=>b.addEventListener("click",()=>{currentRole=b.dataset.role;renderDeal()}));
$("success-open").addEventListener("click",()=>openDeal(0));
