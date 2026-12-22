export interface TxResult<T = any> { hash: string; value: T; }
export interface ManaOptions { rpcUrl?: string; networkPassphrase?: string; factory?: string; arbiter?: string; receptionist?: string; signers?: Record<string, string>; secret?: string; source?: string; }
export interface CreateEscrowArgs { sender: string; recipient: string; arbiter?: string; token: string; amount: bigint | number | string; cureWindowSecs?: number; deadline?: number; refundRule?: "sender" | "arbiter" | "recipient" | number; disputeWindowSecs?: number; timeoutRule?: "sender" | "recipient" | "split" | number; salt?: Buffer; }
export declare const TESTNET: { rpcUrl: string; networkPassphrase: string; factory: string; arbiter: string; receptionist: string; manaUsdSac: string; usdcSac: string };
export declare const RefundRule: Record<string, number>;
export declare const TimeoutRule: Record<string, number>;
export declare const EscrowState: string[];
export declare class ManaError extends Error { code?: number; }
export declare function plainError(error: unknown, context?: string): ManaError;
export declare function parseUnits(value: string | number, decimals?: number): bigint;
export declare function formatUnits(value: bigint | number | string, decimals?: number): string;
export declare function scale6to7(amount6: bigint | number | string): bigint;
export declare function scale7to6(amount7: bigint | number | string): bigint;
export declare function cctpHookPayload(args: { receptionist: string; escrow: string }): Buffer;
export declare function cctpHookHex(args: { receptionist: string; escrow: string }): string;
export declare function releaseReason(outcome: unknown): string;
export declare class Mana {
  constructor(options?: ManaOptions);
  factory: string; arbiter: string; receptionist: string; source?: string;
  addSigner(secretOrKeypair: string | unknown, expectedAddress?: string): string;
  createEscrow(args: CreateEscrowArgs): Promise<TxResult<string> & { escrow: string }>;
  accept(escrow: string, recipient: string): Promise<TxResult>;
  deposit(escrow: string, sender: string): Promise<TxResult>;
  cancel(escrow: string, sender: string): Promise<TxResult>;
  reject(escrow: string, recipient: string): Promise<TxResult>;
  waitingFor(address: string, factory?: string): Promise<Array<{ escrow: string; terms: any; state: { code: number; name: string } }>>;
  syncFunding(escrow: string, signer?: string): Promise<TxResult>;
  release(escrow: string, caller: string): Promise<TxResult & { reason: string }>;
  dispute(escrow: string, caller: string): Promise<TxResult<number> & { code: number; reason: string }>;
  vote(args: { arbiter?: string; escrow: string; referee: string; recipientBps: number }): Promise<TxResult<boolean>>;
  expireDispute(escrow: string, signer?: string): Promise<TxResult>;
  expireCure(escrow: string, signer?: string): Promise<TxResult>;
  cure(escrow: string, sender: string, amount: bigint | number | string): Promise<TxResult>;
  topUp(escrow: string, sender: string, amount: bigint | number | string): Promise<TxResult>;
  sweep(escrow: string, signer?: string): Promise<TxResult>;
  sweepOther(escrow: string, asset: string, signer?: string): Promise<TxResult>;
  claimPending(escrow: string, signer?: string): Promise<TxResult>;
  pendingRecipient(escrow: string): Promise<string>;
  pendingSender(escrow: string): Promise<string>;
  state(escrow: string): Promise<{ code: number; name: string }>;
  balance(escrow: string): Promise<string>;
  shortfall(escrow: string): Promise<string>;
  surplus(escrow: string): Promise<string>;
  terms(escrow: string): Promise<any>;
  cureDeadline(escrow: string): Promise<number>;
  disputeDeadline(escrow: string): Promise<number>;
  escrows(factory?: string): Promise<string[]>;
  referees(arbiter?: string): Promise<string[]>;
  cctpHook(args: { escrow: string; receptionist?: string }): Buffer;
  receiveCctp(args: { message: string | Buffer; attestation: string | Buffer; signer?: string; receptionist?: string }): Promise<TxResult>;
}
export default Mana;
