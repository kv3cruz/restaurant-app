# Casa Agave POS: upgrade summary

## How to run
- **App:** double-click `index.html`. It works offline in Chrome or Edge, with nothing to install.
- **Tests:** `npm install` once, then `npm test`. This runs 13 use cases in a real browser and saves screenshots of every screen at phone, tablet, laptop and desktop sizes to `tests/screenshots/`.
- **Logic checks only:** open `test.html` (21 checks on money and bottle math).

## How the demo data stays live and consistent
- **The demo day is replayed, not typed in.** On first load (and on **Reset**), the app starts from the opening bottle inventory in `data.js`. It then replays the day: the morning delivery, 5 closed checks, a void, and 6 tables still open. The replay uses the same functions a server uses when tapping the screen (order → send → pour → serve → bill → cash). The bottle levels, pour log, voids, closed checks and summary are therefore the result of real activity, not separate numbers that could disagree.
- **Times are relative to now.** The replayed day is placed in the hours before the moment you open the app, so timers ("open 38 min", "⏱ 12 min") look right during the demo.
- **Your changes are saved.** Every tap is saved in the browser at once. A reload, or closing and reopening the browser, keeps everything you did during the demo.
- **Every number is calculated from the saved activity.** Nothing in the Summary or Bottles screens is stored separately:
  - Each bottle card shows a reconciliation: *opening + received − poured + returned = what's on the shelf*, with ✓ when it balances.
  - Each closed check stores what each guest handed over and the change. Cash in drawer is the total of those.
  - The tests confirm all of this still balances after every kind of change (UC1 and UC10).
- **Day rollover.** If the saved data is from an earlier day, a banner offers **Start a fresh day**. Nothing is wiped without asking.
- **Two screens at once.** If the kitchen screen is open in a second browser tab, a change in one tab shows up in the other.
- **Version bump.** The save key changed to `pos-demo-v3`. Any demo saved by the earlier version reloads fresh once.

## Process upgrades
**Check and payment**
- **Unsent items can't be charged or lost.** Going to the check with items still marked "to send" asks whether to send them or remove them. Before, they were silently left off the check.
- **The check locks after the first payment.** Once a guest pays, items, tip and split can't change. Otherwise one guest's share could shift after they had already paid. The order screen shows a "Payment in progress" banner.
- **Shared items when splitting by items.** Tap several guests on one item (or **All**) to divide it between them. Shares are exact to the cent.
- **Progress bar** showing paid against due. Partial payments count in Cash in drawer.
- **Cash buttons** suggest exact, the next $50 or $100, and common bills. Change is always calculated as cash received minus amount due.

**Orders and kitchen**
- **Void with a reason.** If the station hasn't started the item, its liquor goes back to the bottle. If it has, the void is logged as waste. Voids appear in the Summary.
- **Move table.** The whole check moves: items, kitchen and bar tickets, and payments.
- **"To make" strip** on the Kitchen and Bar screens: a running count of everything not yet ready.
- **Floor tiles** show the next action: "1 to serve", "1/3 paid", "3 in progress".

**Bottles**
- **Level graphic** filled to the real level of the open bottle, plus one small icon per sealed bottle.
- **Movements log:** every pour, return, waste, delivery and bottle opened, with time and table.
- **Rules:**
  - A drink can't be sent if there isn't enough liquor.
  - When the open bottle runs out, a sealed one opens automatically.
  - Selling a whole bottle takes a sealed one.
- **Liquor pour cost** in the Summary: the cost of liquor poured against what those drinks sold for. It turns red above 30%.

## UI/UX fixes found by testing in the browser
- Category chips were squashed. A "bar" category chip picked up another element's styling.
- Wrong photos replaced with Wikipedia photos: the guacamole showed salmon, the Caesar salad showed noodles, and the lager, lemonade and soda photos were wrong.
- An emoji showed through the transparent bottle photos. Bottles now use the level graphic instead.
- **Phones:**
  - The side menu becomes a bottom tab bar.
  - The order becomes a pull-up sheet with Send and Check always in view.
  - Dialogs slide up from the bottom.
- **Tablets:** the kitchen board scrolls sideways with about 2½ columns in view.
- Keyboard focus is visible, icon buttons have labels for screen readers, and animations are reduced when the device asks for it.

## US prices

- The menu, add-ons and bottle costs are in US dollars at mid-range US restaurant and bar prices. For example: burger $17, rib eye $42, margarita $12 a glass, tequila shot $9, lager $6. Bottle costs are US wholesale ($18–$55 a bottle), so liquor pour cost stays near the usual 20%.
- The quick cash buttons are based on US bills: the exact amount, then the next $5, $10, $20, $50 and $100.
- The saved data version went up, so a demo saved with the old peso prices reloads fresh once.

## Light and dark theme

- The ☀️/🌙 button at the top right of every screen switches between dark and light. On the order and payment screens on a tablet or computer it sits in the right-hand panel; on phones it is in the page header.
- The choice is saved on this device. It is kept apart from the demo data, so Reset does not change it, and other open tabs switch too.

## Known limits
- Data lives in one browser on one device. There is no server and no sync between devices.
- Printing uses the browser's print dialog, formatted for an 80 mm receipt.
- Menu, prices and opening stock are edited in `data.js`, not in the app.
