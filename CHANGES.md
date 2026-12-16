# Casa Agave POS: upgrade summary

## How to run
- **App:** double-click `index.html`. It works offline in Chrome or Edge, with nothing to install.
- **Tests:** `npm install` once, then `npm test`. This runs 24 use cases in a real browser and saves screenshots of every screen at phone, tablet, laptop and desktop sizes to `tests/screenshots/`.
- **Logic checks only:** open `test.html` (48 checks on money, bottle, recipe, bartender, cup and camera math).

## How the demo data stays live and consistent
- **The demo day is replayed, not typed in.** On first load (and on **Reset**), the app starts from the opening bottle inventory in `data.js`. It first replays the 6 days before (about 70 checks, a delivery, a breakage and a count) for the reports. It then replays today: the morning delivery, 5 closed checks, a void, a spill, a count, and 6 tables still open. The replay uses the same functions a server uses when tapping the screen (order → send → pour → serve → bill → cash). The bottle levels, pour log, voids, closed checks and summary are therefore the result of real activity, not separate numbers that could disagree.
- **Times are relative to now.** The replayed day is placed in the hours before the moment you open the app, so timers ("open 38 min", "⏱ 12 min") look right during the demo.
- **Your changes are saved.** Every tap is saved in the browser at once. A reload, or closing and reopening the browser, keeps everything you did during the demo.
- **Every number is calculated from the saved activity.** Nothing in the Reports or Inventory screens is stored separately:
  - Each bottle card shows a reconciliation: *opening + received − sold + returned − broken ± counted = what's on the shelf*, with ✓ when it balances.
  - Each closed check stores what each guest handed over and the change. Cash in drawer is the total of those.
  - The tests confirm all of this still balances after every kind of change (UC1 and UC10).
- **Day rollover.** If the saved data is from an earlier day, a banner offers **Start a fresh day**. Nothing is wiped without asking.
- **Two screens at once.** If the kitchen screen is open in a second browser tab, a change in one tab shows up in the other.
- **Updates keep your demo.** A demo saved before bartenders were added still opens with everything in it. Its old drinks have no names, so a banner offers demo data that has them. The same goes for a demo saved before the camera.

## Bartenders

The app now records who makes each drink, and who spills, receives or counts stock.

- **Register:** name and photo, then edit, start or end a shift, and archive. Someone who already made drinks is archived instead of deleted, so the history stays.
- **Make a drink:** on the Bar screen, tap your name to start it. Only people on shift are shown (everyone, if nobody started a shift). Tap the 🤵 name on the card to correct it.
- **Liquor leaves stock when the order is sent. The name is added when someone starts the drink.** The name goes on the stock movement itself, so the bartender report always agrees with Inventory.
- **Spills, deliveries and counts** ask who before they save. A spill can be saved as "Not known".
- **Reports → Bartenders**, for today or the last 7 days, with CSV export:
  - Drinks made, liquor used, cost and losses for each person.
  - Which liquor each person used, in ml.
  - What each count found missing, and who used that item since the count before. A count shows how much is missing, not who took it, so nobody is charged for it.

## Cups, QR labels, camera and usage

**The camera is simulated.** No real camera or AI is connected. The screens, data and reports are the ones a real camera would fill.

**QR labels**
- One code for each bartender, each liquor and each cup. Use **QR label** on their cards, or **Print all QR labels** on the Camera screen.
- A liquor prints one label for each bottle on hand. All bottles of the same liquor carry the same code.

**Cups**
- Register the measuring cups by size and color. Two cups can't share a size or a color, so the camera can't mix them up.
- The screen shows which cups to use for every drink, and warns when no cup gives the exact amount.

**Camera**
1. Show a badge. If the bartender is off shift, the shift starts.
2. Pick a drink that is waiting at the bar, or "No order".
3. Take a bottle and a cup, and pour. The **Play it** buttons do the whole drink for you: a right pour, too much, or without a cup.
4. The drink moves on the Bar screen, and the pour is compared with the recipe.

The bartender on screen acts out each step: walks to the shelf, takes the bottle, measures into the cup, tips it into the glass, serves it and puts everything back.

- It warns about a bottle that is not in the recipe, a cup that is too big, a pour without a cup and a pour with no order.
- A pour with no order can be recorded as a spill or a tasting. Only then does it leave stock.
- Without a cup, the amount is an estimate from the time of the pour.

