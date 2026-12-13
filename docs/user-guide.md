# User Guide

## Who This Is For

This guide is for players and the Host of a two-to-four-player Space Wars Match. Everyone plays in a browser. The server can run on a separate computer/container; it must remain reachable on a trusted LAN, a connected tailnet, or through the administrator's HTTPS reverse proxy.

## Before You Begin

Players need a browser and a reachable game URL; they install nothing. The person operating the server needs Node.js 20+ and npm, plus Podman for container hosting. See the [administrator guide](admin-guide.md) for installation, addressing and firewall guidance.

## Sign In and First Use

There are no persistent accounts. With direct `npm start` hosting, the Host opens the private host-only URL printed in the terminal and shares the separate player URL or QR code. Do not share the host-only URL.

For a password-enabled Podman server, open the same ordinary game URL as everyone else and enter the host password under **Host controls**. You can regain controls from another device or days later without restarting the server. Keep the password private. Browser refreshes remember host access in that tab; after a server restart, enter the password again.

Use **Copy invite link** under **Invite your crew** and paste it into your own messaging app. It copies a player URL without host credentials. If automatic copying is unavailable, select and copy the displayed URL manually.

To play and manage the game on another device, enter the host password there or use **Move host controls to another device** and its private QR code/link. Use an address reachable from that device. If a Host Seat is reserved, the new device reclaims it and replaces the original player connection; other authenticated Host controls remain usable. A control connection automatically reconnects while its session token remains valid; restarting the server invalidates it. The server must stay running.

Open a shared player URL, enter a display name, and select **Request a Seat**. The Host approves or rejects the request. Names must be nonempty and unique ignoring case. After approval, keep your reconnect code private: someone with your name and code can take over your Seat. Your browser also stores the identity locally.

The host password unlocks administrative controls; a Seat's reconnect code only reclaims that Seat. Neither belongs in a player invitation.

The Host initially has a Seat and can change its name in the Lobby. A disconnected player keeps their Lobby Seat until the Host removes it; deliberately exiting the Lobby releases it instead. The Host can also release its Seat and manage the game without playing. Rejected players can request again. In the Lobby, the Host selects a count under **Computer players** and chooses **Set computer players** to fill available Seats. Up to three computers can join; the four-Seat Match limit still applies.

## Main Workflows

Select **How to play** in the Lobby or command table for a quick rules and controls reference.

For a complete rules reference, see [Space Wars Rules](game-rules.md). Prefer paper? The [tabletop kit](../tabletop/README.md) has its own setup, assembly and version of the worked battle below.

1. The Host starts the Match when two to four Seats are filled and all human players are connected. The roster then locks. Computer Seats choose Planets and take their Turns automatically.
2. Players choose distinct Planets in the randomized order shown. Review the ability cards before choosing; the battlefield and **Planet abilities** reference show abilities during play.
3. On your Turn, follow the highlighted **Your next step** panel. Choose a Main action: draw, exchange a Resource card, build, salvage, attack, use a Greenhouse, or complete an eligible Structure trade. You may play at most one Power card before your Main action. End the Turn after taking your Main action.
4. Select a card in your hand or the illustrated Structure supply to inspect it. Structures you cannot afford are grayed out but can still be inspected; their details show what you need. Select your Planet's sites for building or salvage, or use the action controls. When building, choose an affordable Structure and an open site; a Defense can instead cover one installed non-Defense Structure. Required Resource cards are selected automatically, and the required Space credits are prefilled. You may spend more credits if you wish; overpayment is spent. Attacks offer legal targets and, where applicable, a target site.
5. To trade, open **Request trade**, select what you can give, choose a player, and select what you want in return. Choose card quantities, credits and optional installed Structures and open destination sites. The other player's cards and credits remain private. Nothing transfers until the recipient accepts; Structure transfers require the proposer's unused Main action.

Computer players use a basic strategy to build, attack, play Power cards and make required choices. They decline Trade requests rather than negotiating.

