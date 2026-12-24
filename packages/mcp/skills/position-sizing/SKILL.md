---
name: position-sizing
description: Position sizing for one stock trade from an entry, a stop and a risk budget, checked against buying power and existing exposure. Use when the user asks how many shares to buy or short, how much to risk, or what Kelly suggests.
---

# Position sizing

Work out the share count the risk budget allows, then check that the account can carry it.

## 1. Collect the inputs

From the user: symbol, direction, entry, stop, and risk per trade as a percentage of equity. Ask for whichever is missing. For a long the stop is below the entry; for a short it is above.

From the tools:

- `get_account`: equity, buying power and `accountMode`. An amount of `"0"` can mean the broker sent nothing, so ask the user for the real figure before sizing on it.
- `get_positions`: what is already held in this symbol and in ones that move with it.
- `get_quote`: a daily-bar reference price, to catch an entry that is far from the market. State its timestamp; it is not a live quote.

Done when every input has a value and a source.

## 2. Size from the stop

```text
risk budget    = equity × risk %
risk per share = |entry − stop| + expected slippage and fees per share
shares         = risk budget ÷ risk per share, rounded down
```

Example: $50,000 equity, 1% risk, entry $40, stop $38, $0.05 costs. $500 ÷ $2.05 = 243 shares, a $9,720 position.

State the slippage and fee figure you used, even when it is zero.

## 3. Apply Kelly as a ceiling

Only when the user gives a win rate `p` and a payoff ratio `b` (average win ÷ average loss):

```text
f* = p − (1 − p) ÷ b
```

- `f*` at or below zero: these numbers show no edge. Report that and recommend no trade.
- `f*` above zero: take a quarter of it, or the fraction the user chose, as a share of equity to risk. Use the **smaller** of that and the step 2 risk %.

Say how many trades `p` and `b` come from. A small sample makes `f*` unreliable, which is why it only ever lowers the size.

## 4. Check the account

- **Buying power**: position value fits within it. If not, reduce the shares.
- **Total risk**: add this trade's risk to the risk of open positions, using each one's stop. Correlated positions can all stop out together, so the worst case is the plain sum. Where an open position's stop is unknown, say so.
- **Order caps**: this server refuses an order above its configured caps, by default 100 shares or $1,000. No tool reports the current values. When the size is above the defaults, tell the user it may be refused and that the cap is theirs to change. Treat a cap as a limit on the whole trade, not something to split orders around.

## 5. Report

Give the shares, position value, dollars and percentage at risk, the rule that set the size (risk budget, Kelly or buying power), and every assumption. Note that a stop can fill beyond its price in a gap, so the loss can exceed the budget.

Sizing ends here. Call `place_order` only after the user confirms the symbol, side, quantity, order type, prices and `accountMode`.
