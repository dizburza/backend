import {
  Account,
  Contract,
  Keypair,
  rpc,
  StrKey,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";

export type StellarEvent = {
  contractId: string;
  topics: xdr.ScVal[];
  data: xdr.ScVal;
};

export type StellarTx = {
  successful: boolean;
  ledger: number;
  createdAt: Date;
  /** Contract events in the order the network recorded them. */
  events: StellarEvent[];
};

/**
 * The only part of the Soroban RPC the adapter uses. It is an interface so the
 * adapter can be tested with a fake, because no test may reach a real chain.
 */
export interface SorobanClient {
  /** Simulate a read-only call and return what it would return. Costs nothing. */
  readOnly(contractId: string, method: string, args?: xdr.ScVal[]): Promise<xdr.ScVal>;
  /** Null while the transaction is not in a ledger yet. */
  getTransaction(hash: string): Promise<StellarTx | null>;
  latestLedger(): Promise<number>;
}

export function createSorobanClient(rpcUrl: string, networkPassphrase: string): SorobanClient {
  const server = new rpc.Server(rpcUrl, { allowHttp: rpcUrl.startsWith("http://") });

  return {
    async readOnly(contractId, method, args = []) {
      // A simulation needs a source account in the right shape, but does not
      // need it to exist or to sign, so a throwaway key is enough.
      const source = new Account(Keypair.random().publicKey(), "0");
      const tx = new TransactionBuilder(source, { fee: "100", networkPassphrase })
        .addOperation(new Contract(contractId).call(method, ...args))
        .setTimeout(30)
        .build();

      const sim = await server.simulateTransaction(tx);
      if (rpc.Api.isSimulationError(sim)) {
        throw new Error(`${method} on ${contractId} failed: ${sim.error}`);
      }
      const retval = sim.result?.retval;
      if (!retval) throw new Error(`${method} on ${contractId} returned nothing`);
      return retval;
    },

    async getTransaction(hash) {
      const res = await server.getTransaction(hash);
      if (res.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return null;

      const events: StellarEvent[] = [];
      for (const operation of res.events?.contractEventsXdr ?? []) {
        for (const event of operation) {
          if (!event.contractId) continue;
          // The id stringifies as 64 hex characters. Only JSON shows it as a
          // C address, so it is encoded here rather than relying on that.
          const contractId = StrKey.encodeContract(
            Buffer.from(String(event.contractId), "hex")
          );
          const { topics, data } = event.body.v0;
          events.push({ contractId, topics, data });
        }
      }

      return {
        successful: res.status === rpc.Api.GetTransactionStatus.SUCCESS,
        ledger: res.ledger,
        createdAt: new Date(res.createdAt * 1000),
        events,
      };
    },

    async latestLedger() {
      return (await server.getLatestLedger()).sequence;
    },
  };
}