The Battlefield also has a live 3D stellar board. Select a labeled Planet to inspect its owner, Life, Defense and installed Structures. A shield surrounds a Structure covered by a Defense overlay; the marker disappears when that overlay is removed. Drag the board to pan or scroll to zoom; the zoom buttons and **Reset** control also work with the keyboard. Use the existing Planet sites, opponent cards and action panel to perform game actions—the 3D view never changes Match state by itself. If WebGL is unavailable, the board reports that and the Battlefield controls remain usable.

The command table puts your hand beneath Turn/resource status, followed by **Your next step** and the Battlefield. On mobile, the action controls appear before the large board so you can find the next move without scrolling past it. Resource and Power cards show distinct artwork and a short effect description; open a card for its full details. Draw, build, Greenhouse and impact feedback follows confirmed events. Chronicles have no visible list numbers and keep the newest event first.

**End Turn** stays in the top Turn bar as you scroll the command table. It becomes available after your Main action and any required Survey/Defense choice, while the Match is connected, unpaused and on your Turn. Disabled controls explain what is needed. Optional trades remain available; finish them before ending if desired.

The last remaining Planet wins. An eliminated player sees a loss screen immediately, followed by the final result when the Match ends; the final result may be a draw. Result sounds follow the opt-in audio and effects settings. Forfeiting a Seat permanently eliminates it; it cannot be reclaimed or replaced in that Match.

### Your first complete Turn

1. **Wait for the start to finish.** The host resolves missiles you launched that are due now, then removes your old Shield and handles draws/income. Follow a required Defense or Survey choice before taking an action.
2. **Choose whether to play a Power.** You may play one before the Main action, or none. Supply Cache's extra draw does not use the Main action.
3. **Take one Main action.** Build, attack, salvage, exchange, draw, use a Greenhouse, or complete an eligible Structure trade. If you cannot afford a build or weapon launch, drawing an extra Resource/Power card still completes this step.
4. **Select End Turn.** Finish any required choice first. The sticky top Turn bar explains disabled states, including a missing Main action, disconnection or pause. Optional trades do not block ending. After the host confirms the advance, the stellar map opens; return to the command table whenever you want.

Building a weapon does **not** let you fire it on the same Turn: the build already used your Main action. A missile you launch resolves at the start of **your next seat slot**, not your target's Turn. The browser handles that timing.

### Play-by-play: a three-player battle

This is a **scripted teaching example**, checked against the game model. Actual deals and draws are random; it is not a promise that your Match will unfold this way. All players start at 3 life and 5 credits. The displayed order is **Ada / Hermes → Bo / Endor → Cy / Gem**. Sites below are numbered from 1.

Starting hands: Ada has **Metal, Energy, Breach**; Bo has **Energy, Metal, Crystal**; Cy has **Energy, Energy, Crystal**. All sites start empty. The listed draws include normal, bonus and chosen extra draws.

