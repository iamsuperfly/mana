// Mana second review fixes live proof. Deploy factory v7 and
// receptionist v3, keep arbiter v2, prove claim_pending after post
// settlement clawback pays both pending shares partially.
// Keys only in ../.keys. Never prints a secret. Resumable through
// testnet-state.json review2Fixes.
import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
const here=path.dirname(fileURLToPath(import.meta.url)), root=path.join(here,"..");
const stateFile=path.join(root,"testnet-state.json");
const keys=JSON.parse(fs.readFileSync(path.join(root,".keys","keys.json"),"utf8"));
const state=JSON.parse(fs.readFileSync(stateFile,"utf8"));
const rpc=new StellarSdk.rpc.Server("https://soroban-testnet.stellar.org");
const horizon=new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
const PASSPHRASE=StellarSdk.Networks.TESTNET;
const SAC="CDSR64XMIJJKYDPQ7ZDGSY4J3NDBWV77RRPZ2EQIAEYBHBLXZOJEZ2RR";
const USDC_SAC="CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const FORWARDER="CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ";
const ARBITER="CCJCJ5ESZ4SU6LRETMDC2YTGECNHE77UT3I4RCXVR5HBAX25EJGYVS4X";
const ISSUER=keys.issuer.publicKey;
const addr=a=>StellarSdk.nativeToScVal(a,{type:"address"});
const i128=n=>StellarSdk.nativeToScVal(BigInt(n),{type:"i128"});
const u64=n=>StellarSdk.nativeToScVal(BigInt(n),{type:"u64"});
const u32=n=>StellarSdk.nativeToScVal(n,{type:"u32"});
const bool=n=>StellarSdk.nativeToScVal(n,{type:"bool"});
const save=()=>fs.writeFileSync(stateFile,JSON.stringify(state,null,2)+"\n");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const kp=Object.fromEntries(Object.entries(keys).map(([k,v])=>[k,StellarSdk.Keypair.fromSecret(v.secretKey)]));
async function sendTx(signer,op){
 const account=await rpc.getAccount(signer.publicKey());
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:PASSPHRASE}).addOperation(op).setTimeout(120).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 const assembled=StellarSdk.rpc.assembleTransaction(tx,sim).build();
 const auth=assembled.operations[0].auth||[];
 const validUntil=(await rpc.getLatestLedger()).sequence+100;
 for(let i=0;i<auth.length;i++){
  const cred=typeof auth[i].credentials==="function"?auth[i].credentials():auth[i].credentials;
  const name=cred?.switch?cred.switch().name:cred?.type;
  if(name!=="sorobanCredentialsSourceAccount")auth[i]=await StellarSdk.authorizeEntry(auth[i],signer,validUntil,PASSPHRASE);
 }
 assembled.sign(signer);
 const sent=await rpc.sendTransaction(assembled);
 if(sent.status==="ERROR")throw new Error("send failed");
 let got=await rpc.getTransaction(sent.hash);
 const deadline=Date.now()+120000;
 while(got.status==="NOT_FOUND"){
  if(Date.now()>=deadline)throw new Error("tx not confirmed within 120 seconds "+sent.hash);
  await sleep(2000);got=await rpc.getTransaction(sent.hash);
 }
 if(got.status!=="SUCCESS")throw new Error("tx failed "+got.status);
 return{hash:sent.hash,value:got.returnValue?StellarSdk.scValToNative(got.returnValue):null};
}
const invoke=(signer,contract,method,args=[])=>sendTx(signer,new StellarSdk.Contract(contract).call(method,...args));
async function read(contract,method,args=[]){
 const account=await rpc.getAccount(kp.deployer.publicKey());
 const tx=new StellarSdk.TransactionBuilder(account,{fee:StellarSdk.BASE_FEE,networkPassphrase:PASSPHRASE}).addOperation(new StellarSdk.Contract(contract).call(method,...args)).setTimeout(60).build();
 const sim=await rpc.simulateTransaction(tx);
 if(StellarSdk.rpc.Api.isSimulationError(sim))throw new Error(sim.error);
 return StellarSdk.scValToNative(sim.result.retval);
}
function contractAddress(deployerPub,salt){
 const preimage=StellarSdk.xdr.HashIdPreimage.envelopeTypeContractId(new StellarSdk.xdr.HashIdPreimageContractId({
  networkId:crypto.createHash("sha256").update(PASSPHRASE).digest(),
  contractIdPreimage:StellarSdk.xdr.ContractIdPreimage.contractIdPreimageFromAddress(new StellarSdk.xdr.ContractIdPreimageFromAddress({
   address:StellarSdk.Address.fromString(deployerPub).toScAddress(),salt})),
 }));
 return StellarSdk.StrKey.encodeContract(crypto.createHash("sha256").update(preimage.toXDR()).digest());
}
async function balance(address,code="MANAUSD",issuer=ISSUER){
 const acct=await horizon.loadAccount(address);
 return acct.balances.find(b=>b.asset_code===code&&b.asset_issuer===issuer)?.balance||"0";
}
state.review2Fixes=state.review2Fixes||{};
const w=state.review2Fixes; w.uploads=w.uploads||{}; w.arbiter=ARBITER;
async function upload(name){
 if(w.uploads[name])return w.uploads[name];
 const wasm=fs.readFileSync(path.join(root,"target/wasm32v1-none/release",`mana_${name}.wasm`));
 const out=await sendTx(kp.deployer,StellarSdk.Operation.uploadContractWasm({wasm}));
 w.uploads[name]={hash:out.hash,wasmHash:Buffer.from(out.value).toString("hex")};save();
 console.log(`upload ${name} ${out.hash} wasm ${w.uploads[name].wasmHash}`);return w.uploads[name];
}
async function deploy(name,wasmHash,args,salt=crypto.randomBytes(32)){
 if(w[name])return w[name];
 const out=await sendTx(kp.deployer,StellarSdk.Operation.createCustomContract({
  address:StellarSdk.Address.fromString(kp.deployer.publicKey()),wasmHash:Buffer.from(wasmHash,"hex"),salt,constructorArgs:args}));
 w[name]=out.value;w[name+"DeployHash"]=out.hash;save();
 console.log(`deploy ${name} ${out.value} ${out.hash}`);return out.value;
}
const escrowWasm=await upload("escrow");
const factoryWasm=await upload("factory");
const receptionistWasm=await upload("receptionist");
const factory=await deploy("factory",factoryWasm.wasmHash,[StellarSdk.xdr.ScVal.scvBytes(Buffer.from(escrowWasm.wasmHash,"hex"))]);
if(!w.receptionistSalt){w.receptionistSalt=crypto.randomBytes(32).toString("hex");save();}
const receptionistSalt=Buffer.from(w.receptionistSalt,"hex");
const receptionistId=contractAddress(kp.deployer.publicKey(),receptionistSalt);
const receptionist=await deploy("receptionist",receptionistWasm.wasmHash,[
 addr(FORWARDER),addr(USDC_SAC),StellarSdk.nativeToScVal(receptionistId,{type:"string"}),addr(kp.deployer.publicKey())],receptionistSalt);
