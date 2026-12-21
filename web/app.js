const StellarSdk=window.StellarSdk;
const ISSUER="GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const ASSET=new StellarSdk.Asset("MANAUSD",ISSUER);
const HORIZON="https://horizon-testnet.stellar.org";
const FUND_URL="https://regcmnrlrohjnwquatgd.supabase.co/functions/v1/mana-fund";
const FACTORY="CBEXC3L7YZXHXMXCGKJTYZQB5FMKQTX6RJ47NSU7U4ZICJRMDOX5Z3R4";
const ARBITER="CBXQ7VVCDRGF4RZUAR46Y3JYPJBNEA4IDJ36534OT2ZIK2DODW3ZSE6G";
const SAC="CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const server=new StellarSdk.Horizon.Server(HORIZON);
const rpc=new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const $=id=>document.getElementById(id);
const load=(k,f)=>{try{return JSON.parse(localStorage.getItem(k)||"null")??f}catch{return f}};
let wallet=load("mana-wallet",null), recipientWallet=load("mana-recipient",null), deals=load("mana-deals",[]);
const short=a=>a?a.slice(0,6)+"..."+a.slice(-6):"";
const save=()=>{localStorage.setItem("mana-wallet",JSON.stringify(wallet));localStorage.setItem("mana-deals",JSON.stringify(deals));if(recipientWallet)localStorage.setItem("mana-recipient",JSON.stringify(recipientWallet))};

function showView(name){
 document.querySelectorAll(".view").forEach(v=>v.hidden=v.id!=="view-"+name);
 document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
 window.scrollTo(0,0);
}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));
document.querySelectorAll(".role").forEach(b=>b.addEventListener("click",()=>{document.querySelectorAll(".role").forEach(x=>x.classList.remove("active"));b.classList.add("active")}));