| Turn | Start and decision | Confirmed end-of-Turn checkpoint |
|---|---|---|
| Ada 1 | Draw Crystal; income takes credits to 7. Skip Power. Inspect Pulse Cannon in the supply, choose site 1 and build with Metal + 3 credits. | 4 credits; hand Energy, Breach, Crystal. Pulse Cannon at site 1. |
| Bo 1 | Draw Shield; reach 7 credits. Build Pulse Cannon at site 1 with Metal + **4** credits: Endor's 130% price rounds up. | 3 credits; hand Energy, Crystal, Shield. Pulse Cannon at site 1. |
| Cy 1 | Draw Metal; Gem reaches 6 credits. Use **Draw** as the Main action and receive Energy. Then offer Metal to Bo for Crystal; Bo accepts. This regular trade is allowed after the Main action. | 6 credits; Cy's hand Energy, Energy, Crystal, Energy, Crystal. Bo's hand is now Energy, Shield, Metal. |
| Ada 2 | Normal draw Energy, Hermes bonus Metal; reach 6 credits. Play Breach, then attack Bo's **Planet** with the installed cannon, spending one Energy. Bo has no Defense yet: 2 damage. | 6 credits; hand Crystal, Energy, Metal. Bo has **1 life**; everyone else has 3. |
| Bo 2 | Draw Crystal; reach 5 credits. Play Shield, then build Ablative Plating **over** site 1's cannon with Energy + 4 credits. | 1 credit; hand Metal, Crystal. Cannon remains installed beneath Plating; Shield and Plating give 2 Defense. |
| Cy 2 | Draw Crystal; reach 7 credits. Build Attack Missile at site 1 with 2 Energy, 1 Crystal and **7** credits: Gem's discounted price. | 0 credits; hand Energy, Crystal, Crystal. Missile weapon is installed; nothing has launched yet. |
| Ada 3 | Draw Overcharge; reach 8 credits. Play it, then fire the cannon at Bo's **site 1**, spending Energy. Damage is 3 minus 2 Defense = 1. | 8 credits; hand Crystal, Metal. Plating is destroyed; Bo's covered cannon remains. A site hit does not remove life: Bo still has 1. |
| Bo 3 | Old Shield expires now. Draw Energy; reach 3 credits. Use Draw as the Main action and receive Crystal. | 3 credits; hand Metal, Crystal, Energy, Crystal. Cannon remains at site 1; no Defense. |
| Cy 3 | Draw Breach; reach 1 credit. Play it, then launch the installed missile at Ada's **site 1**, spending one Energy. It is Cy's first launch, so no extra recipe payment. | 1 credit; hand Crystal, Crystal. Missile pending, fixed on Ada's site 1 with 3 damage and Breach. Ada's cannon is still there. |
| Ada 4 | The missile is not due at Ada's slot. Draw Energy plus Hermes bonus Crystal; reach 10 credits. Use Draw and receive Metal. | 10 credits; hand Crystal, Metal, Energy, Crystal, Metal. Cannon still at site 1. |
| Bo 4 | Draw Energy; reach 5 credits. Use Draw and receive Metal. | 5 credits; hand Metal, Crystal, Energy, Crystal, Energy, Metal. Bo still has 1 life. |
| Cy 4 | **Before** normal draws, Cy's missile hits Ada's site 1 and destroys the cannon. Ada loses no life. Then draw Metal, reach 2 credits, use Draw and receive Shield. | 2 credits; hand Crystal, Crystal, Metal, Shield. No pending missile. Ada's site 1 is empty; life totals are Ada 3, Bo 1, Cy 3. |

**Every row ends with End Turn.** Do not also take a second Main action. The trade in Cy 1 changes Bo's hand, not his credits or life. Paid build Resources leave the hand; the game tracks them with the installed Structure.

For an attack, select the installed weapon, legal player and **Planet** or numbered site in the action controls. The stellar-map positions do not determine range; with these three living players, each can target either opponent. Confirmed feedback and the public chronicle show what actually happened, not the outcome you hoped for.

Cy's later missile launches would cost **2 Energy and 1 Crystal total**. Breach is captured at launch even though the Power has been discarded. The missile still resolves if its weapon is later salvaged or its launcher eliminated; it is canceled if its target is eliminated first.

### A few choices the walkthrough does not encounter

- **Survey Array:** Resolve its normal-draw candidates before taking an action. Hermes takes its even-Turn bonus before choosing; Mine/Foundry bonuses follow the choice.
- **Greenhouse:** Build for 2 Metal plus the adjusted 5-credit price. On a later Turn, spend the Main action and one Crystal to gain 1 life, up to 4.
- **Salvage:** Select your own site's top Structure and the eligible refund Resources. An overlay comes off first; its covered Structure remains. Credit refunds use half the printed price, rounded down, not what your Planet paid.
- **Structure trade:** Unlike Cy's card-only trade, acceptance uses the proposer's unused Main action. Each incoming Structure needs a site already empty before the trade.
- **Deflector or Arak:** A Planet strike may redirect first; a site strike cannot. Arak's successful ability may then require a Defense choice at impact. Complete that prompt before continuing.

