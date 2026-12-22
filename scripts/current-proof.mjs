// Current contract live money proof, factory v9 arbiter v3 receptionist v4.
// Fresh sender recipient keys only in ../.keys/current-proof.json mode 600.
// Resumable in testnet-state.json currentProof. Never prints secrets.
import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts"; import { baseSepolia } from "viem/chains";
const root=path.join(path.dirname(fileURLToPath(import.meta.url)),"..");
const stateFile=path.join(root,"testnet-state.json");
const state=JSON.parse(fs.readFileSync(stateFile,"utf8"));
const baseKeys=JSON.parse(fs.readFileSync(path.join(root,".keys","keys.json"),"utf8"));
const rpc=new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const horizon=new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
const PASS=StellarSdk.Networks.TESTNET;
const FACTORY="CBCOBOIH32P36NCFLUQFC2DMBDQ7L7S4K4PWRRB32VT7JPWAIKJNACYP";
const ARBITER="CBHSYXVNLTMHYFRKG4Z3E2D7PDL4E5VOTMYZGFTTA2RF6SIJPWFEUFCV";
const RECEPTIONIST="CCGDWBXCOPLR5TEVSQWIDBINCNHX4QUS2ISOUHBPB2LWQLXUY5IKPLAG";
const SAC="CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const USDC_SAC="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const ISSUER=baseKeys.issuer.publicKey;
const USDC_ISSUER="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const FUND_URL="https://regcmnrlrohjnwquatgd.supabase.co/functions/v1/mana-fund";
const addr=a=>StellarSdk.nativeToScVal(a,{type:"address"});
const i128=n=>StellarSdk.nativeToScVal(BigInt(n),{type:"i128"});
const u64=n=>StellarSdk.nativeToScVal(BigInt(n),{type:"u64"});
const u32=n=>StellarSdk.nativeToScVal(n,{type:"u32"});
const units=n=>BigInt(n)*10000000n;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const clean=v=>JSON.parse(JSON.stringify(v,(_,x)=>typeof x==="bigint"?x.toString():x));
state.currentProof=state.currentProof||{contracts:{factory:FACTORY,arbiter:ARBITER,receptionist:RECEPTIONIST},steps:{},flows:{}};
const w=state.currentProof; w.steps=w.steps||{}; w.flows=w.flows||{};
const save=()=>fs.writeFileSync(stateFile,JSON.stringify(state,null,2)+"\n");
const kp={}; for(const [k,v] of Object.entries(baseKeys)) kp[k]=StellarSdk.Keypair.fromSecret(v.secretKey);

