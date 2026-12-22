import * as StellarSdk from "@stellar/stellar-sdk";
import fs from "node:fs"; import crypto from "node:crypto";
const poolFile=JSON.parse(fs.readFileSync("/home/hatch/workspace/mana/.keys/usdc-pool.json","utf8"));
const secret=poolFile.secretKey||poolFile.secret||poolFile.privateKey;
const kp=StellarSdk.Keypair.fromSecret(secret);
const POOL="GA2CJMDVWMMQUZTGSMVH27QZS4U7HPWATBLXKB7TCLAQ5Q5REQ4ZPK5B";
const USDC="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
if(kp.publicKey()!==POOL)throw new Error("pool key mismatch");
const server=new StellarSdk.Horizon.Server("https://horizon-testnet.stellar.org");
let page=await server.payments().forAccount(POOL).limit(200).order("asc").call();
const recipients=new Set(); let scanned=0;
while(page&&page.records.length){
 for(const r of page.records){scanned++;if(r.type==="payment"&&r.from===POOL&&r.asset_code==="USDC"&&r.asset_issuer===USDC&&Number(r.amount)===4)recipients.add(r.to);}
 page=await page.next().catch(()=>null);
}
const acct=await server.loadAccount(POOL);
const missing=[...recipients].filter(a=>!acct.data_attr[crypto.createHash("sha256").update(a).digest("hex")]);
console.log(JSON.stringify({scanned,uniqueClaimants:recipients.size,alreadyMarked:recipients.size-missing.length,missing:missing.length,poolUsdc:acct.balances.find(b=>b.asset_code==="USDC")?.balance}));
for(let i=0;i<missing.length;i+=50){
 const source=await server.loadAccount(POOL);
 const builder=new StellarSdk.TransactionBuilder(source,{fee:StellarSdk.BASE_FEE,networkPassphrase:StellarSdk.Networks.TESTNET});
 for(const a of missing.slice(i,i+50))builder.addOperation(StellarSdk.Operation.manageData({name:crypto.createHash("sha256").update(a).digest("hex"),value:a}));
 const tx=builder.setTimeout(120).build();tx.sign(kp);
 const out=await server.submitTransaction(tx);
 console.log("backfill batch",i/50+1,"count",Math.min(50,missing.length-i),"hash",out.hash);
}
const after=await server.loadAccount(POOL);
console.log(JSON.stringify({markers:Object.keys(after.data_attr||{}).length,poolUsdc:after.balances.find(b=>b.asset_code==="USDC")?.balance}));
