import { CHAIN, REALM, RPC } from './config.ts'

// Adena's injected API signs and broadcasts inside the extension.
// https://docs.adena.app/integrations/transactions/sign-and-send-a-transaction
type Reply = {
  status: string
  code: number
  type?: string
  data?: { chainId?: string; address?: string; hash?: string }
}
type EventName = 'changedAccount' | 'changedNetwork'
type Adena = {
  AddEstablish(name: string, chainId: string): Promise<Reply>
  GetAccount(): Promise<Reply>
  GetNetwork(): Promise<Reply>
  SwitchNetwork?(chainId: string): Promise<Reply>
  DoContract(request: {
    networkInfo: { chainId: string; rpcUrl: string }
    messages: Array<{
      type: '/vm.m_call'
      value: { caller: string; send: string; pkg_path: string; func: 'Execute'; args: string[] }
    }>
  }): Promise<Reply>
  On?(event: EventName, callback: () => void): boolean
}

const payable = new Set(['stake', 'lend', 'repay'])
const actions = new Set([...payable, 'borrow', 'unstake', 'withdraw', 'settle'])
const maxInt64 = (1n << 63n) - 1n
let signing = false

function extension() {
  const wallet = typeof window !== 'undefined' && (window as Window & { adena?: Adena }).adena
  if (
    wallet &&
    typeof wallet.AddEstablish === 'function' &&
    typeof wallet.GetNetwork === 'function' &&
    typeof wallet.GetAccount === 'function' &&
    typeof wallet.DoContract === 'function'
  )
    return wallet
}

export function hasWallet(): boolean {
  return Boolean(extension())
}

function requireWallet() {
  if (CHAIN !== 'onyx-1') throw Error('This wallet connection only supports Onyx testnet.')
  const wallet = extension()
  if (!wallet) throw Error('Install or update the Adena browser extension and reload this page.')
  return wallet
}

function check(reply: Reply) {
  if (reply?.status === 'success' && reply.code === 0) return reply.data
  switch (reply?.type) {
    case 'WALLET_LOCKED':
      throw Error('Unlock Adena and connect again.')
    case 'UNADDED_NETWORK':
      throw Error('Enable Onyx (onyx-1) in Adena and reconnect.')
    case 'NOT_CONNECTED':
      throw Error('Connect Adena to Onyx (onyx-1) first.')
    case 'CONNECTION_REJECTED':
    case 'SWITCH_NETWORK_REJECTED':
    case 'TRANSACTION_REJECTED':
    case 'SIGN_REJECTED':
      throw Error('Request declined in Adena.')
    default:
      throw Error('Adena could not complete the request. Check the wallet before retrying.')
  }
}

async function activeAddress(wallet: Adena, allowSwitch: boolean) {
  const current = await wallet.GetNetwork()
  let network = current
  if (
    allowSwitch &&
    wallet.SwitchNetwork &&
    (current.type === 'NOT_CONNECTED' || (current.status === 'success' && current.data?.chainId !== CHAIN))
  ) {
    check(await wallet.SwitchNetwork(CHAIN))
    network = await wallet.GetNetwork()
  }
  if (check(network)?.chainId !== CHAIN) throw Error('Select Onyx (onyx-1) in Adena and reconnect.')
  const account = check(await wallet.GetAccount())
  if (account?.chainId !== CHAIN) throw Error('Adena changed networks. Reconnect on Onyx (onyx-1).')
  if (
    typeof account.address !== 'string' ||
    !/^g1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(account.address)
  )
    throw Error('Adena did not return a valid account address.')
  return account.address
}

export async function connect(): Promise<string> {
  const wallet = requireWallet()
  const reply = await wallet.AddEstablish('Atlas', CHAIN)
  // Other failures share code 4001. Only this named case means access was granted earlier.
  if (reply?.type !== 'ALREADY_CONNECTED') check(reply)
  return activeAddress(wallet, true)
}

function normalizeHash(hash: unknown) {
  if (typeof hash === 'string') {
    if (/^(?:0x)?[a-f0-9]{64}$/i.test(hash)) return hash.slice(-64).toUpperCase()
    if (/^[A-Za-z0-9+/]{43}=$/.test(hash)) {
      const bytes = atob(hash)
      if (btoa(bytes) === hash)
        return Array.from(bytes, (c) => c.charCodeAt(0).toString(16).padStart(2, '0'))
          .join('')
          .toUpperCase()
    }
  }
  throw Error('Adena returned no usable transaction hash. Check wallet activity before retrying.')
}

export async function submit(address: string, op: string, amount: bigint, revision: bigint): Promise<string> {
  if (!actions.has(op)) throw Error('Unknown Atlas action.')
  if (typeof amount !== 'bigint' || amount <= 0n || amount > maxInt64) throw Error('Invalid amount.')
  if (typeof revision !== 'bigint' || revision < 0n || revision > maxInt64) throw Error('Invalid revision.')
  if (!REALM || !REALM.includes('/r/')) throw Error('No Atlas testnet realm is configured.')
  if (signing) throw Error('Complete the existing Adena request first.')
  const wallet = requireWallet()
  signing = true
  try {
    if ((await activeAddress(wallet, false)) !== address || extension() !== wallet)
      throw Error('Adena changed accounts. Reconnect and review the transaction again.')
    const reply = await wallet.DoContract({
      networkInfo: { chainId: CHAIN, rpcUrl: RPC },
      messages: [
        {
          type: '/vm.m_call',
          value: {
            caller: address,
            send: payable.has(op) ? amount.toString() + 'ugnot' : '',
            pkg_path: REALM,
            func: 'Execute',
            args: [op, amount.toString(), revision.toString()],
          },
        },
      ],
    })
    // The caller verifies execution on the pinned RPC before displaying a receipt.
    return normalizeHash(check(reply)?.hash)
  } finally {
    signing = false
  }
}

// Adena exposes On without a corresponding Off. Register once per injected
// provider so React remounts do not accumulate wallet event handlers.
const subscriptions = new WeakMap<Adena, Set<() => void>>()
export function watch(onChange: () => void): () => void {
  const wallet = extension()
  if (!wallet?.On) return () => {}
  const listeners = subscriptions.get(wallet) ?? new Set<() => void>()
  if (!subscriptions.has(wallet)) {
    subscriptions.set(wallet, listeners)
    const notify = () => listeners.forEach((listener) => listener())
    wallet.On('changedAccount', notify)
    wallet.On('changedNetwork', notify)
  }
  const callback = () => onChange()
  listeners.add(callback)
  return () => listeners.delete(callback)
}
