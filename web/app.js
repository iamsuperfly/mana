
const StellarSdk=window.StellarSdk;
const ISSUER="GDSAAANA337M2MZ6OGBJHZAACWQHK7ZVPTJH5RZGIZ2NKLNBCGVLLRSO";
const ASSET=new StellarSdk.Asset("MANAUSD",ISSUER);
const HORIZON="https://horizon-testnet.stellar.org";
const FUND_URL="https://regcmnrlrohjnwquatgd.supabase.co/functions/v1/mana-fund";
const server=new StellarSdk.Horizon.Server(HORIZON);
const $=id=>document.getElementById(id);
let wallet=null;
try{wallet=JSON.parse(localStorage.getItem("mana-wallet")||"null")}catch{}
function short(a){return a.slice(0,6)+"..."+a.slice(-6)}
function showHome(){
 $("welcome").hidden=true;$("home").hidden=false;
 $("copy").textContent=short(wallet.publicKey)+"  Copy address";
 if(wallet.balance)$("balance").textContent=Number(wallet.balance).toLocaleString();
 refresh();
}
async function refresh(){
 if(!wallet)return;
 try{
  const acct=await server.loadAccount(wallet.publicKey);
  const m=acct.balances.find(b=>b.asset_code==="MANAUSD"&&b.asset_issuer===ISSUER);
  const x=acct.balances.find(b=>b.asset_type==="native");
  wallet.balance=m?m.balance:"0";localStorage.setItem("mana-wallet",JSON.stringify(wallet));
  $("balance").textContent=Number(wallet.balance).toLocaleString(undefined,{maximumFractionDigits:7});
  if(x)$("xlm").textContent=Number(x.balance).toFixed(2)+" test XLM for fees.";
 }catch(e){$("fund-note").textContent="Wallet saved in this browser. Balance refresh will retry."}
}
function step(name,state){
 document.querySelectorAll("#steps li").forEach(li=>{
  if(li.dataset.step===name)li.className=state;
 });
}
async function create(){
 const btn=$("create");btn.disabled=true;$("steps").hidden=false;
 try{
  step("wallet","active");$("status").textContent="Creating your test wallet...";
  const kp=StellarSdk.Keypair.random();
  wallet={publicKey:kp.publicKey(),secret:kp.secret(),balance:"0"};
  localStorage.setItem("mana-wallet",JSON.stringify(wallet));step("wallet","done");
  step("friendbot","active");$("status").textContent="Funding test XLM...";
  const fb=await fetch("https://friendbot.stellar.org/?addr="+encodeURIComponent(kp.publicKey()));
  if(!fb.ok)throw new Error("Friendbot funding failed. Try again.");
  step("friendbot","done");
  step("trustline","active");$("status").textContent="Adding MANAUSD to your wallet...";
  const acct=await server.loadAccount(kp.publicKey());
  const tx=new StellarSdk.TransactionBuilder(acct,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET})
   .addOperation(StellarSdk.Operation.changeTrust({asset:ASSET})).setTimeout(60).build();
  tx.sign(kp);await server.submitTransaction(tx);step("trustline","done");
  step("fund","active");$("status").textContent="Sending 1,000 MANAUSD test money...";
  const res=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:kp.publicKey()})});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.error||"Test money funding failed. Wallet is saved, refresh to retry.");
  wallet.fundingHash=data.hash||null;localStorage.setItem("mana-wallet",JSON.stringify(wallet));
  step("fund","done");$("status").textContent="Wallet ready.";
  showHome();
 }catch(e){
  $("status").textContent=e.message||"Something failed. Try again.";
  btn.disabled=false;
  if(wallet&&wallet.publicKey){$("fund-note").textContent=$("status").textContent}
 }
}
$("create").addEventListener("click",create);
$("copy").addEventListener("click",async()=>{await navigator.clipboard.writeText(wallet.publicKey);$("copy").textContent="Address copied"});
$("refresh").addEventListener("click",refresh);
if(wallet&&wallet.publicKey)showHome();