async function sendTx(signer,op){
 const account=await rpc.getAccount(signer.publicKey());
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:PASS}).addOperation(op).setTimeout(120).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
 const assembled=StellarSdk.rpc.assembleTransaction(tx,sim).build();
 const auth=assembled.operations[0].auth||[];
 const validUntil=(await rpc.getLatestLedger()).sequence+100;
 const all={...kp,sender:kp.freshSender,recipient:kp.freshRecipient};
 for(let i=0;i<auth.length;i++){
  const cred=typeof auth[i].credentials==="function"?auth[i].credentials():auth[i].credentials;
  const name=cred?.switch?cred.switch().name:cred?.type;
  if(name==="sorobanCredentialsSourceAccount") continue;
  const raw=cred?.address?.address??cred?.address;
  const address=typeof raw==="string"?raw:StellarSdk.Address.fromScAddress(typeof raw==="function"?raw():raw).toString();
  const signer2=Object.values(all).find(x=>x&&x.publicKey()===address)||signer;
  auth[i]=await StellarSdk.authorizeEntry(auth[i],signer2,validUntil,PASS);
 }
 assembled.sign(signer);
 const sent=await rpc.sendTransaction(assembled);
 if(sent.status==="ERROR") throw new Error("send failed "+JSON.stringify(sent));
 let got=await rpc.getTransaction(sent.hash);
 const deadline=Date.now()+120000;
 while(got.status==="NOT_FOUND"){ if(Date.now()>deadline) throw new Error("poll timeout "+sent.hash); await sleep(2000); got=await rpc.getTransaction(sent.hash); }
 if(got.status!=="SUCCESS") throw new Error("tx failed "+got.status+" "+sent.hash);
 return {hash:sent.hash,value:got.returnValue?clean(StellarSdk.scValToNative(got.returnValue)):null};
}
async function invoke(label,signer,contract,method,args=[]){
 if(w.steps[label]) { console.log("skip",label,w.steps[label].hash); return w.steps[label]; }
 const out=await sendTx(signer,new StellarSdk.Contract(contract).call(method,...args));
 w.steps[label]=out; save(); console.log(label,out.hash,JSON.stringify(out.value)); return out;
}
async function read(contract,method,args=[]){
 const account=await rpc.getAccount(kp.deployer.publicKey());
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:PASS})
  .addOperation(new StellarSdk.Contract(contract).call(method,...args)).setTimeout(60).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
 return clean(StellarSdk.scValToNative(sim.result.retval));
}
async function balance(address,code="MANAUSD",issuer=ISSUER){
 const a=await horizon.loadAccount(address);
 return a.balances.find(b=>b.asset_code===code&&b.asset_issuer===issuer)?.balance||"0";
}
async function balances(){ return {
 senderMana:await balance(kp.freshSender.publicKey()),recipientMana:await balance(kp.freshRecipient.publicKey()),
 senderUsdc:await balance(kp.freshSender.publicKey(),"USDC",USDC_ISSUER),recipientUsdc:await balance(kp.freshRecipient.publicKey(),"USDC",USDC_ISSUER)}; }
async function freshWallet(role){
 const file=path.join(root,".keys","current-proof.json"), backup=path.join(root,".keys","current-proof.backup.json");
 let rec=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):{};
 if(!rec[role]){
  const key=StellarSdk.Keypair.random();
  rec[role]={publicKey:key.publicKey(),secretKey:key.secret()};
  const body=JSON.stringify(rec,null,2);
  fs.writeFileSync(file,body,{mode:0o600}); fs.writeFileSync(backup,body,{mode:0o600});
 }
 fs.chmodSync(file,0o600); if(fs.existsSync(backup)) fs.chmodSync(backup,0o600);
 const key=StellarSdk.Keypair.fromSecret(rec[role].secretKey);
 if(key.publicKey()!==rec[role].publicKey) throw new Error("fresh key mismatch");
 return key;
}
async function setupWallet(role,key){
 if(w.steps[role+"Setup"]) return w.steps[role+"Setup"];
 const fb=await fetch("https://friendbot.stellar.org/?addr="+encodeURIComponent(key.publicKey()));
 if(!fb.ok) throw new Error("friendbot "+role);
 const acct=await horizon.loadAccount(key.publicKey());
 const tx=new StellarSdk.TransactionBuilder(acct,{fee:StellarSdk.BASE_FEE,networkPassphrase:PASS})
  .addOperation(StellarSdk.Operation.changeTrust({asset:new StellarSdk.Asset("MANAUSD",ISSUER)}))
  .addOperation(StellarSdk.Operation.changeTrust({asset:new StellarSdk.Asset("USDC",USDC_ISSUER)}))
  .setTimeout(60).build(); tx.sign(key);
 const trust=await horizon.submitTransaction(tx);
 const fundRes=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({address:key.publicKey()})});
 const fund=await fundRes.json().catch(()=>({})); if(!fundRes.ok) throw new Error("fund "+role+" "+JSON.stringify(fund));
 const poolRes=await fetch(FUND_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"pool-claim",address:key.publicKey()})});
 const pool=await poolRes.json().catch(()=>({})); if(!poolRes.ok) throw new Error("pool "+role+" "+JSON.stringify(pool));
 w.steps[role+"Setup"]={address:key.publicKey(),trustlineHash:trust.hash,fundingHash:fund.hash,poolClaimHash:pool.hash};
 save(); console.log(role,"setup",key.publicKey(),trust.hash,fund.hash,pool.hash); return w.steps[role+"Setup"];
}
kp.freshSender=await freshWallet("sender"); kp.freshRecipient=await freshWallet("recipient");
await setupWallet("sender",kp.freshSender); await setupWallet("recipient",kp.freshRecipient);
w.sender=kp.freshSender.publicKey(); w.recipient=kp.freshRecipient.publicKey();
if(!w.balancesBefore){ w.balancesBefore=await balances(); save(); }
console.log("wallets",w.sender,w.recipient,w.balancesBefore);

