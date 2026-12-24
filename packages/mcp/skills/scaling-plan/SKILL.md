---
name: scaling-plan
description: Scaling plan for entering a stock position in tranches, taking profit in parts and trailing the stop, within one fixed risk budget. Use when the user wants to scale in or out, average into a position, or set a trailing or Chandelier stop.
---

# Scaling plan

One risk budget covers the whole position. Tranches divide it; they never add to it.

## 1. Collect the inputs

From the user: symbol, direction, the entry price of each tranche, one stop for the whole position, the dollar risk budget, and profit targets. Ask for whichever is missing. If the budget is a percentage, take equity from `get_account`; an amount of `"0"` can mean the broker sent nothing, so ask for the real figure.

For a trailing stop, use the user's ATR. If they have none, get at least 23 daily bars from `get_bars`. When `get_market_status` shows the market open, leave out today's unfinished bar.

```text
true range = max(high − low, |high − previous close|, |low − previous close|)
ATR        = average of the last 14 true ranges
```

Call this a simple 14-day ATR: charting tools that use Wilder smoothing show a slightly different number.

## 2. Size the tranches

Give each tranche a share weight (equal unless the user chose otherwise).

```text
unit     = risk budget ÷ sum of (weight × (|entry − stop| + costs per share))
shares   = unit × weight, rounded down
```

Example: $500 budget, stop $38, equal tranches at $42, $41 and $40, no costs. 500 ÷ (4 + 3 + 2) = 55 shares each, $495 at risk when all three fill.

Then give one row per fill state (first tranche only, first two, and so on): total shares, average entry, position value, and loss at the stop. Done when the last row's loss is within the budget and its value is within buying power.

## 3. Plan the exits

- Define **R as the full risk budget**, and keep it fixed however many tranches fill.
- Give each target a share count. Round down and put the remainder in the last exit, so the counts add up to the shares held.
- For each fill state, report the result in dollars and R if every target is reached, and if the stop is hit after the first target.

Trailing (Chandelier) stop, using 3 × ATR and 22 bars unless the user chose otherwise:

```text
long:  highest high − 3 × ATR, and only ever raised
short: lowest low + 3 × ATR, and only ever lowered
```

Keep the original stop until the trailing one is tighter.

## 4. Turn it into orders

`place_order` sends single market, limit, stop or stop-limit orders. It has no bracket, one-cancels-other or trailing order, so tell the user what they must manage by hand:

- **Protective stop**: covers only the shares already filled. Replace it with a larger one after each new fill.
- **Targets**: a target and a stop for the same shares are not linked. The broker can refuse the second one, or both can fill and reverse the position. Keep the stop resting and act on a target when the price gets there.
- **Replacing a stop**: `cancel_order` only requests cancellation. Check `get_order` until it reports canceled, then place the new one. The position has no stop in between.
- **Order caps**: this server refuses an order above its configured caps, by default 100 shares or $1,000, and no tool reports the current values. Tell the user when a tranche is above the defaults. Tranches come from the plan; do not add more to get under a cap.

Present the plan as a table of orders with its trigger for each. Place one only after the user confirms its symbol, side, quantity, type, prices and `accountMode`.
