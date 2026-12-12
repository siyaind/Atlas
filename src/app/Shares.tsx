import { useState } from 'react'
import { hosted } from '../hosted'
import { type Offer } from '../api'
import { Counterparty, Field, Fields, MarketTabs, Review, useAmount, useDesk, useMinimum } from './forms'
import {
  Badge,
  Callout,
  Facts,
  Help,
  LinkButton,
  Panel,
  Segments,
  Stat,
  Table,
  Title,
  names,
  pathFor,
  type Row,
} from './primitives'
import { actorName, day, fmt, gnot, mul, pct, shares, stamp, unit, value } from './units'

function premium(price: number, nav: number) {
  if (nav === 0 || !Number.isSafeInteger(price)) return 'No mark'
  return price === nav ? 'At NAV' : pct(Math.abs(price - nav), nav) + (price < nav ? ' discount' : ' premium')
}
function OfferForm({ id }: { id: number }) {
  const { s, me } = useDesk()
  const position = me.positions[id]
  const v = s.vaults[id]
  const qty = useAmount(Math.min(position.free, 40 * unit))
  const price = useAmount(v.nav || unit)
  const days = useAmount(7, 'integer')
  const end = s.now + days.n * day
  const rows: Row[] = [
    ['Escrow', shares(qty.n)],
    ['Vault NAV / share', gnot(v.nav)],
    ['Ask / share', gnot(price.n)],
    ['Buyer entry', premium(price.n, v.nav)],
    ['Proceeds if filled', gnot(mul(qty.n, price.n, unit, true))],
    ['Expires', stamp(end)],
    ['After · available', qty.n <= position.free ? shares(position.free - qty.n) : 'Insufficient shares'],
  ]
  return (
    <Fields>
      <Field id="offer-shares" field={qty} label="Shares for sale" max={position.free} unit="sh" />
      <Field id="offer-price" field={price} label="Minimum price per share" unit="GNOT" />
      <Field id="offer-expiry" field={days} label="Offer life" unit="days" />
      <Facts rows={rows} />
      <Review
        title="Offer"
        op="offer"
        args={[id, qty.n, price.n, end]}
        rows={rows}
        invalid={
          !position.free
            ? 'Deposit or buy shares before listing.'
            : qty.n <= 0 || price.n <= 0 || days.n <= 0
              ? 'Enter positive amounts and duration.'
              : days.n > 365
                ? 'Offers can last up to 365 days.'
                : qty.n > position.free && 'Not enough available shares.'
        }
        risk="The price is fixed while NAV can move. A buyer can take part or all. Unsold shares stay unavailable until cancellation. A fill transfers the entire economic claim."
      />
    </Fields>
  )
}
function TransferForm({ id, tab }: { id: number; tab: number }) {
  const { s, actor } = useDesk()
  const [from, setFrom] = useState(actor === 0 ? 2 : 0)
  const [to, setTo] = useState(tab === 3 ? actor : actor === 2 ? 0 : 2)
  const qty = useAmount(10 * unit)
  const owner = tab === 3 ? from : actor
  const position = s.accounts[owner].positions[id]
  const allowance = position.allowances[tab === 3 ? actor : to]
  const op = ['', 'transfer', 'approve', 'transferFrom'][tab]
  const rows: Row[] = [
    ['Owner', actorName(owner)],
    [tab === 2 ? 'Spender' : 'Recipient', actorName(to)],
    ['Owner available', shares(position.free)],
    ['Claim at NAV', gnot(value(s.vaults[id], qty.n, s.price))],
    [tab === 2 ? 'New allowance' : 'Transfer', shares(qty.n)],
  ]
  if (tab !== 1) rows.push(['Existing allowance', shares(allowance)])
  return (
    <Fields>
      {tab === 3 && <Counterparty label="Share owner" id="transferFrom-from" value={from} change={setFrom} />}
      <Counterparty
        id={op + (tab === 2 ? '-spender' : '-to')}
        label={tab === 2 ? 'Approved spender' : 'Transfer to'}
        value={to}
        change={setTo}
      />
      <Field
        id={op + '-shares'}
        label={tab === 2 ? 'Allowance' : 'Quantity'}
        unit="sh"
        field={qty}
        max={tab === 3 ? Math.min(allowance, position.free) : position.free}
        hint={tab === 2 ? 'Set zero to revoke spending rights.' : undefined}
      />
      <Facts rows={rows} />
      <Review
        op={op}
        args={tab === 3 ? [id, from, to, qty.n] : [id, to, qty.n]}
        rows={rows}
        title={tab === 3 ? 'Delegated transfer' : tab === 2 ? 'Share approval' : 'Transfer'}
        invalid={
          owner === to
            ? 'Choose two distinct accounts.'
            : tab !== 2 && qty.n <= 0
              ? 'Enter a positive quantity.'
              : qty.n > position.free
                ? 'Only available shares can be authorized or transferred.'
                : tab === 3 && qty.n > allowance && 'Insufficient delegated allowance.'
        }
        risk={
          tab === 2
            ? hosted
              ? 'The selected account may move available shares up to this allowance without further approval.'
              : 'The spender can move available shares up to this new allowance without another signature from the owner.'
            : 'The recipient takes ownership of principal and embedded earnings. No payment is collected. This transfer cannot be recalled.'
        }
      />
    </Fields>
  )
}
function Fill({ order }: { order: Offer }) {
  const { s, me } = useDesk()
  const v = s.vaults[order.vault]
  const qty = useAmount(Math.min(order.remaining, 15 * unit))
  const payment = mul(qty.n, order.price, unit, true)
  const max = useMinimum(payment)
  const rows: Row[] = [
    ['Offer', '#' + order.id + ' · ' + names[order.vault]],
    ['Seller', actorName(order.seller)],
    ['Debit', gnot(payment)],
    ['Maximum debit', gnot(max.n)],
    ['Delivered', shares(qty.n)],
    ['Entry / share', gnot(order.price)],
    ['At current NAV', premium(order.price, v.nav)],
    ['Cash remaining', gnot(me.cash - payment)],
    ['Expiry', stamp(order.expiry)],
  ]
  return (
    <Panel title={'Take offer #' + order.id}>
      <div className="a-grid">
        <Fields>
          <Field id="fill-shares" label="Buy quantity" unit="sh" field={qty} max={order.remaining} />
          <Field id="fill-maxPayment" label="Maximum payment" unit="GNOT" field={max} />
        </Fields>
        <Facts rows={rows} />
      </div>
      <Review
        title="Fill"
        op="fill"
        args={[order.id, qty.n, max.n]}
        rows={rows}
        invalid={
          qty.n <= 0 || qty.n > order.remaining
            ? 'Enter an available quantity.'
            : me.cash < payment
              ? 'Fund the account before buying.'
              : max.n < payment && 'Maximum below the ask.'
        }
        risk="Payment and ownership transfer together. The share value is exposed to the underlying vault. A later sale or immediate redemption is not guaranteed."
      />
    </Panel>
  )
}
function OrderBook({ id }: { id: number }) {
  const { s, actor } = useDesk()
  const [orderId, setOrder] = useState(-1)
  const orders = [...s.offers].filter((o) => o.vault === id).reverse()
  const active = orders.filter((o) => o.stage === 'open' && o.expiry > s.now && o.seller !== actor)
  const chosen = active.find((o) => o.id === orderId) ?? active[0]
  return (
    <>
      <Panel
        title="Funded offers"
        detail={
          hosted
            ? 'Only escrowed shares are listed. Buyers pay the seller in simulated GNOT.'
            : 'Only escrowed shares are listed. Buyers pay the seller in local GNOT.'
        }
      >
        <Table
          name="Offer book"
          columns={['Offer', 'Seller', 'Available', 'GNOT / sh', 'vs NAV', 'Expiry', 'Status', 'Action']}
          empty="No offers for this vault. A sale still requires a willing buyer."
          rows={orders.map((o) => {
            const expired = o.expiry <= s.now
            const open = o.stage === 'open' && !expired
            return [
              '#' + o.id,
              actorName(o.seller),
              shares(o.remaining),
              fmt(o.price),
              premium(o.price, s.vaults[id].nav),
              stamp(o.expiry),
              <Badge tone={open ? 'positive' : 'subtle'}>
                {expired && o.stage === 'open' ? 'expired' : o.stage}
              </Badge>,
              o.seller === actor && o.remaining && (o.stage === 'open' || o.stage === 'expired') ? (
                <Review
                  title="Cancel"
                  op="cancel"
                  condensed
                  primary={false}
                  args={[o.id]}
                  rows={[
                    [names[id] + ' offer', '#' + o.id],
                    ['Return to available', shares(o.remaining)],
                  ]}
                  risk="Only the unsold balance returns. Completed fills cannot be reversed."
                />
              ) : open && o.seller !== actor ? (
                <button
                  type="button"
                  className="a-btn a-small"
                  onClick={() => setOrder(o.id)}
                  aria-pressed={chosen?.id === o.id}
                >
                  {chosen?.id === o.id ? 'Selected' : 'Buy'}
                </button>
              ) : (
                '—'
              ),
            ]
          })}
        />
      </Panel>
      {chosen && <Fill key={chosen.id} order={chosen} />}
    </>
  )
}
function ShareMarket({ id }: { id: number }) {
  const [tab, setTab] = useState(0)
  const { s, me } = useDesk()
  const v = s.vaults[id]
  const p = me.positions[id]
  return (
    <>
      <div className="a-split a-form-first">
        <Panel title={names[id] + ' receipt'} tools={<LinkButton href={pathFor(id)}>Vault</LinkButton>}>
          <div className="a-stats">
            <Stat name="NAV / share" hint="GNOT equivalent">
              {fmt(v.nav)}
            </Stat>
            <Stat name="Available" hint="Receipt shares" test={'free-' + id}>
              {fmt(p.free)}
            </Stat>
          </div>
          <Facts
            rows={[
              ['Total supply', shares(v.shares)],
              ['Listed', shares(p.posted)],
              ['Credit lock', shares(p.locked)],
              ['Queued burn', shares(p.queued)],
              ['Feed timestamp', stamp(s.observed)],
            ]}
          />
          <Help title="Who owns past earnings?">
            Collected and accrued assets are included in NAV. On a fill, the seller gets cash and the buyer
            takes the claim on those earnings with the shares. No LP is unstaked.
          </Help>
          <Table
            name="Outstanding allowances"
            columns={['Spender', 'Allowance']}
            empty="No spending approvals."
            rows={p.allowances.flatMap((n, i) => (n ? [[actorName(i), shares(n)]] : []))}
          />
          <Callout>Approvals cannot release escrowed shares or bypass a credit lock.</Callout>
        </Panel>
        <Panel title="Share actions">
          <Segments
            label="Share action"
            values={['List', 'Send', 'Approve', 'Spend']}
            value={tab}
            onChange={setTab}
          />
          {tab === 0 ? <OfferForm id={id} /> : <TransferForm key={tab} id={id} tab={tab} />}
        </Panel>
      </div>
      <OrderBook id={id} />
    </>
  )
}
export function Shares() {
  const [id, set] = useState(location.search.includes('v=1') ? 1 : 0)
  return (
    <>
      <Title label="Secondary liquidity" tools={<MarketTabs id={id} change={set} />}>
        Share market
      </Title>
      <ShareMarket id={id} key={id} />
    </>
  )
}