async function create(label,amount,asset=SAC,disputeWindow=3600,timeoutRule=2){
 const out=await invoke(label+"Create",kp.freshSender,FACTORY,"create_escrow",[
  addr(w.sender),addr(w.recipient),addr(ARBITER),addr(asset),i128(units(amount)),u64(3600),
  u64(Math.floor(Date.now()/1000)+7*86400),u32(1),u64(disputeWindow),u32(timeoutRule),
  StellarSdk.xdr.ScVal.scvBytes(crypto.createHash("sha256").update("current-proof-"+label).digest())]);
 return out.value;
}
async function funded(label,amount=100,disputeWindow=3600){
 const escrow=await create(label,amount,SAC,disputeWindow);
 await invoke(label+"Accept",kp.freshRecipient,escrow,"accept");
 await invoke(label+"Deposit",kp.freshSender,escrow,"deposit");
 return escrow;
}
async function finishFlow(name,data){
 const prior=w.flows[name]||{};
 if(prior.escrow&&!prior.skipped){ console.log("flow already recorded",name); return; }
 const {skipped,baseEthWei,baseUsdc6,...cleanPrior}=prior;
 w.flows[name]={...cleanPrior,...data,balancesBefore:prior.balancesBefore||data.balancesBefore,balancesAfter:await balances()};
 save(); console.log("flow",name,JSON.stringify(w.flows[name]));
}

