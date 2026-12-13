export const CHAIN = 'onyx-1'
export const RPC = 'https://onyx.rpc.onbloc.xyz'
export const REALM = 'gno.land/r/g1zz7h0v5netp3w48aaylkvmqzpk88hhmwys80kp/atlas'
export const EXPLORER = 'https://onyx.testnets.gno.land/' + REALM.split('/').slice(1).join('/')
export const UPLOAD_HASH = '4b340204b58308360e87af1beaecc15a99825358f196fad05fba4db145cba4bf'
export const UPLOAD_URL = RPC + '/tx?hash=0x' + UPLOAD_HASH
export const PENDING =
  'Atlas was uploaded at block 1,826,250. Onyx approval is pending. Transactions are paused.'