### Planet voices in the battle chronicle

The chronicle keeps the confirmed event first, then adds fictional planetary comms: **Hermes** is an eager explorer, **Endor** a patient guardian, **Arak** a direct challenger and **Gem** a wry dealmaker. These voices are flavor, not quotes from the players or extra abilities. They never reveal which Power someone played or a private draw. Reopening a complete live-host history retains the same lines; a loaded save still has only its explicitly incomplete new chronicle.

### Planet abilities

Abilities apply automatically throughout the Match; choose a different Planet each game to try another strategy. Price changes affect only Space credits, not required Resource cards.

- **Hermes:** Draw one extra Resource/Power card at the start of every even-numbered own Turn (second, fourth, and so on), in addition to normal and Mine draws.
- **Endor:** Five Build locations instead of four allow one more installed Structure. Structures built on Endor cost 130% of printed credits, rounded up (3 costs 4; 10 costs 13).
- **Arak:** Each weapon strike has a 40% chance to let Arak choose one active Defense to ignore. Delayed missiles check at impact; redirected strikes check the new target. Ablative Plating and an active Shield each provide one Defense. A Deflector Array redirects a Planet-targeting strike before this check. Defensive Structures built on Arak cost 160% of printed credits, rounded up (3 costs 5; 10 costs 16).
- **Gem:** All Structures cost 65% of printed credits, rounded up: 3 costs 2, 10 costs 7 and 15 costs 10. Gain 1 Space credit at normal Turn start instead of 2. Credit Foundry and Resource-for-credit draws are unaffected.

### Credits, weapons and Greenhouse

Each Player starts with 5 Space credits and gains 2 at the start of each ordinary Turn; Gem gains 1 instead. Credit Foundry still draws an extra credit card at Turn start, and exchanging a Resource for credits still draws a credit card. The normal income is fixed, not a draw from the credit deck.

Every weapon launch consumes one Energy card from your hand. Your first Attack Missile launch per Match has no extra missile-resource cost; each later launch also costs 1 Energy and 1 Crystal (half its printed recipe, rounded up per Resource). That repeat-missile cost is in addition to the Energy required to use the weapon.

Greenhouse costs 2 Metal and 5 credits to build. As your Main action, choose an installed Greenhouse and discard one Crystal to gain 1 life, up to 4 life. A Defense may cover one non-Defense Structure at a site; only one Defense can cover a site. A strike that destroys an overlay removes the Defense and leaves the covered Structure installed. Salvaging the overlay also leaves the covered Structure in place.

### Continue or start another game

Leave the server running to continue the current Match after disconnecting; reclaim your Seat as usual. To start over, even before a Match finishes, the Host selects **New game / return to Lobby** and confirms. The Host automatically gets a fresh Host Seat; everyone else requests a new Seat. Old Seat codes no longer claim Seats in the new Lobby, but still apply when the corresponding saved Match is loaded. Existing saves remain available, but unfinished-Turn progress is not captured when returning to the Lobby. To resume an older Match, the Host first returns to the Lobby, then chooses it in **Saved Matches**.

Anyone with the host password can recover Host controls. Several devices may have controls open, but reclaiming the single Host Seat moves that player connection to the newest device.

### Exit a session

Select **Exit session** from the Lobby, command table, or stellar map. In the Lobby, exiting releases your Seat and invalidates its code. During an active Match, choose **Leave and keep Seat** to disconnect without forfeiting; save the private name and code shown in the dialog first because they are removed from this browser. The Match waits when your Seat is needed. Alternatively, choose **Forfeit Seat and exit** and confirm: forfeiture is permanent and you cannot reclaim that Match Seat. If you exit while disconnected, the server cannot confirm a Lobby release, so the Seat may remain reserved.