// Normal release
{
 const before=await balances(); const escrow=await funded("normal");
 const rel=await invoke("normalRelease",kp.freshSender,escrow,"release",[addr(w.sender)]);
 await finishFlow("normalRelease",{escrow,amount:"100",releaseHash:rel.hash,releaseOutcome:rel.value,state:Number(await read(escrow,"get_state")),escrowBalance:String(await read(escrow,"get_balance")),balancesBefore:before});
}
// Clawback cure
{
 const before=await balances(); const escrow=await funded("clawback");
 const claw=await invoke("clawbackIssuer30",kp.issuer,SAC,"clawback",[addr(escrow),i128(units(30))]);
 const refused=await invoke("clawbackReleaseRefused",kp.freshSender,escrow,"release",[addr(w.sender)]);
 const cure=await invoke("clawbackCure30",kp.freshSender,escrow,"top_up",[i128(units(30))]);
 const rel=await invoke("clawbackRelease",kp.freshSender,escrow,"release",[addr(w.sender)]);
 await finishFlow("clawbackCure",{escrow,amount:"100",clawbackHash:claw.hash,refusedHash:refused.hash,refusedOutcome:refused.value,cureHash:cure.hash,releaseHash:rel.hash,releaseOutcome:rel.value,state:Number(await read(escrow,"get_state")),escrowBalance:String(await read(escrow,"get_balance")),balancesBefore:before});
}
// Dispute split
{
 const before=await balances(); const escrow=await funded("dispute");
 const dis=await invoke("disputeOpen",kp.freshSender,escrow,"dispute",[addr(w.sender)]);
 const v1=await invoke("disputeVote1",kp.referee1,ARBITER,"vote",[addr(escrow),addr(baseKeys.referee1.publicKey),u32(6000)]);
 const v2=await invoke("disputeVote2",kp.referee2,ARBITER,"vote",[addr(escrow),addr(baseKeys.referee2.publicKey),u32(6000)]);
 await finishFlow("disputeSplit",{escrow,amount:"100",disputeHash:dis.hash,vote1Hash:v1.hash,vote2Hash:v2.hash,state:Number(await read(escrow,"get_state")),escrowBalance:String(await read(escrow,"get_balance")),balancesBefore:before});
}
// Timeout silence
{
 const before=await balances(); const escrow=await funded("timeout",100,60);
 const dis=await invoke("timeoutDispute",kp.freshRecipient,escrow,"dispute",[addr(w.recipient)]);
 if(!w.steps.timeoutExpire){
  const deadline=Number(await read(escrow,"get_dispute_deadline"));
  const wait=Math.max(0,deadline*1000-Date.now()+3000);
  console.log("timeout wait ms",wait); await sleep(wait);
 }
 let exp;
 for(let attempt=0;;attempt++){
  try{ exp=await invoke("timeoutExpire",kp.deployer,escrow,"expire_dispute"); break; }
  catch(e){ if(!String(e.message).includes("#15")||attempt>=30) throw e; console.log("timeout still open, waiting"); await sleep(10000); }
 }
 await finishFlow("timeoutSilence",{escrow,amount:"100",disputeHash:dis.hash,expireHash:exp.hash,expirePaid:exp.value,state:Number(await read(escrow,"get_state")),escrowBalance:String(await read(escrow,"get_balance")),balancesBefore:before});
}
// Sweep extra and wrong asset
{
 const before=await balances(); const escrow=await funded("sweep");
 const extra=await invoke("sweepExtra25",kp.freshSender,SAC,"transfer",[addr(w.sender),addr(escrow),i128(units(25))]);
 const wrong=await invoke("sweepWrongUsdc1",kp.freshSender,USDC_SAC,"transfer",[addr(w.sender),addr(escrow),i128(units(1))]);
 const surplusBefore=String(await read(escrow,"get_surplus"));
 const sweep=await invoke("sweepSurplus",kp.deployer,escrow,"sweep");
 const sweepOther=await invoke("sweepOtherUsdc",kp.deployer,escrow,"sweep_other",[addr(USDC_SAC)]);
 const rel=await invoke("sweepRelease",kp.freshSender,escrow,"release",[addr(w.sender)]);
 await finishFlow("sweep",{escrow,amount:"100",extraHash:extra.hash,wrongAssetHash:wrong.hash,surplusBefore,sweepHash:sweep.hash,swept:sweep.value,sweepOtherHash:sweepOther.hash,sweptOther:sweepOther.value,releaseHash:rel.hash,state:Number(await read(escrow,"get_state")),escrowBalance:String(await read(escrow,"get_balance")),balancesBefore:before});
}
// Waiting accept reject, scan current factory by recipient only
{
 const before=await balances();
 const acceptEscrow=await create("waitingAccept",10);
 const rejectEscrow=await create("waitingReject",10);
 const count=Number(await read(FACTORY,"get_escrow_count")); const all=[];
 for(let start=0;start<count;start+=100) all.push(...await read(FACTORY,"get_escrows_page",[u32(start),u32(100)]));
 const waiting=[];
 for(const escrow of all){
  const terms=await read(escrow,"get_terms"); const st=Number(await read(escrow,"get_state"));
  if(terms.recipient===w.recipient&&st===0) waiting.push(escrow);
 }
 const acc=await invoke("waitingAcceptDeal",kp.freshRecipient,acceptEscrow,"accept");
 const rej=await invoke("waitingRejectDeal",kp.freshRecipient,rejectEscrow,"reject");
 let depositBlocked=false;
 try{ await sendTx(kp.freshSender,new StellarSdk.Contract(rejectEscrow).call("deposit")); }catch{ depositBlocked=true; }
 await finishFlow("waiting",{acceptEscrow,rejectEscrow,factoryCount:count,scanWaitingFound:waiting.length,scanFoundAccept:waiting.includes(acceptEscrow),scanFoundReject:waiting.includes(rejectEscrow),acceptHash:acc.hash,rejectHash:rej.hash,acceptState:Number(await read(acceptEscrow,"get_state")),rejectState:Number(await read(rejectEscrow,"get_state")),depositOnRejectedBlocked:depositBlocked,balancesBefore:before});
}
// Frozen pending claim
{
 const before=await balances(); const escrow=await funded("frozen");
 const dis=await invoke("frozenDispute",kp.freshSender,escrow,"dispute",[addr(w.sender)]);
 await invoke("frozenRecipient",kp.issuer,SAC,"set_authorized",[addr(w.recipient),StellarSdk.nativeToScVal(false,{type:"bool"})]);
 let v1,v2,pending,sweepPending,claimFrozen;
 try{
  v1=await invoke("frozenVote1",kp.referee1,ARBITER,"vote",[addr(escrow),addr(baseKeys.referee1.publicKey),u32(6000)]);
  v2=await invoke("frozenVote2",kp.referee2,ARBITER,"vote",[addr(escrow),addr(baseKeys.referee2.publicKey),u32(6000)]);
  pending=String(await read(escrow,"get_pending_recipient"));
  sweepPending=await invoke("frozenSweepPending",kp.deployer,escrow,"sweep");
  claimFrozen=await invoke("frozenClaimWhileFrozen",kp.deployer,escrow,"claim_pending");
 } finally {
  await invoke("frozenUnfreezeRecipient",kp.issuer,SAC,"set_authorized",[addr(w.recipient),StellarSdk.nativeToScVal(true,{type:"bool"})]);
 }
 const claim=await invoke("frozenClaimPending",kp.deployer,escrow,"claim_pending");
 await finishFlow("frozenPending",{escrow,amount:"100",disputeHash:dis.hash,vote1Hash:v1.hash,vote2Hash:v2.hash,pendingRecipient:pending,sweepWhilePending:sweepPending.value,claimWhileFrozen:claimFrozen.value,claimHash:claim.hash,claimPaid:claim.value,pendingAfter:String(await read(escrow,"get_pending_recipient")),state:Number(await read(escrow,"get_state")),escrowBalance:String(await read(escrow,"get_balance")),balancesBefore:before});
}
// CCTP current receptionist, 1 USDC if Base wallet funded
{
 const before=await balances();
 const evmRec=JSON.parse(fs.readFileSync(path.join(root,".keys","evm.json"),"utf8"));
 const evm=privateKeyToAccount(evmRec.privateKey);
 const pub=createPublicClient({chain:baseSepolia,transport:http("https://sepolia.base.org")});
 const wallet=createWalletClient({account:evm,chain:baseSepolia,transport:http("https://sepolia.base.org")});
 const erc20=parseAbi(["function balanceOf(address) view returns (uint256)","function approve(address,uint256) returns (bool)"]);
 const messenger=parseAbi(["function depositForBurnWithHook(uint256 amount,uint32 destinationDomain,bytes32 mintRecipient,address burnToken,bytes32 destinationCaller,uint256 maxFee,uint32 minFinalityThreshold,bytes hookData)"]);
 const baseUsdc="0x036CbD53842c5426634e7929541eC2318f3dCF7e";
 const tokenMessenger="0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA";
 const eth=await pub.getBalance({address:evm.address});
 const usdc=await pub.readContract({address:baseUsdc,abi:erc20,functionName:"balanceOf",args:[evm.address]});
 console.log("cctp base",evm.address,"ethWei",eth.toString(),"usdc6",usdc.toString());
 if(eth===0n||usdc<1000000n){
  w.flows.cctp={skipped:"Base Sepolia wallet lacks ETH gas or 1 USDC",baseAddress:evm.address,baseEthWei:eth.toString(),baseUsdc6:usdc.toString(),balancesBefore:before,balancesAfter:await balances()}; save();
 } else {
  const escrow=await create("cctp",1,USDC_SAC);
  await invoke("cctpAccept",kp.freshRecipient,escrow,"accept");
  if(!w.steps.cctpBaseApprove){
   const hash=await wallet.writeContract({address:baseUsdc,abi:erc20,functionName:"approve",args:[tokenMessenger,1000000n]});
   await pub.waitForTransactionReceipt({hash}); w.steps.cctpBaseApprove={hash}; save(); console.log("cctp approve",hash);
  }
  if(!w.steps.cctpBaseBurn){
   const forwarder="CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
   const mintRecipient="0x"+Buffer.from(StellarSdk.StrKey.decodeContract(forwarder)).toString("hex");
   const hook=Buffer.concat([Buffer.alloc(24),Buffer.from([0,0,0,0]),
    (()=>{const b=Buffer.alloc(4);b.writeUInt32BE(RECEPTIONIST.length);return b;})(),
    Buffer.from(RECEPTIONIST,"utf8"),Buffer.from("MANA","utf8"),Buffer.from(escrow,"utf8")]);
   const hash=await wallet.writeContract({address:tokenMessenger,abi:messenger,functionName:"depositForBurnWithHook",
    args:[1000000n,27,mintRecipient,baseUsdc,mintRecipient,0n,2000,"0x"+hook.toString("hex")]});
   const receipt=await pub.waitForTransactionReceipt({hash}); if(receipt.status!=="success") throw new Error("cctp burn reverted");
   w.steps.cctpBaseBurn={hash}; save(); console.log("cctp burn",hash);
  }
  if(!w.cctpMessage){
   const url=`https://iris-api-sandbox.circle.com/v2/messages/6?transactionHash=${w.steps.cctpBaseBurn.hash}`;
   for(let i=0;i<180;i++){
    const res=await fetch(url);
    if(res.ok){ const data=await res.json(); const m=data.messages?.[0];
     if(m?.status==="complete"&&m.message&&m.attestation&&m.attestation!=="PENDING"){ w.cctpMessage=m.message; w.cctpAttestation=m.attestation; save(); console.log("cctp attestation complete"); break; }
     console.log("cctp attestation",m?.status||"waiting");
    } else console.log("cctp attestation http",res.status);
    await sleep(10000);
   }
   if(!w.cctpMessage) throw new Error("cctp attestation timeout");
  }
  const receive=await invoke("cctpReceive",kp.deployer,RECEPTIONIST,"receive",[
   StellarSdk.xdr.ScVal.scvBytes(Buffer.from(w.cctpMessage.replace(/^0x/,""),"hex")),
   StellarSdk.xdr.ScVal.scvBytes(Buffer.from(w.cctpAttestation.replace(/^0x/,""),"hex"))]);
  const rel=await invoke("cctpRelease",kp.freshSender,escrow,"release",[addr(w.sender)]);
  const ethAfter=await pub.getBalance({address:evm.address});
  const usdcAfter=await pub.readContract({address:baseUsdc,abi:erc20,functionName:"balanceOf",args:[evm.address]});
  await finishFlow("cctp",{escrow,amount:"1 USDC",baseAddress:evm.address,baseEthWeiBefore:eth.toString(),baseUsdc6Before:usdc.toString(),baseEthWeiAfter:ethAfter.toString(),baseUsdc6After:usdcAfter.toString(),createHash:w.steps.cctpCreate.hash,acceptHash:w.steps.cctpAccept.hash,approveHash:w.steps.cctpBaseApprove.hash,burnHash:w.steps.cctpBaseBurn.hash,receiveHash:receive.hash,receiveOutcome:receive.value,releaseHash:rel.hash,releaseOutcome:rel.value,state:Number(await read(escrow,"get_state")),escrowBalance:String(await read(escrow,"get_balance")),balancesBefore:before});
 }
}
w.balancesAfter=await balances(); w.completedAt=new Date().toISOString(); save();
console.log("CURRENT PROOF DONE",JSON.stringify({sender:w.sender,recipient:w.recipient,balancesBefore:w.balancesBefore,balancesAfter:w.balancesAfter,flows:Object.keys(w.flows)},null,2));
