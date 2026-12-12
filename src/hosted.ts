// The public site never contacts a signer or a local RPC endpoint.
export const hosted = import.meta.env.MODE === 'demo'