Exiting also signs out Host controls in that tab and leaves the server and other devices running. A Host who released their Lobby Seat can authenticate again and select **Join the Lobby as Host**, provided a slot is open and their Host name is available. If already seated as another player, leave that Seat first. The Host can instead manage a Match without taking a Seat. After exiting, **Return to game** reconnects without automatically reclaiming a Seat or Host controls.

### Watch a Match

Anyone who can reach the shared player URL can select **Watch battle** without requesting a Seat. Use **Copy spectator link** in the Lobby or joining-address cards to share a direct `/?view=spectator` entry. It does not automatically reclaim a saved Seat or unlock saved Host access, including after refresh/reconnect. Existing credentials remain stored but unused. **Return to Lobby** explicitly opens the ordinary player flow, where normal identity restoration applies. Ending a dedicated spectator session also leaves saved credentials unchanged.

The public map uses the same Three.js tabletop board as the command table, with pan/zoom, individually detailed worlds, Structure markers, persistent missile routes and confirmed-event effects. If Three.js or WebGL is unavailable, it shows the interactive SVG map instead. Telemetry follows the active Player automatically as Turns change; select any Planet to inspect it until the next Turn. An **Inspecting** readout identifies the selected Planet, and the active Planet is labeled for the current Turn. A blue field marks an installed Ablative Plating or Deflector Array, or an active Shield Power card. These defenses have different effects; see the installation details for their rules. Player readouts show the Turn order; unclaimed and eliminated worlds remain identifiable. Map positions are a diagram, not a measure of Attack range.

The map fills the browser viewport without requesting native fullscreen or forcing landscape orientation. Use **Planet**, **Players**, **Flights** and **Chronicle** to open a scrollable readout; only one is open at a time. Selecting a Planet opens its inspector. **Close** or Escape hides the readout and returns keyboard focus to its toolbar button. Turn, connection and selection status, map navigation, audio and Lobby return remain accessible.

Pending missiles remain visible as dashed routes and in the incoming/outgoing readout, including after reconnecting; past animations are not replayed. The **Battle chronicle** narrates public events throughout the Match, newest first, including its result; scroll to see earlier entries. It is also available on the command table and, after returning to the Lobby, under **Previous battle chronicle**. Players can switch back to the command table without losing their Seat. The map has no action controls or private hand information. Connection, pause and winner status remain visible, and **Skip animations** or reduced-motion settings disable visual effects without hiding state or the text feed.

The host retains the public chronicle in memory for reconnecting players and spectators until another Match starts, a saved Match is loaded, or the server stops. Loading a saved Match starts a new, explicitly incomplete chronicle; earlier events are not recovered. Private card draws and trade details are not part of the public chronicle. The command table also shows your own live card-draw notices, which are not restored on reconnect.

Ending your Turn automatically opens the stellar map after the Host confirms the Turn has advanced. You can return to the command table at any time, including to trade. When your next Turn arrives, the map announces it and the return button invites you to continue; it does not switch views until you choose to return.

The shared supply starts with four of each Structure design. Supply cards show the title, illustration and compact icon-and-number costs for Metal, Energy, Crystal and Space credits. Select a Structure for full rules and payment details; its tooltip also shows remaining supply and affordability.

## Offline and Reconnect Behavior

After dependencies/image inputs are installed, local LAN play does not require internet access; the LAN and server must remain available. Access through a remote public URL still needs its network/proxy connection. A disconnected human Seat is retained, and the Match waits when its player is needed. During Planet selection it waits for disconnected players. Computer players do not take over disconnected human Seats.

Reopen the game to reconnect. If the browser does not restore your identity, open **Already have a seat?** and enter your display name and reconnect code. A successful reclaim replaces any previous connection to that Seat. If you lose your code, ask the Host to verify your identity outside the game, reset the code, and send the replacement privately.

After a server restart, the Host unlocks controls again and explicitly loads a saved Match. Reclaim your Seat with its existing name and code, or the replacement code if it was reset. Setup and Planet-selection progress have recovery checkpoints; once Turns begin, gameplay after the last completed-Turn checkpoint is rolled back while persisted forfeits and code resets remain.