function dealHtml(d){return `<article class="deal"><div><strong>${d.amount} MANAUSD</strong><span class="state">${d.state||"Proposed"}</span><p>Recipient address ${short(d.recipient)}</p><p>Escrow contract address <code>${d.escrow}</code></p></div></article>`}
function renderDeals(){
 const empty=`<div class="empty"><h3>No deals yet</h3><p>Create your first escrow. Recipient accepts before money locks.</p><button class="primary small-btn" onclick="document.querySelector('[data-view=new]').click()">New escrow</button></div>`;
 const html=deals.length?deals.map(dealHtml).join(""):empty;
 $("deals-list").innerHTML=html;$("deals-list-2").innerHTML=html;
 $("activity-list").innerHTML=deals.length?deals.map(d=>`<p>Deal created ${d.amount} MANAUSD<br><code>${d.hash}</code></p>`).join(""):`<p class="muted">No activity yet.</p>`;
}
function showHome(){
 $("welcome").hidden=true;$("shell").hidden=false;
 $("copy").textContent=short(wallet.publicKey)+"  Copy address";
 $("settings-addr").textContent=wallet.publicKey;
 if(wallet.balance)$("balance").textContent=Number(wallet.balance).toLocaleString();
 if(recipientWallet&&recipientWallet.publicKey){$("recipient").value=recipientWallet.publicKey;$("recipient-status").textContent="Recipient wallet ready, funded 1,000 MANAUSD."}
 $("fund-note").hidden=localStorage.getItem("mana-funded-seen")==="1";
 renderDeals();summary();refresh();
}
async function refresh(){
 if(!wallet)return;
 try{
  const acct=await server.loadAccount(wallet.publicKey);
  const m=acct.balances.find(b=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
    wallet.balance=m?m.balance:"0";save();
  $("balance").textContent=Number(wallet.balance).toLocaleString(undefined,{maximumFractionDigits:7});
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
  .addOperation(StellarSdk.Operation.changeTrust({asset:ASSET})).setTimeout(60).build();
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
  wallet={publicKey:kp.publicKey(),secret:kp.secret(),balance:"1000"};save();step("wallet","done");
  const stages=["friendbot","trustline","fund"];let i=0;
  wallet.fundingHash=await fundWallet(kp,s=>{step(s,"active");$("status").textContent={friendbot:"Funding test XLM...",trustline:"Adding MANAUSD to your wallet...",fund:"Sending 1,000 MANAUSD test money..."}[s];if(i>0)step(stages[i-1],"done");i++});
  step("fund","done");save();$("status").textContent="Wallet ready.";showHome();
 }catch(e){$("status").textContent=e.message||"Something failed. Try again.";btn.disabled=false;$("welcome").classList.remove("creating")}
}
$("create").addEventListener("click",create);
$("copy").addEventListener("click",async()=>{await navigator.clipboard.writeText(wallet.publicKey);$("copy").textContent="Address copied"});
$("refresh").addEventListener("click",refresh);
$("fund-dismiss").addEventListener("click",()=>{localStorage.setItem("mana-funded-seen","1");$("fund-note").hidden=true});

$("create-recipient").addEventListener("click",async()=>{
 const btn=$("create-recipient");btn.disabled=true;
 try{
  $("recipient-status").textContent="Creating recipient wallet and funding 1,000 MANAUSD...";
  const kp=StellarSdk.Keypair.random();
  recipientWallet={publicKey:kp.publicKey(),secret:kp.secret(),balance:"1000"};save();
  recipientWallet.fundingHash=await fundWallet(kp);save();
  $("recipient").value=kp.publicKey();
  $("recipient-status").textContent="Recipient wallet ready, funded 1,000 MANAUSD. Address filled in.";
  summary();
 }catch(e){$("recipient-status").textContent=e.message||"Recipient wallet failed. Try again."}
 btn.disabled=false;
});

const timeoutNames=["Refund sender","Release recipient","Split 50/50"];
function summary(){
 const r=$("recipient").value.trim(),amt=$("amount").value||"0";
 $("summary").innerHTML=`<p><span>Sender address</span><strong>${wallet?short(wallet.publicKey):""}</strong></p>
 <p><span>Recipient address</span><strong>${r?short(r):"Not set"}</strong></p>
 <p><span>Amount</span><strong>${amt} MANAUSD</strong></p>
 <p><span>Cure window</span><strong>${$("cure").selectedOptions[0].textContent}</strong></p>
 <p><span>Dispute window</span><strong>${$("dispute").selectedOptions[0].textContent}</strong></p>
 <p><span>Referees silent</span><strong>${timeoutNames[Number($("timeout-rule").value)]}</strong></p>`;
}
["recipient","amount","cure","dispute","timeout-rule"].forEach(id=>$(id).addEventListener("input",summary));

function parseUnits(v){const [w,f=""]=String(v).trim().split(".");if(!/^\d+$/.test(w)||!/^\d*$/.test(f)||f.length>7)throw new Error("Amount is not valid.");return BigInt(w)*10000000n+BigInt(f.padEnd(7,"0")||"0")}
async function invokeFactory(args,kp){
 const account=await rpc.getAccount(kp.publicKey());
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
  .addOperation(new StellarSdk.Contract(FACTORY).call("create_escrow",...args)).setTimeout(120).build();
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
 assembled.sign(kp);
 const sent=await rpc.sendTransaction(assembled);
 if(sent.status==="ERROR")throw new Error("Send failed. Try again.");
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
  $("new-status").textContent="Creating escrow on Stellar testnet...";
  const addr=a=>StellarSdk.nativeToScVal(a,{type:"address"});
  const salt=crypto.getRandomValues(new Uint8Array(32));
  const out=await invokeFactory([
   addr(wallet.publicKey),addr(recipient),addr(ARBITER),addr(SAC),
   StellarSdk.nativeToScVal(units,{type:"i128"}),
   StellarSdk.nativeToScVal(BigInt($("cure").value),{type:"u64"}),
   StellarSdk.nativeToScVal(BigInt(Math.floor(Date.now()/1000)+7*86400),{type:"u64"}),
   StellarSdk.nativeToScVal(0,{type:"u32"}),
   StellarSdk.nativeToScVal(BigInt($("dispute").value),{type:"u64"}),
   StellarSdk.nativeToScVal(Number($("timeout-rule").value),{type:"u32"}),
   StellarSdk.xdr.ScVal.scvBytes(salt)
  ],StellarSdk.Keypair.fromSecret(wallet.secret));
  const deal={escrow:String(out.value),hash:out.hash,recipient,amount,state:"Proposed",createdAt:Date.now()};
  deals.unshift(deal);save();renderDeals();
  $("success-escrow").textContent=deal.escrow;$("success-hash").textContent=deal.hash;
  $("new-status").textContent="";showView("success");
 }catch(err){$("new-status").textContent=err.message||"Create escrow failed. Try again."}
 btn.disabled=false;
});
if(wallet&&wallet.publicKey)showHome();

$("amount").addEventListener("wheel",e=>{if(document.activeElement===e.target)e.target.blur()},{passive:true});