**Reports → Usage**, for today or the last 7 days, with CSV export
- It compares three separate records: what was **ordered** (recipes), what the **camera** saw, and what the **count** found.
- The camera never changes stock. If it did, the count could no longer check it.
- *Not explained* is liquor missing at a count that the camera never saw leave. *Expect next* is what the next count should find missing.
- It also shows the results by bartender and a list of the pours to review.
- In the demo data, the camera saw the missing gin but not the missing whisky.

## Products, inventory and reports

**Parent and child items**
- A **parent** is something on the shelf: a bottle, measured in ml, or a beer or soda, counted by the unit.
- A **child** is what the guest buys. Each size of a product says what one sale takes from its parents. For a 750 ml tequila: a whole bottle takes 1 sealed bottle, a shot 45 ml (6%), a margarita glass 60 ml (8%) and a pitcher 240 ml (32%).
- A drink can have several parents. The margarita takes tequila and triple sec. If either runs short, the drink shows as out of stock.
- Each sale keeps its own name, price, recipe and cost. Editing a product never changes an open order or an old check, and a void returns exactly what was poured.

**Products**
- Create, edit, duplicate, hide and delete, with photo upload, sizes, add-ons and a recipe in ml or %.
- The editor shows cost, margin and how many are left to sell while you type.
- A product with sales is hidden instead of deleted.

**Inventory** (was Bottles)
- Create, edit, receive, count, record breakage, archive.
- Receiving at a new cost averages it with the stock on hand.
- A parent still used in a recipe can't be deleted. Its size locks after the first movement.

**Reports** (was Summary), for today or the last 7 days, with CSV export
- **Overview:** sales, gross profit, tips, cash, voids, and sales by day, hour and category.
- **Products:** units, sales, cost, profit and margin.
- **Bottles:** each bottle's ml sold as whole bottles, shots and cocktails, with income, cost and losses.
- **Stock:** value, days left and suggested orders.
- Margins and pour cost use sales before the 16% tax, so pour cost reads a little higher than before.

## Process upgrades
**Check and payment**
- **Unsent items can't be charged or lost.** Going to the check with items still marked "to send" asks whether to send them or remove them. Before, they were silently left off the check.
- **The check locks after the first payment.** Once a guest pays, items, tip and split can't change. Otherwise one guest's share could shift after they had already paid. The order screen shows a "Payment in progress" banner.
- **Shared items when splitting by items.** Tap several guests on one item (or **All**) to divide it between them. Shares are exact to the cent.
- **Progress bar** showing paid against due. Partial payments count in Cash in drawer.
- **Cash buttons** suggest exact, the next $50 or $100, and common bills. Change is always calculated as cash received minus amount due.

**Orders and kitchen**
- **Void with a reason.** If the station hasn't started the item, its liquor goes back to the bottle. If it has, the void is logged as waste. Voids appear in Reports.
- **Move table.** The whole check moves: items, kitchen and bar tickets, and payments.
- **"To make" strip** on the Kitchen and Bar screens: a running count of everything not yet ready.
- **Floor tiles** show the next action: "1 to serve", "1/3 paid", "3 in progress".

**Bottles**
- **Level graphic** filled to the real level of the open bottle, plus one small icon per sealed bottle.
- **Movements log:** every pour, return, waste, delivery and bottle opened, with time, table and person.
- **Rules:**
  - A drink can't be sent if there isn't enough liquor.
  - When the open bottle runs out, a sealed one opens automatically.
  - Selling a whole bottle takes a sealed one.
- **Liquor pour cost** in Reports: the cost of liquor poured against what those drinks sold for, before tax. It turns red above 30%.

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
- Uploaded photos are shrunk and kept in the browser, which holds roughly 50. The app says so when it runs out of space.
- Dishes have an estimated ingredient cost for the margin, but food ingredients are not in inventory.
- Categories and tables are still set in `data.js`. Reset restores the original menu, stock and bartenders.
- Bartenders are picked with a tap and no PIN, so one person can tap another person's name.
- In the Bartenders report, liquor used is what the recipe says. The Usage report compares it with the camera.
- A drink that is paid before the bar starts it leaves the Bar and Camera screens, so it stays without a name and counts as "not on camera".
- The camera is a simulation. A real one needs hardware and a trained model, and its readings will have errors that the simulation does not show.