## Statuses and Notifications

The Lobby shows connection and roster status, pending requests, and launch readiness. The command table shows whose Turn it is, available actions, errors, and the winner when decided. The battle chronicle records public events for the running host's current or previous Match.

## Attachments or Other Data

The game has no player-upload workflow. Match saves stay on the host computer; see [storage and backups](admin-guide.md#storage-and-backups).

## Accessibility and Mobile Use

The interface supports desktop and mobile layouts, labeled controls, keyboard-operable buttons and forms, and status announcements. Planet artwork has ambient and game-event animations. **Skip animations** disables these effects; the browser's reduced-motion preference is also respected. Tips can be dismissed and that preference is remembered on the device.

Open **Audio** in the Lobby, battle view, or command table and select **Enable audio** to hear background music and confirmed gameplay sound effects. Clear it to mute both, or adjust their volumes separately. Audio is off each time the game page is opened or refreshed; enabling it is an explicit player action. Volume levels are saved only in that browser. Audio settings are independent of **Skip animations** and reduced-motion preferences.

Music loops while playback is available. If the browser interrupts it or buffering does not recover, a notice offers **Resume music**; tap it to restart playback without disabling sound effects or changing volumes. A blocked restart shows an error rather than retrying indefinitely. Mobile browsers or operating systems may suspend audio and require another tap; uninterrupted background playback is not guaranteed.

## Privacy and Data Handling

Your hand and private draws are not shown to other players. Relevant trade details are visible to the participants. Display names and public gameplay are shared in the Match; the Host's save files contain Seat codes and serialized Match data. Reconnect codes are also stored in the browser's local storage, so protect shared devices and do not share screenshots containing codes. Exit removes the local Seat identity and this tab's Host token, but does not revoke copies, other tabs' Host access, private links, or the password. The private Host link, QR code and host password grant Host control and must not be shared with other players. The game uses HTTP without TLS unless an HTTPS proxy is configured; direct connections between Tailscale devices are protected by Tailscale. See the [hosting guide](admin-guide.md#tailscale-tailnet).

Audio uses a music file served by the game host and sounds synthesized in your browser. Music/effects volume preferences remain in local browser storage; audio is not uploaded or sent to a third-party service.

## Troubleshooting

- **Cannot connect:** Check that the host is running, both devices are on the same LAN, the chosen address is reachable, and the host firewall allows its port. Some networks isolate clients.
- **Cannot start:** All human Seats must be connected and there must be two to four human or computer players.
- **Host login rejected:** Use the server's host password, not your reconnect code. After too many attempts, wait a minute. A lost host password needs the administrator's [recovery procedure](admin-guide.md#change-settings-or-recover-a-password).
- **Host access expired:** A server restart invalidates remembered Host access. Enter the password again, or use the current private link for token-only hosting.
- **Cannot reclaim:** Check the name and current code. A reset invalidates the old code; a forfeited Seat cannot be reclaimed.
- **Match is waiting:** Reconnect the needed player, or discuss forfeiting an abandoned Seat with the Host. Forfeiture is permanent.
- **No sound:** Open **Audio**, enable it, and check its volume sliders and your device's output. If music plays but effects do not, the browser may not support Web Audio. An audio error is displayed if playback or preference storage fails. If an updated game still reports that background music is unsupported, check that the Host has deployed the updated server and reload the page; a container image must be rebuilt as described in the [upgrade guide](admin-guide.md#upgrades-and-rollback).
- **Music stops:** Use **Resume music** when the interruption/buffering notice appears. If it fails, check the audio error, network and device output, then try again with a tap. A prolonged visible-page stop on iOS/Android has not been reproduced in local desktop checks.
- **Saving failed:** Stop attempting actions; the Host should restart and load the last recoverable Match as described in the [administrator guide](admin-guide.md#recovery-and-support).

## Getting Help

For non-sensitive problems, use the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues). Do not post host-only URLs, reconnect codes, or save contents.
