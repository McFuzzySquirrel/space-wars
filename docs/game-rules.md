# Space Wars Rules

These are the current rules for two to four players. For browser controls and a complete worked battle, read the [player guide](user-guide.md#play-by-play-a-three-player-battle). For independent offline play, use the [print-and-play rules and assembly guide](../tabletop/README.md).

## Goal and setup

The last living Planet wins. If no Planet remains after all strikes at the current timing point resolve, the Match is a draw.

Randomize the original player order. In that order, choose distinct Planets. Each player starts with **3 life, 5 credits and 3 Resource/Power cards**. The first player receives normal first-Turn draws and income too. Hands and credit balances are private; Planets, life, Structures, statuses and pending missiles are public.

The Resource/Power deck contains 20 each of Metal, Energy and Crystal and four each of Supply Cache, Overcharge, Breach and Shield. The credit deck contains twelve each of 1, 5 and 10. The Structure supply contains four of every design below.

When a deck is empty, shuffle its discard to refill it. If both are empty, skip the draw. A credit card adds its value to your balance and is immediately discarded; it is not money held in your hand. Installed Structures retain their paid Resource cards until removed.

## Complete a Turn

1. **Due missiles:** Resolve the current seat's launched missiles, oldest first, before any ordinary Turn activity. An eliminated seat still has its strike-only slot; it receives no normal Turn. Resolve required Defense choices before continuing.
2. **Start:** If alive and the Match continues, remove your old Shield, take your normal Resource/Power draw and gain 2 credits (Gem: 1). Survey Arrays set aside candidates for that normal draw. Take Hermes' even-Turn extra draw before selecting a Survey candidate, return unchosen candidates in their original order, then take Mine and Credit Foundry draws in site order.
3. **Optional Power:** Play at most one Power from your hand, before your Main action. Skip this step if you wish.
4. **One Main action:** Draw an extra Resource/Power card, exchange one Resource for a credit draw, build, salvage, attack, use a Greenhouse, or complete an eligible Structure trade.
5. **End:** Finish required choices and end the Turn. Clear unused Overcharge and Breach; retain Shield until your next living Turn starts. Pass to the next original seat.

You cannot build and attack on the same Turn. Drawing an extra card is a valid Main action when you cannot or do not want to do anything else. Regular trades are not Main actions. In the browser, use **End Turn** after the Main action; the host handles draws, payments, timing and passing play.

## Planets

| Planet | Ability |
|---|---|
| Hermes | Extra Resource/Power draw on every even-numbered own Turn, including Turn 2. |
| Endor | Five sites instead of four. All Structure credit prices are 130% of printed price, rounded up. |
| Arak | At each strike, a 40% chance to choose one active Defense to ignore. Check at impact, after any redirection; an eliminated Arak cannot choose. Defensive Structure credit prices are 160%, rounded up. |
| Gem | All Structure credit prices are 65%, rounded up. Normal Turn income is 1 rather than 2; credit draws are unchanged. |

Credit modifiers do not change Resource recipes. For example, a 3-credit Structure costs Endor 4 and Gem 2; Arak pays 5 if it is a Defense. A 10-credit Structure costs Endor 13 and Gem 7; Arak pays 16 if it is a Defense.

## Cards and building

| Structure | Resource recipe | Printed credits | Effect |
|---|---|---|---|
| Pulse Cannon | Metal 1 | 3 | 2 immediate damage. |
| Attack Missile | Energy 2, Crystal 1 | 10 | 3 damage at the start of the launcher's next seat slot. |
| Ablative Plating | Energy 1 | 3 | Continuous +1 Defense while installed. |
| Deflector Array | Metal 1, Crystal 2 | 10 | Destroy itself to redirect an incoming Planet strike. |
| Credit Foundry | Crystal 1, Energy 1 | 15 | Extra credit-card draw at Turn start. |
| Mine | Metal 1, Energy 1 | 15 | Extra Resource/Power draw at Turn start. |
| Recycling Centre | Metal 2, Crystal 1 | 10 | One extra original Resource recovered on salvage, capped at original payment. |
| Survey Array | Crystal 1 | 3 | Choose the normal draw from two candidates, plus one per additional installed Array. |
| Greenhouse | Metal 2 | 5 | Main action: discard one Crystal to gain 1 life, up to 4. |

Build from available supply at an empty site, paying the exact Resource recipe and at least the adjusted credit cost. Overpayment is spent. Each site holds one Structure; one Defense may cover one non-Defense Structure there. A covered Structure remains installed and its effects continue. A site cannot have multiple overlays. Keep each Structure's original Resource payment with it.

Using a Greenhouse is a Main action, not a free extra action after building or attacking.

### Powers

- **Supply Cache:** Draw an extra Resource/Power card; this is separate from your Main action.
- **Overcharge:** Your next attack this Turn gains 1 damage.
- **Breach:** Your next attack this Turn ignores one Defense.
- **Shield:** +1 Defense until your next living Turn starts.

Discard a played Power. Overcharge/Breach are captured when a missile launches, so they still apply at its later impact. You cannot play both Overcharge and Breach on one Turn.

## Salvage and trade

Salvage removes the top Structure at one of your sites as your Main action. Recover half its original Resource payment, rounded down, choosing which paid cards to keep. Each installed Recycling Centre adds one Resource to that refund, up to the original payment; count the Centre being salvaged too. Recover half the **printed** credit price, rounded down, regardless of discounts or overpayment. Discard unrecovered Resources and return the Structure to supply. Removing an overlay leaves the covered Structure and its own payment installed.

Living players may agree to exchange Resource/Power cards and credits at any time, without using a Main action. Both must have what they offer. In the browser, transfers occur only on acceptance.

A trade involving an installed Structure requires the proposer's own Turn and unused Main action. Each incoming Structure needs an already-empty destination site; a site freed by the same trade is not eligible. The original payment follows the Structure. Either player may refuse. An accepted Structure trade uses the proposer's Main action.

## Launch an attack

Use one installed weapon and target a different living adjacent player, either their Planet or one numbered site (even an empty site). Adjacency follows original player order, skipping eliminated players, **not map distance**. With two or three living players every opponent is adjacent.

Every launch discards **one Energy from hand**. Each player's first Attack Missile launch in a Match has no extra missile-resource cost. Later missile launches require **2 Energy and 1 Crystal total**, including the weapon-use Energy. The installed weapon remains available on future Turns.

A Pulse Cannon strikes immediately for 2 damage. A missile strikes for 3 at the start of its launcher's **next seat slot**, not the target's next Turn or the end of the round. Target, site, damage and Breach are fixed at launch; removing the weapon or eliminating the attacker does not cancel it.

## Resolve a strike

1. If its target was eliminated, cancel the strike.
2. For a Planet-targeting strike, an installed Deflector Array is destroyed first, returning to supply and discarding its payment. Randomly redirect to an adjacent living player of the original target, possibly the attacker. Do not trigger a second Deflector on that redirected target. Site strikes do not trigger Deflectors.
3. Check Arak's ability at impact. On success, a living Arak may choose one active Defense to ignore. Breach can independently ignore one Defense.
4. Each installed Ablative Plating and active Shield gives one Defense. Subtract effective Defense from damage, minimum zero. Defense is not spent by taking a hit.
5. A Planet loses the remaining damage in life, minimum zero. A site with positive damage loses its top Structure, even if it has a covered Structure; the covered Structure remains. An empty site or zero-damage strike destroys nothing. There is no overflow damage from a site to its Planet.

At zero life, immediately eliminate the player: return their Structures to supply, discard their hand and installed payments, clear credits/statuses and cancel missiles aimed at them. Their previously launched missiles against other living targets remain due. Decide victory/draw after all strikes at the current timing point resolve; do not continue to later slots once the Match has ended.

## Worked examples and physical tracking

The [player walkthrough](user-guide.md#play-by-play-a-three-player-battle) follows building, Power timing, overlays and a delayed strike with exact balances. The [tabletop kit](../tabletop/README.md) teaches the same battle with physical payments and directional missile markers instead of a written flight log.
