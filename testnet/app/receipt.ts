import { REALM } from './config.ts'

type Intent = { address: string; op: string; amount: bigint; revision: bigint }
const invalid = 'Could not verify this Onyx receipt. Check wallet activity before retrying.'
const failed = 'Transaction failed on Onyx. Refresh balances before retrying.'
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function check(ok: unknown): asserts ok {
  if (!ok) throw Error(invalid)
}

function record(value: unknown) {
  check(value && typeof value === 'object' && !Array.isArray(value))
  return value as Record<string, unknown>
}

function bytes(value: unknown, limit: number) {
  check(typeof value === 'string' && value.length > 0 && value.length <= 4 * Math.ceil(limit / 3))
  const binary = atob(value)
  check(btoa(binary) === value && binary.length <= limit)
  return Uint8Array.from(binary, (c) => c.charCodeAt(0))
}

function integer(value: unknown, allowZero = false) {
  check(typeof value === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(value))
  const number = BigInt(value)
  check((allowZero || number > 0n) && number < 1n << 63n)
  return number
}

// The fields we inspect in std.Tx, Any, std.Signature and vm.m_call are
// length-delimited, with one-byte tags. Reject duplicates, unknown wire types
// and lengths that could cross a message boundary. Only call.args can repeat.
function fields(raw: Uint8Array, last: number, argsTag = 0) {
  const values = Array.from({ length: last + 1 }, (): Uint8Array[] => [])
  let offset = 0
  while (offset < raw.length) {
    const key = raw[offset++]
    const tag = key >> 3
    check((key & 7) === 2 && tag > 0 && tag <= last)
    check(values[tag].length < (tag === argsTag ? 3 : 1))
    let size = 0
    // A length within the 1 MB transaction limit needs at most three bytes.
    for (let shift = 0; ; shift += 7) {
      check(offset < raw.length && shift <= 14)
      const octet = raw[offset++]
      check(shift === 0 || octet !== 0)
      size += (octet & 127) << shift
      if (octet < 128) break
    }
    check(offset + size <= raw.length)
    values[tag].push(raw.subarray(offset, offset + size))
    offset += size
  }
  return values
}

function one(values: Uint8Array[]) {
  check(values.length === 1 && values[0].length > 0)
  return values[0]
}

function call(raw: Uint8Array): Intent {
  const tx = fields(raw, 4)
  const message = fields(one(tx[1]), 2)
  one(tx[2]) // fee
  const signature = fields(one(tx[3]), 3)
  check(one(signature[2]).length === 64)
  check(decoder.decode(one(message[1])) === '/vm.m_call')
  const args = fields(one(message[2]), 6, 6)
  const address = decoder.decode(one(args[1]))
  check(/^g1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(address))
  check(decoder.decode(one(args[4])) === REALM && decoder.decode(one(args[5])) === 'Execute')
  check(args[6].length === 3)
  const [op, amountText, revisionText] = args[6].map((part) => decoder.decode(part))
  check(['stake', 'lend', 'borrow', 'repay', 'withdraw', 'unstake', 'settle'].includes(op))
  const amount = integer(amountText)
  const revision = integer(revisionText, true)
  const payable = ['stake', 'lend', 'repay'].includes(op)
  const sent = args[2].length ? decoder.decode(args[2][0]) : ''
  check(sent === (payable ? amountText + 'ugnot' : ''))
  return { address, op, amount, revision }
}

// Consume result (not the entire JSON-RPC envelope) from the pinned node.
// The node attests to signature validity and execution. Independently bind
// those claims to the wallet's hash and the exact operation the user reviewed.
export async function verifyReceipt(result: unknown, hash: string, expected?: Intent): Promise<bigint> {
  try {
    const receipt = record(result)
    const height = integer(receipt.height)
    check(/^[0-9A-F]{64}$/.test(hash))
    const tx = bytes(receipt.tx, 1_000_000)
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', tx))
    const hex = Array.from(digest, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
    check(hex === hash && receipt.hash === btoa(String.fromCharCode(...digest)))
    const actual = call(tx)
    if (expected) {
      check(
        actual.address === expected.address &&
          actual.op === expected.op &&
          actual.amount === expected.amount &&
          actual.revision === expected.revision,
      )
    }
    const delivery = record(record(receipt.tx_result).ResponseBase)
    if (delivery.Error !== null) {
      const errorType = record(delivery.Error)['@type']
      check(typeof errorType === 'string' && errorType.startsWith('/'))
      throw Error(failed)
    }
    const message = decoder.decode(bytes(delivery.Data, 128)).trimEnd()
    check(message === '("' + actual.op + ' confirmed at revision ' + (actual.revision + 1n) + '" string)')
    return height
  } catch (error) {
    if (error instanceof Error && error.message === failed) throw error
    throw Error(invalid)
  }
}