if(receptionist!==receptionistId)throw new Error("receptionist id mismatch");
if(!w.proof){
 const senderBefore=await balance(keys.sender.publicKey);
 const recipientBefore=await balance(keys.recipient.publicKey);
 const create=await invoke(kp.sender,factory,"create_escrow",[
  addr(keys.sender.publicKey),addr(keys.recipient.publicKey),addr(ARBITER),addr(SAC),
  i128(100_0000000),u64(3600),u64(Math.floor(Date.now()/1000)+7*86400),u32(1),u64(3600),u32(2),
  StellarSdk.xdr.ScVal.scvBytes(crypto.randomBytes(32))]);
 const escrow=create.value;
 const accept=await invoke(kp.recipient,escrow,"accept");
 const deposit=await invoke(kp.sender,escrow,"deposit");
 const dispute=await invoke(kp.sender,escrow,"dispute",[addr(keys.sender.publicKey)]);
 await invoke(kp.issuer,SAC,"set_authorized",[addr(keys.recipient.publicKey),bool(false)]);
 await invoke(kp.issuer,SAC,"set_authorized",[addr(keys.sender.publicKey),bool(false)]);
 let vote1,vote2,pendingRecipient,pendingSender,claimFrozen,clawback;
 try{
  vote1=await invoke(kp.referee1,ARBITER,"vote",[addr(escrow),addr(keys.referee1.publicKey),u32(6000)]);
  vote2=await invoke(kp.referee2,ARBITER,"vote",[addr(escrow),addr(keys.referee2.publicKey),u32(6000)]);
  pendingRecipient=String(await read(escrow,"get_pending_recipient"));
  pendingSender=String(await read(escrow,"get_pending_sender"));
  const frozen=await invoke(kp.deployer,escrow,"claim_pending");
  claimFrozen=String(frozen.value);
  clawback=await invoke(kp.issuer,SAC,"clawback",[addr(escrow),i128(30_0000000)]);
 }finally{
  await invoke(kp.issuer,SAC,"set_authorized",[addr(keys.recipient.publicKey),bool(true)]);
  await invoke(kp.issuer,SAC,"set_authorized",[addr(keys.sender.publicKey),bool(true)]);
 }
 const senderMid=await balance(keys.sender.publicKey);
 const recipientMid=await balance(keys.recipient.publicKey);
 const claim=await invoke(kp.deployer,escrow,"claim_pending");
 w.proof={
  escrow,createHash:create.hash,acceptHash:accept.hash,depositHash:deposit.hash,disputeHash:dispute.hash,
  vote1Hash:vote1.hash,vote2Hash:vote2.hash,pendingRecipient,pendingSender,claimFrozen,
  clawbackHash:clawback.hash,claimPendingHash:claim.hash,claimPendingPaid:String(claim.value),
  pendingRecipientAfter:String(await read(escrow,"get_pending_recipient")),
  pendingSenderAfter:String(await read(escrow,"get_pending_sender")),
  finalState:Number(await read(escrow,"get_state")),finalBalance:String(await read(escrow,"get_balance")),
  senderBefore,recipientBefore,senderMid,recipientMid,
  senderAfter:await balance(keys.sender.publicKey),recipientAfter:await balance(keys.recipient.publicKey),
  factoryCount:Number(await read(factory,"get_escrow_count")),
  factoryPage:await read(factory,"get_escrows_page",[u32(0),u32(100)]),
 };
 save();console.log("review2 proof",JSON.stringify(w.proof,null,2));
}else console.log("review2 proof already recorded",w.proof.escrow);
console.log(JSON.stringify({factory,receptionist,arbiter:ARBITER,uploads:w.uploads},null,2));
