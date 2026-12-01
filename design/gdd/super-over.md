# Super Over (3D) and Turf Points

> **Status**: Approved for build
> **Last Updated**: 2026-12-01
> **Process**: Sections follow the `design-system` skill from Claude-Code-Game-Studios. The owner made the decisions marked **Decision**; the rest are design defaults.

## Summary

A short 3D cricket game on nigamsturf.com that people play while they wait for their slot. Signed-in players earn Turf Points for finishing matches and spend them as a discount on a booking.

> **Quick reference** — Layer: `Feature` · Priority: `MVP` · Key deps: Supabase auth, `reserve_booking`, `checkout` function

## Overview

One match takes about three minutes. The player bowls two overs at the rivals, then chases their score with three wickets in hand. Bowling is aim, pick a delivery, release on a meter. Batting is pick the shot that matches the ball's line and swing when the timing meter is in the green. Each win makes the next rivals a little better.

Without the game the site has nothing to do between booking and playing. Without points the game gives no reason to sign in or to book again.

## Player Fantasy

"I am the one who wins the last over." Quick, readable, and winnable on a phone with one thumb, with a real reward at the counter.

## Detailed Design

### Core Rules

- A match is two innings of 12 balls and 3 wickets. The player always bowls first.
- **Bowling**: tap the pitch to aim (yorker, full, good length, short), choose Pace, Swing or Spin, then tap Release while the meter needle is in the green. Accuracy, length, line, the batter's stance and repetition decide the outcome.
- **Batting**: Leg, Straight or Off. The shot must match the ball's line and the swing must land in the green part of the timing meter.
- **Graphics** — **Decision: rebuild in real 3D** (Three.js): 3D ground, stands, floodlights and jointed players. Loaded only when the game is opened.
- **Friendly by default**: a how-to-play card before the first match, a timing meter for both batting and bowling, and a highlighted suggested shot during a player's first two matches.

### States and Transitions

`menu → (how to play) → bowl: aim → run-up → flight → hit → result → … → innings break → bat: run-up → flight → hit → result → … → over → menu`

### Interactions with Other Systems

- **Sign-in**: the game is playable signed out. Points need a signed-in customer.
- **Booking checkout**: the checkout form offers the points the booking can take. The server, not the browser, decides the final discount.

## Formulas

| Rule | Value | Source |
|---|---|---|
| Points for a win | 10 | **Decision** |
| Points for a completed loss or tie | 2 | **Decision** |
| Value of a point | ₹1 off a booking | **Decision** |
| Most discount on one booking | 10% of the booking price, rounded down to whole rupees | **Decision** |
| Scoring matches per day | 5 per player, day counted in India time | **Decision** |
| Shortest gap between two scoring matches | 60 seconds | Default, anti-abuse |

`balance = points earned − points used on bookings that are confirmed or currently held`

`discount = min(points the player asks to use, balance, floor(price after coupon × 10%))`

Examples: a ₹1,200 slot takes at most 120 points, a ₹1,900 slot 190, a ₹2,400 slot 240.

## Edge Cases

- **Faked results**: the match is scored in the browser, so a technical user can claim wins they did not play. The daily limit (50 points a day at most), the 60-second gap and the 10% cap bound the loss. This risk is accepted.
- **Abandoned checkout**: points on a held booking come back when the hold is released or expires.
- **Cancelled booking**: its points come back to the balance.
- **Coupon and points together**: the coupon applies first; points apply to the reduced price.
- **Quitting a match**: no points. Only a finished match scores.
- **Sixth match of the day**: playable, shown as "daily points limit reached".
- **Signed out at the end of a match**: the result screen invites sign-in; that match does not score.

## Dependencies

Supabase tables `bookings` (new column `points_redeemed`) and `game_point_awards` (new); functions `award_game_points`, `my_game_points`, `reserve_booking` (new `p_points` argument); Edge Function `checkout`.

## Tuning Knobs

All values in the Formulas table live in one place in the database migration. Game difficulty per win streak lives in `src/CricketGame.jsx`.

## UI Requirements

- Game header shows the player's points; the result screen shows what the match earned.
- Checkout shows the balance, a "Use N points (−₹N)" switch and the new total.
- "My bookings" shows the balance.

## Acceptance Criteria

1. A signed-in player who wins gets 10 points; a completed loss gets 2; the sixth scoring match in a day gets 0.
2. A ₹1,200 booking with 500 points available is charged ₹1,080 and the balance drops by 120.
3. Releasing or cancelling that booking restores the 120 points.
4. A signed-out player can play a full match and sees a sign-in invitation.
5. The game runs on a mid-range phone and does not load until opened.

## Open Questions

- Should points expire? Not in this version.
- Should the owner dashboard show points given and redeemed? Not in this version.
